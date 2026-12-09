import type { Prisma } from "@prisma/client";
import { estadoTransitoPorHitos } from "../../domain/importaciones/hitos-lote";

/**
 * Mantiene `LoteImportacion.estado` (En tránsito / En puerto / En inspección)
 * alineado con los hitos reales del embarque. Ya no se cambia a mano: se llama
 * dentro de la misma transacción que crea, corrige o elimina un hito, sea manual
 * o leído de un documento de correo. Deja historial con origen "Sistema".
 */
export async function sincronizarEstadoTransito(
  db: Prisma.TransactionClient,
  p: { tenantId: string; loteId: string; ordenCompraId: string; blAwb: string },
): Promise<string | null> {
  const lote = await db.loteImportacion.findFirst({
    where: { id: p.loteId, tenantId: p.tenantId },
    select: { estado: true },
  });
  if (!lote) return null;
  const hitos = await db.loteImportacionHito.findMany({
    where: { loteId: p.loteId, tenantId: p.tenantId },
    select: { tipo: true },
  });
  const nuevo = estadoTransitoPorHitos(
    lote.estado,
    hitos.map((h) => h.tipo),
  );
  if (!nuevo) return null;
  const r = await db.loteImportacion.updateMany({
    where: { id: p.loteId, tenantId: p.tenantId, estado: lote.estado },
    data: { estado: nuevo },
  });
  if (r.count !== 1) return null;
  await db.importacionHistorial.create({
    data: {
      ordenCompraId: p.ordenCompraId,
      actor: "Sistema",
      accion: "Estado de tránsito actualizado automáticamente",
      detalle: `Lote ${p.blAwb}: ${lote.estado} → ${nuevo} (según los hitos registrados)`,
      origen: "Sistema",
      etapa: nuevo === "En inspección" ? "Aduana" : "Tránsito",
    },
  });
  return nuevo;
}
