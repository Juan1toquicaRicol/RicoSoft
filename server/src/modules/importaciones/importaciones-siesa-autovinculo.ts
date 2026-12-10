import { prisma } from "../../config/prisma";
import {
  listarDocumentosImportacionSiesa,
  type DocumentoImportacionSiesa,
} from "../integraciones-siesa/siesa-importaciones.service";
import { liberarVinculosSiesaDeAnuladas, ORDEN_VIGENTE } from "./importaciones-siesa-vinculo";

/**
 * Vínculo automático embarque ↔ documento IMP de Siesa (solo lectura de Siesa; el
 * vínculo es un dato de RicoSoft). Es deliberadamente conservador: solo vincula
 * cuando NO hay ambigüedad:
 *  - la orden está vigente y tiene UN solo embarque sin vincular;
 *  - exactamente UN documento de Siesa (no anulado, no usado por otro embarque)
 *    contiene TODOS los ítems vinculados de la orden con cantidades iguales a lo
 *    ordenado (tolerancia 1 %).
 * En cualquier otro caso no hace nada: queda para revisión humana.
 */
const DIAS_HACIA_ATRAS = 120;
const DIA_MS = 24 * 60 * 60 * 1000;

export function elegirDocumentoUnico(
  idsItems: number[],
  cantidades: Map<number, number>,
  documentos: DocumentoImportacionSiesa[],
): DocumentoImportacionSiesa | null {
  if (idsItems.length === 0) return null;
  const completos = documentos.filter((d) => {
    if (d.estado === "ANULADO") return false;
    return idsItems.every((id) => {
      const ordenada = cantidades.get(id);
      const linea = d.lineas.find((l) => l.itemRowId === id);
      if (ordenada === undefined || !linea) return false;
      return Math.abs(linea.cantidadImportada - ordenada) <= Math.max(1, ordenada * 0.01);
    });
  });
  return completos.length === 1 ? completos[0] : null;
}

export async function autovincularLotesSiesa(tenantId: string, ciaId: number): Promise<number> {
  const ordenes = await prisma.ordenCompraIntl.findMany({
    where: { tenantId, eliminado: false, estado: "Confirmada" },
    select: {
      id: true,
      numeroOrden: true,
      items: { select: { itemRowId: true, siesaCiaId: true, cantidad: true } },
      lotes: {
        select: {
          id: true,
          blAwb: true,
          fechaEmbarque: true,
          createdAt: true,
          siesaImportDoctoRowId: true,
        },
      },
    },
  });
  const sinVinculo = ordenes.filter(
    (o) => o.lotes.filter((l) => l.siesaImportDoctoRowId === null).length === 1,
  );
  if (sinVinculo.length === 0) return 0;

  const ocupados = new Set(
    (
      await prisma.loteImportacion.findMany({
        where: { tenantId, siesaImportDoctoRowId: { not: null }, ordenCompra: ORDEN_VIGENTE },
        select: { siesaImportDoctoRowId: true },
      })
    ).map((l) => l.siesaImportDoctoRowId),
  );

  let vinculados = 0;
  for (const o of sinVinculo) {
    const lote = o.lotes.find((l) => l.siesaImportDoctoRowId === null)!;
    const vinculados_ = o.items.filter((i) => i.itemRowId && i.siesaCiaId === ciaId);
    if (vinculados_.length === 0) continue;
    const desde = new Date(
      (lote.fechaEmbarque ?? lote.createdAt).getTime() - DIAS_HACIA_ATRAS * DIA_MS,
    );
    const docs = (await listarDocumentosImportacionSiesa(ciaId, { desde })).filter(
      (d) => !ocupados.has(d.rowId),
    );
    const elegido = elegirDocumentoUnico(
      vinculados_.map((i) => i.itemRowId as number),
      new Map(vinculados_.map((i) => [i.itemRowId as number, Number(i.cantidad)])),
      docs,
    );
    if (!elegido) continue;
    try {
      await prisma.$transaction(async (tx) => {
        await liberarVinculosSiesaDeAnuladas(tx, tenantId, { documentoRowId: elegido.rowId }, null);
        const r = await tx.loteImportacion.updateMany({
          where: { id: lote.id, tenantId, siesaImportDoctoRowId: null },
          data: { siesaImportDoctoRowId: elegido.rowId },
        });
        if (r.count !== 1) return;
        await tx.importacionHistorial.create({
          data: {
            ordenCompraId: o.id,
            actor: "Sistema",
            accion: "Embarque vinculado automáticamente con Siesa",
            detalle: `Lote ${lote.blAwb}: documento ${elegido.numero} (coincide en todos los ítems y cantidades).`,
            origen: "Sistema",
            etapa: "Embarque",
          },
        });
        await tx.auditoria.create({
          data: {
            tenantId,
            usuarioId: null,
            accion: "IMPORTACION_LOTE_VINCULADO_SIESA_AUTO",
            entidadTipo: "LoteImportacion",
            entidadId: lote.id,
            detalle: `Embarque vinculado automáticamente con el documento ${elegido.numero} de Siesa.`,
            datosNuevos: JSON.stringify({ documentoRowId: elegido.rowId, numero: elegido.numero }),
          },
        });
        ocupados.add(elegido.rowId);
        vinculados += 1;
      });
    } catch (error) {
      // P2002: otro embarque tomó el documento al mismo tiempo → no es un error.
      if (!(
        typeof error === "object" &&
        error !== null &&
        (error as { code?: string }).code === "P2002"
      ))
        throw error;
    }
  }
  return vinculados;
}
