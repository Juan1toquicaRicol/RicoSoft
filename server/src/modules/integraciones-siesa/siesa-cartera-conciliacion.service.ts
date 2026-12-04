import { getSiesaPool } from "../../config/siesa";

/**
 * Lectura de SIESA para la COPIA DE TRABAJO de la cartera de clientes
 * (Créditos > Conciliación bancaria). SOLO LECTURA: nunca se escribe en Siesa.
 *
 * Es una consulta distinta de `leerSaldosAbiertosSiesa` a propósito: aquella
 * alimenta la cartera en vivo (que no se toca) y filtra solo por signo del
 * saldo; esta aplica el criterio de "cartera de clientes" decidido para la
 * conciliación y expone la clave estable de la fila (`f353_rowid`).
 *
 * Verificado en vivo, solo lectura, 2026-12-03 (compañía 1):
 *  - `f353_rowid` es la PK de t353 (PK_t353) y es única.
 *  - `f353_rowid_docto = f461_rowid_docto` (misma compañía) cruza 1:1 con la
 *    factura de venta de t461 (t461 no repite `f461_rowid_docto`), y el cliente
 *    de t353 coincide con el cliente facturado de t461.
 *  - t201 por sí sola NO discrimina (casi todos los terceros con saldo están
 *    en t201, incluidos los de comprobantes de egreso "CE" y notas): el
 *    criterio que de verdad separa facturas de venta de lo demás es t461. t201
 *    se mantiene como condición adicional de "tercero cliente".
 *  - El saldo de t353 ya viene neto de retención (total_db = f461_vlr_cxc =
 *    neto − retención en 1.034 de 1.036 FVE con retención).
 *  - Una factura saldada NO desaparece de t353: queda con `f353_fecha_cancelacion`
 *    informada y total_db = total_cr. Por eso hay `leerEstadoFilasSiesa`.
 */
export interface FacturaVentaAbiertaSiesa {
  /** f353_rowid (PK de t353). */
  siesaRowId: number;
  terceroRowId: number;
  terceroNit: string | null;
  terceroNombre: string | null;
  tipoDocto: string | null;
  prefijo: string | null;
  consecutivo: number | null;
  nroCuota: number | null;
  fechaDocumento: Date | null;
  fechaVencimiento: Date;
  /** f461_id_moneda_docto. El saldo siempre está en moneda local (COP). */
  monedaDocumento: string;
  /** f353_total_db - f353_total_cr (COP), siempre > 0. */
  saldo: number;
}

const texto = (valor: string | null | undefined): string | null => {
  const limpio = valor?.trim();
  return limpio ? limpio : null;
};

/**
 * Filas abiertas de t353 que son facturas de venta (cruce con t461) de un
 * tercero cliente (t201), con saldo a favor (> 0), de la compañía `ciaId`.
 */
export async function leerFacturasVentaAbiertasSiesa(
  ciaId: number,
): Promise<FacturaVentaAbiertaSiesa[]> {
  const pool = await getSiesaPool();
  const { recordset } = await pool.request().input("ciaId", ciaId).query<{
    siesaRowId: number;
    terceroRowId: number;
    terceroNit: string | null;
    terceroNombre: string | null;
    tipoDocto: string | null;
    prefijo: string | null;
    consecutivo: number | null;
    nroCuota: number | null;
    fechaDocumento: Date | null;
    fechaVencimiento: Date;
    monedaDocumento: string | null;
    saldo: number;
  }>(`
    SELECT
      s.f353_rowid AS siesaRowId,
      s.f353_rowid_tercero AS terceroRowId,
      tc.f200_nit AS terceroNit,
      tc.f200_razon_social AS terceroNombre,
      RTRIM(s.f353_id_tipo_docto_cruce) AS tipoDocto,
      RTRIM(s.f353_prefijo_cruce) AS prefijo,
      s.f353_consec_docto_cruce AS consecutivo,
      s.f353_nro_cuota_cruce AS nroCuota,
      s.f353_fecha AS fechaDocumento,
      COALESCE(s.f353_fecha_vcto, s.f353_fecha) AS fechaVencimiento,
      RTRIM(f.f461_id_moneda_docto) AS monedaDocumento,
      (s.f353_total_db - s.f353_total_cr) AS saldo
    FROM t353_co_saldo_abierto s
    JOIN t461_cm_docto_factura_venta f
      ON f.f461_rowid_docto = s.f353_rowid_docto AND f.f461_id_cia = s.f353_id_cia
    LEFT JOIN t200_mm_terceros tc ON tc.f200_rowid = s.f353_rowid_tercero
    WHERE s.f353_id_cia = @ciaId
      AND s.f353_fecha_cancelacion IS NULL
      AND (s.f353_total_db - s.f353_total_cr) > 0
      AND EXISTS (
        SELECT 1 FROM t201_mm_clientes c
        WHERE c.f201_rowid_tercero = s.f353_rowid_tercero AND c.f201_id_cia = s.f353_id_cia
      )
  `);

  return recordset.map((r) => ({
    siesaRowId: r.siesaRowId,
    terceroRowId: r.terceroRowId,
    terceroNit: texto(r.terceroNit),
    terceroNombre: texto(r.terceroNombre),
    tipoDocto: texto(r.tipoDocto),
    prefijo: texto(r.prefijo),
    consecutivo: r.consecutivo,
    nroCuota: r.nroCuota,
    fechaDocumento: r.fechaDocumento,
    fechaVencimiento: r.fechaVencimiento,
    monedaDocumento: texto(r.monedaDocumento) ?? "COP",
    saldo: Number(r.saldo ?? 0),
  }));
}

/** Estado actual de una fila conocida de t353, esté o no abierta. */
export interface EstadoFilaSiesa {
  /** f353_fecha_cancelacion; null = no cancelada. */
  canceladaEn: Date | null;
  /** f353_total_db - f353_total_cr. */
  saldo: number;
}

const TAMANO_LOTE_ROWIDS = 1000;

/**
 * Lee el estado de filas YA CONOCIDAS (por `f353_rowid`, la PK), incluso si
 * están canceladas: sirve para distinguir "ya se saldó / canceló" de "la fila
 * dejó de existir" cuando una fila deja de aparecer entre las abiertas. Las
 * que no existen simplemente no vienen en el resultado.
 *
 * Los rowids se validan como enteros y se insertan en la consulta; no hay texto
 * libre del usuario en ningún punto.
 */
export async function leerEstadoFilasSiesa(
  ciaId: number,
  rowIds: number[],
): Promise<Map<number, EstadoFilaSiesa>> {
  const estados = new Map<number, EstadoFilaSiesa>();
  const validos = [...new Set(rowIds)].filter((id) => Number.isInteger(id));
  if (validos.length === 0) return estados;

  const pool = await getSiesaPool();
  for (let i = 0; i < validos.length; i += TAMANO_LOTE_ROWIDS) {
    const lote = validos.slice(i, i + TAMANO_LOTE_ROWIDS);
    const { recordset } = await pool.request().input("ciaId", ciaId).query<{
      siesaRowId: number;
      canceladaEn: Date | null;
      saldo: number;
    }>(`
        SELECT
          s.f353_rowid AS siesaRowId,
          s.f353_fecha_cancelacion AS canceladaEn,
          (s.f353_total_db - s.f353_total_cr) AS saldo
        FROM t353_co_saldo_abierto s
        WHERE s.f353_id_cia = @ciaId AND s.f353_rowid IN (${lote.join(",")})
      `);
    for (const r of recordset) {
      estados.set(r.siesaRowId, { canceladaEn: r.canceladaEn, saldo: Number(r.saldo ?? 0) });
    }
  }
  return estados;
}
