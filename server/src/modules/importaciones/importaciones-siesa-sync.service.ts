import { createHash } from "node:crypto";
import { prisma } from "../../config/prisma";
import { notificarPorPermiso } from "../../lib/notificaciones";
import { PERMISOS_SISTEMA } from "../../lib/permissions";
import { leerDocumentoImportacionSiesa } from "../integraciones-siesa/siesa-importaciones.service";
import { cargarLote, compararLoteCargado } from "./importaciones-siesa.controller";
import { autovincularLotesSiesa } from "./importaciones-siesa-autovinculo";
import { compararCosteoLoteConSiesa } from "./importaciones-siesa-costeo.service";

/**
 * Revisión periódica (solo lectura de Siesa) de los embarques vinculados a un
 * IMP: avisa cambios de estado del documento, diferencias de fecha de arribo,
 * diferencias de cantidades y diferencias de costeo. Cada aviso se deduplica
 * por (lote + hecho): el mismo hecho nunca notifica dos veces, y uno nuevo
 * (otra fecha, otro estado, otra diferencia) sí.
 */

const DIAS_TOLERANCIA_ARRIBO = 3;
const MS_DIA = 24 * 60 * 60 * 1000;

const huella = (partes: string[]) =>
  createHash("sha1").update(partes.join("|")).digest("hex").slice(0, 12);

export interface ResultadoCicloImportacionesSiesa {
  tenants: number;
  lotesRevisados: number;
  avisos: number;
  tenantsConError: number;
}

async function revisarTenant(tenantId: string, ciaId: number) {
  // Primero vincula (solo sin ambigüedad) los embarques que aún no tienen documento IMP.
  await autovincularLotesSiesa(tenantId, ciaId).catch((e) =>
    console.error("[importaciones-siesa-sync] autovínculo:", e),
  );
  const lotes = await prisma.loteImportacion.findMany({
    where: {
      tenantId,
      siesaImportDoctoRowId: { not: null },
      ordenCompra: { tenantId, eliminado: false, estado: "Confirmada" },
    },
    select: {
      id: true,
      blAwb: true,
      fechaLlegadaEstimada: true,
      siesaImportDoctoRowId: true,
      ordenCompra: { select: { id: true, numeroOrden: true } },
    },
  });

  let avisos = 0;
  for (const l of lotes) {
    const docRowId = l.siesaImportDoctoRowId as number;
    const documento = await leerDocumentoImportacionSiesa(ciaId, docRowId);
    if (!documento) continue;
    const enlace = `/importaciones/${l.ordenCompra.id}`;
    const etiqueta = `${l.ordenCompra.numeroOrden} · ${l.blAwb} (${documento.numero})`;
    const avisar = async (
      permiso: string,
      tipo: "IMPORTACION_SIESA_ESTADO" | "IMPORTACION_SIESA_ALERTA",
      hecho: string,
      titulo: string,
      mensaje: string,
    ) => {
      await notificarPorPermiso(tenantId, permiso, {
        tipo,
        titulo,
        mensaje,
        enlace,
        entidadTipo: "LoteImportacion",
        entidadId: `${l.id}:${hecho}`,
      });
      avisos += 1;
    };

    if (documento.estado === "ANULADO") {
      await avisar(
        PERMISOS_SISTEMA.IMPORTACIONES_GESTIONAR_TRANSITO,
        "IMPORTACION_SIESA_ALERTA",
        "estado:ANULADO",
        "IMP anulado en Siesa",
        `El documento ${documento.numero} del embarque ${etiqueta} fue anulado en Siesa.`,
      );
      continue;
    }
    if (documento.estado === "COSTOS_PROCESADOS") {
      await avisar(
        PERMISOS_SISTEMA.IMPORTACIONES_LIQUIDAR,
        "IMPORTACION_SIESA_ESTADO",
        "estado:COSTOS_PROCESADOS",
        "Costos procesados en Siesa",
        `Siesa ya procesó los costos del ${documento.numero} (${etiqueta}). Puedes comparar el costeo.`,
      );
    }
    if (documento.estado === "CUMPLIDO") {
      await avisar(
        PERMISOS_SISTEMA.IMPORTACIONES_GESTIONAR_TRANSITO,
        "IMPORTACION_SIESA_ESTADO",
        "estado:CUMPLIDO",
        "IMP cumplido en Siesa",
        `El documento ${documento.numero} (${etiqueta}) quedó cumplido en Siesa.`,
      );
    }

    if (l.fechaLlegadaEstimada && documento.fechaArribo) {
      const dias = Math.round(
        (Date.parse(documento.fechaArribo) - l.fechaLlegadaEstimada.getTime()) / MS_DIA,
      );
      if (Math.abs(dias) > DIAS_TOLERANCIA_ARRIBO) {
        await avisar(
          PERMISOS_SISTEMA.IMPORTACIONES_GESTIONAR_TRANSITO,
          "IMPORTACION_SIESA_ALERTA",
          `arribo:${documento.fechaArribo}`,
          "Fecha de arribo distinta en Siesa",
          `Siesa tiene arribo el ${documento.fechaArribo} y RicoSoft ${l.fechaLlegadaEstimada.toISOString().slice(0, 10)} (${etiqueta}).`,
        );
      }
    }

    const lote = await cargarLote(tenantId, l.id);
    if (lote) {
      const cmp = compararLoteCargado(lote, documento);
      const hallazgos = [...cmp.alertas, ...cmp.lineas.flatMap((x) => x.diferencias)];
      if (hallazgos.length > 0) {
        await avisar(
          PERMISOS_SISTEMA.IMPORTACIONES_GESTIONAR_TRANSITO,
          "IMPORTACION_SIESA_ALERTA",
          `cantidades:${huella(hallazgos)}`,
          "Diferencias con Siesa en el embarque",
          `${etiqueta}: ${hallazgos.slice(0, 2).join(" ")}${hallazgos.length > 2 ? ` (+${hallazgos.length - 2} más)` : ""}`,
        );
      }
    }

    if (documento.estado === "COSTOS_PROCESADOS" || documento.estado === "CUMPLIDO") {
      const costeo = await compararCosteoLoteConSiesa(tenantId, ciaId, l.id, docRowId);
      const dif = costeo.comparacion.filas.filter((f) => f.alerta && f.clave !== "total");
      if (dif.length > 0) {
        await avisar(
          PERMISOS_SISTEMA.IMPORTACIONES_LIQUIDAR,
          "IMPORTACION_SIESA_ALERTA",
          `costeo:${huella(dif.map((f) => `${f.clave}:${Math.round(f.siesa)}:${Math.round(f.ricosoft)}`))}`,
          "Costeo distinto al de Siesa",
          `${etiqueta}: difiere en ${dif.map((f) => f.etiqueta.split(" (")[0].toLowerCase()).join(", ")}.`,
        );
      }
    }
  }
  return { lotes: lotes.length, avisos };
}

/** Un ciclo: todos los tenants con compañía de Siesa; uno que falla no frena a los demás. */
export async function ejecutarCicloImportacionesSiesa(): Promise<ResultadoCicloImportacionesSiesa> {
  const tenants = await prisma.tenant.findMany({
    where: { siesaCiaId: { not: null } },
    select: { id: true, siesaCiaId: true },
  });
  const r: ResultadoCicloImportacionesSiesa = {
    tenants: tenants.length,
    lotesRevisados: 0,
    avisos: 0,
    tenantsConError: 0,
  };
  for (const t of tenants) {
    try {
      const x = await revisarTenant(t.id, t.siesaCiaId as number);
      r.lotesRevisados += x.lotes;
      r.avisos += x.avisos;
    } catch (error) {
      r.tenantsConError += 1;
      console.error(`[importaciones-siesa-sync] Error revisando el tenant ${t.id}:`, error);
    }
  }
  if (tenants.length > 0 && r.tenantsConError === tenants.length) {
    throw new Error("La revisión de importaciones con Siesa falló en todos los tenants.");
  }
  return r;
}
