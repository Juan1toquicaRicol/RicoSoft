import { getSiesaPool } from "../../config/siesa";
import { prisma } from "../../config/prisma";

/**
 * Lecturas de SOLO LECTURA de Siesa para originar un Despacho desde una
 * REMISIÓN (t460/t470) y para enlazar un despacho de factura con el pedido
 * comercial de RicoSoft. Mismas tablas y uniones que
 * comercial/pedidos-despacho.service.ts (PDV t430 -> t431 -> t470 -> t460);
 * RicoSoft nunca escribe en Siesa.
 */

export interface LineaRemisionOrigen {
  itemRowId: number;
  referencia: string | null;
  descripcion: string | null;
  cantidad: number;
}

export interface RemisionOrigen {
  remisionRowId: number;
  numero: string | null;
  anulada: boolean;
  lineas: LineaRemisionOrigen[];
}

/**
 * Líneas de UNA remisión del PDV indicado (compañía y tipo 'PDV' acotados), una
 * por ítem. Devuelve null si la remisión no pertenece a ese PDV. La unión por
 * PDV es la garantía de que la remisión es del pedido y de la compañía del tenant.
 */
export async function leerRemisionDePdv(
  ciaId: number,
  pdvRowId: number,
  remisionRowId: number,
): Promise<RemisionOrigen | null> {
  const pool = await getSiesaPool();
  const { recordset } = await pool
    .request()
    .input("ciaId", ciaId)
    .input("pdvRowId", pdvRowId)
    .input("remisionRowId", remisionRowId).query<{
    itemRowId: number | null;
    referencia: string | null;
    descripcion: string | null;
    cantidad: number | null;
    remTipo: string | null;
    remPrefijo: string | null;
    remConsec: number | null;
    remEstado: number | null;
  }>(`
      SELECT
        m.f431_rowid_item_ext AS itemRowId,
        MAX(it.f120_referencia) AS referencia,
        MAX(it.f120_descripcion) AS descripcion,
        SUM(t.f470_cant_base) AS cantidad,
        MAX(dr.f350_id_tipo_docto) AS remTipo,
        MAX(dr.f350_prefijo) AS remPrefijo,
        MAX(dr.f350_consec_docto) AS remConsec,
        MAX(dr.f350_ind_estado) AS remEstado
      FROM t431_cm_pv_movto m
      INNER JOIN t430_cm_pv_docto d
        ON d.f430_rowid = m.f431_rowid_pv_docto
        AND d.f430_id_cia = @ciaId
        AND d.f430_id_tipo_docto = 'PDV'
      INNER JOIN t470_cm_movto_invent t
        ON t.f470_rowid_pv_movto = m.f431_rowid AND t.f470_id_cia = @ciaId
      INNER JOIN t460_cm_docto_remision_venta r
        ON r.f460_rowid_docto = t.f470_rowid_docto AND r.f460_id_cia = @ciaId
      LEFT JOIN t350_co_docto_contable dr ON dr.f350_rowid = r.f460_rowid_docto
      LEFT JOIN t120_mc_items it ON it.f120_rowid = m.f431_rowid_item_ext
      WHERE m.f431_id_cia = @ciaId
        AND m.f431_rowid_pv_docto = @pdvRowId
        AND r.f460_rowid_docto = @remisionRowId
      GROUP BY m.f431_rowid_item_ext
    `);
  if (recordset.length === 0) return null;
  const f = recordset[0];
  const pref = f.remPrefijo?.trim();
  const cuerpo =
    f.remConsec === null || f.remConsec === undefined
      ? null
      : pref
        ? `${pref}-${f.remConsec}`
        : String(f.remConsec);
  const tipo = f.remTipo?.trim();
  return {
    remisionRowId,
    numero: cuerpo ? (tipo ? `${tipo}-${cuerpo}` : cuerpo) : null,
    anulada: f.remEstado === 2,
    lineas: recordset
      .filter((r) => r.itemRowId !== null)
      .map((r) => ({
        itemRowId: r.itemRowId as number,
        referencia: r.referencia?.trim() || null,
        descripcion: r.descripcion?.trim() || null,
        cantidad: Number(r.cantidad ?? 0),
      })),
  };
}

/**
 * PDV de Siesa (f430_rowid) a los que pertenecen las remisiones de UNA factura:
 * factura -> t460.f460_rowid_docto_factura -> t470 -> t431 -> t430. Solo lectura.
 * NO VERIFICADO EN VIVO: se asume que f460_rowid_docto_factura referencia el mismo
 * rowid de documento que f461_rowid_docto (la unión inversa sí la usa
 * pedidos-despacho.service.ts); si no coincide, el resultado es vacío y el
 * despacho queda sin pedido, sin error.
 */
export async function leerPdvRowIdsDeFactura(
  ciaId: number,
  facturaRowId: number,
): Promise<number[]> {
  const pool = await getSiesaPool();
  const { recordset } = await pool
    .request()
    .input("ciaId", ciaId)
    .input("facturaRowId", facturaRowId).query<{ pdvRowId: number }>(`
      SELECT DISTINCT d.f430_rowid AS pdvRowId
      FROM t460_cm_docto_remision_venta r
      INNER JOIN t470_cm_movto_invent t
        ON t.f470_rowid_docto = r.f460_rowid_docto AND t.f470_id_cia = @ciaId
      INNER JOIN t431_cm_pv_movto m ON m.f431_rowid = t.f470_rowid_pv_movto
      INNER JOIN t430_cm_pv_docto d
        ON d.f430_rowid = m.f431_rowid_pv_docto
        AND d.f430_id_cia = @ciaId
        AND d.f430_id_tipo_docto = 'PDV'
      WHERE r.f460_id_cia = @ciaId AND r.f460_rowid_docto_factura = @facturaRowId
    `);
  return recordset.map((r) => r.pdvRowId);
}

/**
 * Pedido comercial del tenant al que corresponde una factura, o null si no hay
 * (o si es ambiguo: más de un pedido distinto). Nunca lanza: es un enlace de
 * mejor esfuerzo y no debe impedir crear el despacho.
 */
export async function resolverPedidoDeFactura(
  tenantId: string,
  ciaId: number,
  facturaRowId: number,
): Promise<string | null> {
  try {
    const pdvs = await leerPdvRowIdsDeFactura(ciaId, facturaRowId);
    if (pdvs.length === 0) return null;
    const pedidos = await prisma.pedidoComercial.findMany({
      where: { tenantId, erpRowId: { in: pdvs } },
      select: { id: true },
    });
    return pedidos.length === 1 ? pedidos[0].id : null;
  } catch (error) {
    console.error("No se pudo enlazar el despacho con su pedido:", error);
    return null;
  }
}

export interface RemisionDePdv {
  pdvRowId: number;
  remisionRowId: number;
  anulada: boolean;
}

/**
 * Remisiones (sin líneas) de VARIOS PDV en pocas consultas — base de la
 * sincronización automática de despachos. Solo lectura, acotada a la compañía
 * del tenant y a PDV; los ids se validan como enteros y se consultan en bloques.
 */
export async function leerRemisionesDePdvs(
  ciaId: number,
  pdvRowIds: number[],
): Promise<RemisionDePdv[]> {
  const ids = [...new Set(pdvRowIds)].filter((n) => Number.isInteger(n));
  if (ids.length === 0) return [];
  const pool = await getSiesaPool();
  const resultado: RemisionDePdv[] = [];
  for (let i = 0; i < ids.length; i += 500) {
    const bloque = ids.slice(i, i + 500);
    const { recordset } = await pool.request().input("ciaId", ciaId).query<{
      pdvRowId: number;
      remisionRowId: number;
      estado: number | null;
    }>(`
      SELECT
        m.f431_rowid_pv_docto AS pdvRowId,
        r.f460_rowid_docto AS remisionRowId,
        MAX(dr.f350_ind_estado) AS estado
      FROM t431_cm_pv_movto m
      INNER JOIN t430_cm_pv_docto d
        ON d.f430_rowid = m.f431_rowid_pv_docto
        AND d.f430_id_cia = @ciaId
        AND d.f430_id_tipo_docto = 'PDV'
      INNER JOIN t470_cm_movto_invent t
        ON t.f470_rowid_pv_movto = m.f431_rowid AND t.f470_id_cia = @ciaId
      INNER JOIN t460_cm_docto_remision_venta r
        ON r.f460_rowid_docto = t.f470_rowid_docto AND r.f460_id_cia = @ciaId
      LEFT JOIN t350_co_docto_contable dr ON dr.f350_rowid = r.f460_rowid_docto
      WHERE m.f431_id_cia = @ciaId
        AND m.f431_rowid_pv_docto IN (${bloque.join(",")})
      GROUP BY m.f431_rowid_pv_docto, r.f460_rowid_docto
    `);
    for (const r of recordset) {
      resultado.push({
        pdvRowId: r.pdvRowId,
        remisionRowId: r.remisionRowId,
        anulada: r.estado === 2,
      });
    }
  }
  return resultado;
}
