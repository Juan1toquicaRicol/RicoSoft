import type { Prisma } from "@prisma/client";
import { estadoTransitoPorHitos, type TipoHitoLote } from "../../domain/importaciones/hitos-lote";

/**
 * Único lugar que escribe los hitos de un embarque. Cada cambio guarda, en la transacción que
 * se le pasa, el hito, su historial, su auditoría y el estado de tránsito que se deriva de él.
 * Validar la fecha y los permisos es de quien llama.
 */

const ETAPA_HITO: Record<TipoHitoLote, string> = {
  EMBARQUE_REAL: "Embarque",
  LLEGADA_PUERTO: "Tránsito",
  INSPECCION_ADUANERA: "Aduana",
  TRANSITO_HACIA_PLANTA: "Tránsito",
  RECEPCION_PLANTA: "Recepción",
};

export interface LoteDeHito {
  id: string;
  ordenCompraId: string;
  blAwb: string;
}

export interface NuevoHito {
  tenantId: string;
  lote: LoteDeHito;
  tipo: TipoHitoLote;
  fecha: Date;
  origen: string;
  nota?: string | null;
  /** id null = lo registró el sistema. */
  autor: { id: string | null; nombre: string };
  /** true: si el hito ya existe, lo corrige. Si no, un hito repetido falla (P2002). */
  corregir?: boolean;
  historial: { accion: string; detalle: string; origen?: string };
  auditoria?: { accion: string; detalle: string };
}

/** Devuelve el nuevo estado del embarque, o null si no cambió. */
export async function registrarHito(
  tx: Prisma.TransactionClient,
  h: NuevoHito,
): Promise<string | null> {
  const { tenantId, lote, tipo } = h;
  const valores = {
    fecha: h.fecha,
    origen: h.origen,
    nota: h.nota,
    registradoPorId: h.autor.id,
    registradoPorNombre: h.autor.nombre,
  };
  const nuevo = { tenantId, loteId: lote.id, tipo, ...valores };
  if (h.corregir) {
    await tx.loteImportacionHito.upsert({
      where: { loteId_tipo: { loteId: lote.id, tipo } },
      create: nuevo,
      update: valores,
    });
  } else {
    await tx.loteImportacionHito.create({ data: nuevo });
  }
  await tx.importacionHistorial.create({
    data: {
      ordenCompraId: lote.ordenCompraId,
      actor: h.autor.nombre,
      etapa: ETAPA_HITO[tipo],
      ...h.historial,
    },
  });
  if (h.auditoria) {
    await tx.auditoria.create({
      data: {
        tenantId,
        usuarioId: h.autor.id,
        entidadTipo: "LoteImportacion",
        entidadId: lote.id,
        ...h.auditoria,
      },
    });
  }
  return sincronizarEstadoTransito(tx, tenantId, lote);
}

export interface HitoARetirar {
  tenantId: string;
  lote: LoteDeHito;
  hito: { id: string; tipo: TipoHitoLote };
  /** Si se indica, solo se retira cuando el hito sigue teniendo ese origen. */
  soloOrigen?: string;
  historial: { actor: string; accion: string; detalle: string; origen: string; etapa?: string };
}

/** Devuelve false (sin escribir nada más) si el hito ya no estaba. */
export async function retirarHito(tx: Prisma.TransactionClient, p: HitoARetirar): Promise<boolean> {
  const { tenantId, lote, hito, soloOrigen } = p;
  const borrados = await tx.loteImportacionHito.deleteMany({
    where: { id: hito.id, tenantId, ...(soloOrigen ? { origen: soloOrigen } : {}) },
  });
  if (borrados.count === 0) return false;
  await tx.importacionHistorial.create({
    data: { ordenCompraId: lote.ordenCompraId, etapa: ETAPA_HITO[hito.tipo], ...p.historial },
  });
  await sincronizarEstadoTransito(tx, tenantId, lote);
  return true;
}

/**
 * Mantiene `LoteImportacion.estado` (En tránsito / En puerto / En inspección) alineado con los
 * hitos reales. No se cambia a mano. Deja historial con origen "Sistema".
 */
async function sincronizarEstadoTransito(
  tx: Prisma.TransactionClient,
  tenantId: string,
  { id: loteId, ordenCompraId, blAwb }: LoteDeHito,
): Promise<string | null> {
  const lote = await tx.loteImportacion.findFirst({
    where: { id: loteId, tenantId },
    select: { estado: true },
  });
  if (!lote) return null;
  const hitos = await tx.loteImportacionHito.findMany({
    where: { loteId, tenantId },
    select: { tipo: true },
  });
  const nuevo = estadoTransitoPorHitos(
    lote.estado,
    hitos.map((h) => h.tipo),
  );
  if (!nuevo) return null;
  const r = await tx.loteImportacion.updateMany({
    where: { id: loteId, tenantId, estado: lote.estado },
    data: { estado: nuevo },
  });
  if (r.count !== 1) return null;
  await tx.importacionHistorial.create({
    data: {
      ordenCompraId,
      actor: "Sistema",
      accion: "Estado de tránsito actualizado automáticamente",
      detalle: `Lote ${blAwb}: ${lote.estado} → ${nuevo} (según los hitos registrados)`,
      origen: "Sistema",
      etapa: nuevo === "En inspección" ? "Aduana" : "Tránsito",
    },
  });
  return nuevo;
}
