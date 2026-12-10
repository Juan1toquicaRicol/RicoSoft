import type { Prisma } from "@prisma/client";

/** Filtro para consultar vínculos con Siesa: los de órdenes eliminadas no ocupan el documento. */
export const ORDEN_VIGENTE = { eliminado: false } as const;

/**
 * Quita el vínculo con Siesa a los embarques de órdenes anuladas o eliminadas, para que el
 * documento IMP se pueda volver a usar (el índice único admite un solo embarque por documento).
 * El valor anterior queda en auditoría. Se llama con el filtro de una orden (al anularla) o de un
 * documento (antes de vincularlo, por anulaciones previas a esta regla).
 */
export async function liberarVinculosSiesaDeAnuladas(
  tx: Prisma.TransactionClient,
  tenantId: string,
  filtro: { ordenCompraId: string } | { documentoRowId: number },
  usuarioId: string | null,
): Promise<number> {
  const lotes = await tx.loteImportacion.findMany({
    where: {
      tenantId,
      siesaImportDoctoRowId: "documentoRowId" in filtro ? filtro.documentoRowId : { not: null },
      ...("ordenCompraId" in filtro ? { ordenCompraId: filtro.ordenCompraId } : {}),
      ordenCompra: { tenantId, OR: [{ eliminado: true }, { estado: "Anulada" }] },
    },
    select: { id: true, siesaImportDoctoRowId: true },
  });
  for (const lote of lotes) {
    await tx.loteImportacion.updateMany({
      where: { id: lote.id, tenantId },
      data: { siesaImportDoctoRowId: null },
    });
    await tx.auditoria.create({
      data: {
        tenantId,
        usuarioId,
        accion: "IMPORTACION_LOTE_DESVINCULADO_SIESA",
        entidadTipo: "LoteImportacion",
        entidadId: lote.id,
        detalle: "Se liberó el documento de Siesa porque la orden está anulada.",
        datosAnteriores: JSON.stringify({ documentoRowId: lote.siesaImportDoctoRowId }),
      },
    });
  }
  return lotes.length;
}
