import { getSiesaPool } from "../../config/siesa";

/** Consultas de SOLO LECTURA a Siesa para armar el plano. Siempre filtran por compañía. */

export interface ClienteConSaldo {
  rowid: number;
  nombre: string;
  nit: string;
  saldo: number;
  facturas: number;
}

export interface FacturaAbierta {
  rowid: number;
  /** Código del tercero (f200_id), el que pide el plano. */
  tercero: string;
  terceroNombre: string;
  auxiliar: string;
  co: string;
  un: string;
  sucursal: string;
  tipoDocto: string;
  consecutivo: number;
  cuota: number;
  fecha: Date | null;
  vence: Date | null;
  /** Saldo menos lo ya cubierto con cheques posfechados. */
  saldo: number;
  /** Vendedor de la sucursal del cliente; va como cobrador. */
  vendedor: string | null;
}

// Cartera de clientes (cuentas 13xx) con documento cruce y saldo por cubrir.
const SALDO = "(s.f353_total_db - s.f353_total_cr - ISNULL(s.f353_total_ch_postf, 0))";
const FILTRO_CARTERA = `
  s.f353_id_cia = @cia
  AND s.f353_fecha_cancelacion IS NULL
  AND s.f353_id_tipo_docto_cruce IS NOT NULL
  AND a.f253_id LIKE '13%'
  AND ${SALDO} > 0`;
const DESDE = `
  FROM t353_co_saldo_abierto s
  JOIN t200_mm_terceros t ON t.f200_rowid = s.f353_rowid_tercero
  JOIN t253_co_auxiliares a
    ON a.f253_rowid = s.f353_rowid_auxiliar AND a.f253_id_cia = s.f353_id_cia`;

export async function buscarClientes(cia: number, texto: string): Promise<ClienteConSaldo[]> {
  const pool = await getSiesaPool();
  const patron = `%${texto.replace(/[[%_]/g, "[$&]")}%`;
  const { recordset } = await pool.request().input("cia", cia).input("patron", patron)
    .query<ClienteConSaldo>(`
      SELECT TOP 20
        t.f200_rowid AS rowid,
        RTRIM(t.f200_razon_social) AS nombre,
        RTRIM(t.f200_nit) AS nit,
        SUM(${SALDO}) AS saldo,
        COUNT(*) AS facturas
      ${DESDE}
      WHERE ${FILTRO_CARTERA}
        AND (t.f200_razon_social LIKE @patron OR t.f200_nit LIKE @patron)
      GROUP BY t.f200_rowid, t.f200_razon_social, t.f200_nit
      ORDER BY t.f200_razon_social
    `);
  return recordset.map((r) => ({ ...r, saldo: Number(r.saldo) }));
}

// Columnas y cruces de una factura abierta.
const SELECT_FACTURA = `
      SELECT
        s.f353_rowid AS rowid,
        RTRIM(t.f200_id) AS tercero,
        RTRIM(t.f200_razon_social) AS terceroNombre,
        RTRIM(a.f253_id) AS auxiliar,
        RTRIM(s.f353_id_co_cruce) AS co,
        RTRIM(s.f353_id_un_cruce) AS un,
        RTRIM(s.f353_id_sucursal) AS sucursal,
        RTRIM(s.f353_id_tipo_docto_cruce) AS tipoDocto,
        s.f353_consec_docto_cruce AS consecutivo,
        s.f353_nro_cuota_cruce AS cuota,
        s.f353_fecha AS fecha,
        s.f353_fecha_vcto AS vence,
        ${SALDO} AS saldo,
        RTRIM(c.f201_id_vendedor) AS vendedor
      ${DESDE}
      LEFT JOIN t201_mm_clientes c
        ON c.f201_id_cia = s.f353_id_cia
        AND c.f201_rowid_tercero = s.f353_rowid_tercero
        AND c.f201_id_sucursal = s.f353_id_sucursal`;

const aFactura = (r: FacturaAbierta): FacturaAbierta => ({
  ...r,
  rowid: Number(r.rowid),
  saldo: Number(r.saldo),
  consecutivo: Number(r.consecutivo),
  cuota: Number(r.cuota),
});

export async function facturasAbiertas(
  cia: number,
  terceroRowId: number,
): Promise<FacturaAbierta[]> {
  const pool = await getSiesaPool();
  const { recordset } = await pool.request().input("cia", cia).input("tercero", terceroRowId)
    .query<FacturaAbierta>(`
      ${SELECT_FACTURA}
      WHERE ${FILTRO_CARTERA} AND s.f353_rowid_tercero = @tercero
      ORDER BY COALESCE(s.f353_fecha_vcto, s.f353_fecha), s.f353_consec_docto_cruce
    `);
  return recordset.map(aFactura);
}

/** Las facturas pedidas que TODAVÍA tienen saldo en Siesa (las demás no vuelven). */
export async function facturasAbiertasPorRowid(
  cia: number,
  rowids: number[],
): Promise<FacturaAbierta[]> {
  const pool = await getSiesaPool();
  const unicos = [...new Set(rowids)];
  const resultado: FacturaAbierta[] = [];
  // SQL Server admite máximo ~2100 parámetros por consulta.
  for (let i = 0; i < unicos.length; i += 500) {
    const peticion = pool.request().input("cia", cia);
    const marcas = unicos.slice(i, i + 500).map((id, n) => {
      peticion.input(`r${n}`, id);
      return `@r${n}`;
    });
    const { recordset } = await peticion.query<FacturaAbierta>(`
      ${SELECT_FACTURA}
      WHERE ${FILTRO_CARTERA} AND s.f353_rowid IN (${marcas.join(",")})
    `);
    resultado.push(...recordset.map(aFactura));
  }
  return resultado;
}

export async function listarBancosYCajas(cia: number) {
  const pool = await getSiesaPool();
  const bancos = await pool.request().query<{ id: string; nombre: string }>(`
    SELECT RTRIM(f016_id) AS id, RTRIM(f016_descripcion) AS nombre
    FROM t016_mm_bancos ORDER BY f016_descripcion
  `);
  const cajas = await pool.request().input("cia", cia).query<{
    co: string;
    id: string;
    nombre: string;
  }>(`
      SELECT RTRIM(f291_id_co) AS co, RTRIM(f291_id) AS id, RTRIM(f291_descripcion) AS nombre
      FROM t291_co_cajas WHERE f291_id_cia = @cia ORDER BY f291_id_co, f291_id
    `);
  return { bancos: bancos.recordset, cajas: cajas.recordset };
}
