import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import {
  ETIQUETA_HITO,
  validarHito,
  type HitosExistentes,
  type TipoHitoLote,
} from "../../domain/importaciones/hitos-lote";
import { ORIGEN_CORREO } from "./importaciones-adjuntos-correo";

/**
 * Hito "En tránsito hacia Ricol" a partir de la lectura de IA de un comodato de contenedor que
 * llegó por correo (típicamente escaneado, que las reglas no pueden leer).
 *
 * Es la ÚNICA excepción a "la IA solo propone" (decisión del responsable, 2026-12-09), limitada a
 * este hito y a condiciones estrictas. Todas deben cumplirse:
 *  - el documento es de correo y la IA leyó con estado "ok";
 *  - la IA lo identifica como comodato de contenedor y trae una fecha de documento explícita;
 *  - confianza >= CONFIANZA_MINIMA_HITO_IA, sin revisión humana pedida y sin discrepancias con las reglas;
 *  - el BL leído por la IA identifica exactamente UN embarque de la orden;
 *  - ese embarque ya tiene fecha de levante en el expediente y el comodato no es anterior a ella
 *    (el comodato puede firmarse antes, pero la carga no sale del puerto sin levante);
 *  - el embarque no tiene ya ese hito (nunca pisa) y la fecha es coherente con los demás hitos.
 * Cualquier otra cosa: no hace nada (la persona puede registrarlo a mano).
 */

export const ACCION_HITO_TRANSITO_IA = "IMPORTACION_HITO_DESDE_IA";
export const ORIGEN_HITO_IA = "Lectura IA";
export const CONFIANZA_MINIMA_HITO_IA = 0.9;
const TIPO: TipoHitoLote = "TRANSITO_HACIA_PLANTA";

const normalizarBl = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");
const esUnico = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

interface BloqueIaLeido {
  estado?: string;
  resultado?: {
    datos_extraidos?: {
      bl?: string | null;
      tipo_documento_transporte?: string | null;
      fecha_documento?: string | null;
    };
    evidencia_y_confianza?: { confianza?: number; requiere_revision_humana?: boolean };
  };
  discrepancias?: unknown[];
}

function leerIa(json: string | null): BloqueIaLeido | null {
  if (!json) return null;
  try {
    const o = JSON.parse(json) as { extraccion_ia?: BloqueIaLeido };
    return o && typeof o === "object" ? (o.extraccion_ia ?? null) : null;
  } catch {
    return null;
  }
}

/** Devuelve cuántos hitos registró. Nunca lanza por un documento: un fallo no detiene a los demás. */
export async function registrarHitoTransitoDesdeIa(
  tenantId: string,
  ordenId: string,
  ahora: Date = new Date(),
): Promise<number> {
  const docs = await prisma.ordenCompraIntlDocumento.findMany({
    where: {
      tenantId,
      ordenCompraId: ordenId,
      origen: ORIGEN_CORREO,
      datosExtraidos: { contains: "comodato_contenedor" },
    },
    select: { nombreOriginal: true, datosExtraidos: true },
    orderBy: { createdAt: "asc" },
  });
  if (docs.length === 0) return 0;

  const lotes = await prisma.loteImportacion.findMany({
    where: { tenantId, ordenCompraId: ordenId },
    select: {
      id: true,
      blAwb: true,
      hitos: { select: { tipo: true, fecha: true } },
      expediente: { select: { fechaLevante: true } },
    },
  });

  let registrados = 0;
  for (const doc of docs) {
    try {
      const ia = leerIa(doc.datosExtraidos);
      if (!ia || ia.estado !== "ok" || !ia.resultado) continue;
      const d = ia.resultado.datos_extraidos;
      const ev = ia.resultado.evidencia_y_confianza;
      if (d?.tipo_documento_transporte !== "comodato_contenedor") continue;
      if (typeof ev?.confianza !== "number" || ev.confianza < CONFIANZA_MINIMA_HITO_IA) continue;
      if (ev.requiere_revision_humana !== false) continue;
      if ((ia.discrepancias ?? []).length > 0) continue;

      const fechaTxt = typeof d?.fecha_documento === "string" ? d.fecha_documento.trim() : "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaTxt)) continue;
      const fecha = new Date(`${fechaTxt}T00:00:00.000Z`);
      if (Number.isNaN(fecha.getTime())) continue;

      const blIa = typeof d?.bl === "string" ? normalizarBl(d.bl) : "";
      if (!blIa) continue;
      const coinciden = lotes.filter((l) => normalizarBl(l.blAwb) === blIa);
      if (coinciden.length !== 1) continue;
      const lote = coinciden[0];

      if (!lote.expediente?.fechaLevante) continue;
      if (fecha < lote.expediente.fechaLevante) continue;
      if (lote.hitos.some((h) => h.tipo === TIPO)) continue;
      const existentes: HitosExistentes = {};
      for (const h of lote.hitos) existentes[h.tipo as TipoHitoLote] = h.fecha;
      if (validarHito(TIPO, fecha, existentes, ahora)) continue;

      const nombre = doc.nombreOriginal.slice(0, 120);
      const fechaCorta = fecha.toISOString().slice(0, 10);
      await prisma.$transaction([
        prisma.loteImportacionHito.create({
          data: {
            tenantId,
            loteId: lote.id,
            tipo: TIPO,
            fecha,
            origen: ORIGEN_HITO_IA,
            nota: `Leído por IA de «${nombre}» (confianza ${ev.confianza})`.slice(0, 500),
            registradoPorId: null,
            registradoPorNombre: "Sistema (IA)",
          },
        }),
        prisma.importacionHistorial.create({
          data: {
            ordenCompraId: ordenId,
            actor: "Sistema (IA)",
            accion: `Hito registrado por lectura de IA: ${ETIQUETA_HITO[TIPO]}`,
            detalle: `Lote ${lote.blAwb}: ${fechaCorta} (${nombre})`,
            origen: "Sistema",
            etapa: "Tránsito",
          },
        }),
        prisma.auditoria.create({
          data: {
            tenantId,
            usuarioId: null,
            accion: ACCION_HITO_TRANSITO_IA,
            entidadTipo: "LoteImportacion",
            entidadId: lote.id,
            detalle: `${ETIQUETA_HITO[TIPO]} ${fechaCorta} leído por IA de ${nombre}.`,
          },
        }),
      ]);
      lote.hitos.push({ tipo: TIPO, fecha });
      registrados += 1;
    } catch (error) {
      // Otro proceso lo registró al mismo tiempo (índice único lote+tipo): no es un error.
      if (!esUnico(error)) console.error("[importaciones-hito-transito-ia] Error:", error);
    }
  }
  return registrados;
}
