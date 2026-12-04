import { getSiesaPool } from "../../config/siesa";
import { leerCompromisoSiesaPorPdv } from "./pedidos-compromiso.service";
import type { HechosSiesaPedido } from "./pedidos-seguimiento";

/**
 * Hechos de un PDV de Siesa que alimentan el seguimiento del pedido: aprobación,
 * cantidades comprometidas/remisionadas, retención, remisiones y facturas.
 * SOLO LECTURA. Misma regla de unión que el resto de la trazabilidad: únicamente
 * PedidoComercial.erpRowId = t430.f430_rowid, acotado a la compañía del tenant y
 * tipo 'PDV'. Las remisiones salen de t470.f470_rowid_pv_movto (línea del PDV) y la
 * factura de t460.f460_rowid_docto_factura. Número visible desde t350.
 */

interface FilaCabecera {
  creadoEl: Date | null;
  aprobadoEl: Date | null;
  aprobadoPor: string | null;
}

interface FilaRemision {
  remisionRowId: number;
  tipo: string | null;
  prefijo: string | null;
  consecutivo: number | null;
  fecha: Date | null;
  creadaEl: Date | null;
  creadaPor: string | null;
  cantidad: number | null;
  facturaRowId: number | null;
  facturaTipo: string | null;
  facturaPrefijo: string | null;
  facturaConsecutivo: number | null;
  facturaCreadaEl: Date | null;
  facturaCreadaPor: string | null;
}

/** "REM 67774" / "FVE FV-32413": tipo + prefijo + consecutivo, sin espacios sobrantes. */
export function numeroDocumentoSiesa(
  tipo: string | null,
  prefijo: string | null,
  consecutivo: number | null,
): string | null {
  if (consecutivo === null || consecutivo === undefined) return null;
  const partes = [tipo?.trim(), prefijo?.trim(), String(consecutivo)].filter(Boolean);
  return partes.join(" ");
}

/** Lee los hechos del PDV (3 consultas: resumen, cabecera y remisiones/facturas; nunca por línea). */
export async function leerHechosSiesaPedido(
  ciaId: number,
  pdvRowId: number,
): Promise<HechosSiesaPedido | null> {
  const resumen = (await leerCompromisoSiesaPorPdv(ciaId, [pdvRowId])).get(pdvRowId);
  if (!resumen) return null;

  const pool = await getSiesaPool();
  const cabecera = await pool.request().input("ciaId", ciaId).input("rowId", pdvRowId)
    .query<FilaCabecera>(`
      SELECT d.f430_fecha_ts_creacion AS creadoEl, d.f430_fecha_ts_aprobacion AS aprobadoEl, d.f430_usuario_aprobacion AS aprobadoPor
      FROM t430_cm_pv_docto d
      WHERE d.f430_id_cia = @ciaId AND d.f430_id_tipo_docto = 'PDV' AND d.f430_rowid = @rowId
    `);

  const remisiones = await pool.request().input("ciaId", ciaId).input("rowId", pdvRowId)
    .query<FilaRemision>(`
      SELECT
        t.f470_rowid_docto AS remisionRowId,
        n.f350_id_tipo_docto AS tipo,
        n.f350_prefijo AS prefijo,
        n.f350_consec_docto AS consecutivo,
        r.f460_id_fecha AS fecha,
        n.f350_fecha_ts_creacion AS creadaEl,
        n.f350_usuario_creacion AS creadaPor,
        SUM(t.f470_cant_base) AS cantidad,
        r.f460_rowid_docto_factura AS facturaRowId,
        nf.f350_id_tipo_docto AS facturaTipo,
        nf.f350_prefijo AS facturaPrefijo,
        nf.f350_consec_docto AS facturaConsecutivo,
        nf.f350_fecha_ts_creacion AS facturaCreadaEl,
        nf.f350_usuario_creacion AS facturaCreadaPor
      FROM t431_cm_pv_movto m
      INNER JOIN t430_cm_pv_docto d
        ON d.f430_rowid = m.f431_rowid_pv_docto
        AND d.f430_id_cia = @ciaId AND d.f430_id_tipo_docto = 'PDV'
      INNER JOIN t470_cm_movto_invent t
        ON t.f470_rowid_pv_movto = m.f431_rowid AND t.f470_id_cia = @ciaId
      INNER JOIN t460_cm_docto_remision_venta r ON r.f460_rowid_docto = t.f470_rowid_docto
      LEFT JOIN t350_co_docto_contable n ON n.f350_rowid = r.f460_rowid_docto
      LEFT JOIN t350_co_docto_contable nf ON nf.f350_rowid = r.f460_rowid_docto_factura
      WHERE m.f431_id_cia = @ciaId AND m.f431_rowid_pv_docto = @rowId
      GROUP BY
        t.f470_rowid_docto, n.f350_id_tipo_docto, n.f350_prefijo, n.f350_consec_docto,
        r.f460_id_fecha, n.f350_fecha_ts_creacion, n.f350_usuario_creacion,
        r.f460_rowid_docto_factura, nf.f350_id_tipo_docto, nf.f350_prefijo,
        nf.f350_consec_docto, nf.f350_fecha_ts_creacion, nf.f350_usuario_creacion
      ORDER BY r.f460_id_fecha, t.f470_rowid_docto
    `);

  const cab = cabecera.recordset[0];
  return {
    creadoEl: cab?.creadoEl ?? null,
    aprobadoEl: cab?.aprobadoEl ?? null,
    aprobadoPor: cab?.aprobadoPor?.trim() || null,
    cantidadPedida: resumen.cantidadPedida,
    cantidadComprometida: resumen.cantidadComprometida,
    motivosRetencion: resumen.motivosRetencion,
    retenidoPor: resumen.retenidoPor,
    retenidoEl: resumen.retenidoEl,
    remisiones: remisiones.recordset.map((r) => ({
      rowId: r.remisionRowId,
      numero: numeroDocumentoSiesa(r.tipo, r.prefijo, r.consecutivo),
      fecha: r.creadaEl ?? r.fecha,
      actor: r.creadaPor?.trim() || null,
      cantidad: Number(r.cantidad ?? 0),
      facturaRowId: r.facturaRowId,
      facturaNumero: numeroDocumentoSiesa(r.facturaTipo, r.facturaPrefijo, r.facturaConsecutivo),
      facturaFecha: r.facturaCreadaEl,
      facturaActor: r.facturaCreadaPor?.trim() || null,
    })),
  };
}
