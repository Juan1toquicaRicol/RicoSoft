import { getSiesaPool } from "../../config/siesa";
import {
  leerFacturaElectronicaSiesa,
  type FacturaElectronicaSiesa,
} from "./siesa-factura-electronica";

/**
 * Saldos abiertos reales de terceros, módulo Financiero de Siesa
 * (t353_co_saldo_abierto) — confirmado en vivo: sigue alimentándose HOY
 * (documentos con fecha 2026-09-01), a diferencia de t5353_saldos_cxc /
 * t5354_saldos_cxp (las tablas "oficiales" de cartera/CxP), que dejaron de
 * usarse en 2018 y hoy solo devolverían un acumulado congelado y falso.
 *
 * t353.rowid_docto referencia SIEMPRE t350_co_docto_contable (verificado en
 * vivo: 100% de match, para todos los tipos de documento reales).
 *
 * Clasificación cartera (nos deben) vs CxP (debemos): NO se usa el código
 * de tipo de documento (id_tipo_docto_cruce) — se probó y varía por
 * compañía/configuración (facturas de compra reales aparecieron bajo ~10
 * códigos internos distintos y no documentados, ej. FPI/CS/DSF/DEC). En su
 * lugar se aplica la convención contable universal de partida doble para un
 * auxiliar de terceros: saldo débito (total_db > total_cr) = el tercero nos
 * debe (cartera); saldo crédito (total_cr > total_db) = le debemos
 * (CxP). Verificado con datos reales: las facturas de venta (tipos
 * FV/FVE/FVC, confirmadas por join 1:1 contra
 * t461_cm_docto_factura_venta) siempre tienen saldo débito; las causaciones
 * de gastos a proveedores reales (notas como "ARRENDAMIENTO IMPRESORA",
 * "SUSCRIPCION PLATAFORMA...", con terceros reales y fecha de vencimiento
 * real) siempre tienen saldo crédito.
 */
export interface SaldoAbiertoSiesa {
  terceroRowId: number | null;
  terceroNombre: string | null;
  terceroNit: string | null;
  vence: Date;
  /** total_db - total_cr. Positivo = nos deben (cartera). Negativo = debemos (CxP). */
  saldo: number;
  /**
   * Identificación del documento que origina el saldo (f353_*_cruce), para
   * mostrar el detalle factura por factura. Opcionales: los consumidores que
   * solo agregan totales (resumen gerencial) no los necesitan. Columnas
   * verificadas en vivo vía INFORMATION_SCHEMA (2026-12-03).
   */
  /** f353_id_tipo_docto_cruce, sin espacios de relleno (char). Ej. FVE, FV, FVC, CE. */
  tipoDocto?: string | null;
  /** f353_prefijo_cruce. */
  prefijo?: string | null;
  /** f353_consec_docto_cruce. */
  consecutivo?: number | null;
  /** f353_nro_cuota_cruce. */
  nroCuota?: number | null;
  /** f353_fecha: fecha del documento en el saldo abierto. */
  fecha?: Date | null;
}

/**
 * `terceroRowId` opcional: acota el saldo abierto a UN tercero (usado por la
 * ficha 360 del cliente, CRM) — omitido, se comporta exactamente igual que
 * antes (cartera completa del tenant, usada por GET /creditos/cartera-siesa).
 */
export async function leerSaldosAbiertosSiesa(
  ciaId: number,
  terceroRowId?: number,
): Promise<SaldoAbiertoSiesa[]> {
  const pool = await getSiesaPool();
  const request = pool.request().input("ciaId", ciaId);
  if (terceroRowId !== undefined) request.input("terceroRowId", terceroRowId);
  const { recordset } = await request.query<{
    terceroRowId: number | null;
    terceroNombre: string | null;
    terceroNit: string | null;
    vence: Date;
    saldo: number;
    tipoDocto: string | null;
    prefijo: string | null;
    consecutivo: number | null;
    nroCuota: number | null;
    fecha: Date | null;
  }>(`
    SELECT
      s.f353_rowid_tercero AS terceroRowId,
      tc.f200_razon_social AS terceroNombre,
      tc.f200_nit AS terceroNit,
      COALESCE(s.f353_fecha_vcto, s.f353_fecha) AS vence,
      (s.f353_total_db - s.f353_total_cr) AS saldo,
      RTRIM(s.f353_id_tipo_docto_cruce) AS tipoDocto,
      RTRIM(s.f353_prefijo_cruce) AS prefijo,
      s.f353_consec_docto_cruce AS consecutivo,
      s.f353_nro_cuota_cruce AS nroCuota,
      s.f353_fecha AS fecha
    FROM t353_co_saldo_abierto s
    LEFT JOIN t200_mm_terceros tc ON tc.f200_rowid = s.f353_rowid_tercero
    WHERE s.f353_id_cia = @ciaId
      AND s.f353_fecha_cancelacion IS NULL
      AND (s.f353_total_db - s.f353_total_cr) <> 0
      ${terceroRowId !== undefined ? "AND s.f353_rowid_tercero = @terceroRowId" : ""}
  `);
  return recordset.map((r) => ({
    terceroRowId: r.terceroRowId,
    terceroNombre: r.terceroNombre,
    terceroNit: r.terceroNit,
    vence: r.vence,
    saldo: Number(r.saldo ?? 0),
    tipoDocto: r.tipoDocto || null,
    prefijo: r.prefijo || null,
    consecutivo: r.consecutivo,
    nroCuota: r.nroCuota,
    fecha: r.fecha,
  }));
}

export interface LineaFacturaSiesa {
  referencia: string | null;
  descripcion: string | null;
  unidadMedida: string | null;
  /** Lote de la línea de venta (v470_ventas.v470_id_lote); null si Siesa no lo trae. */
  lote: string | null;
  cantidad: number;
  precioUnitario: number;
  bruto: number;
  descuento: number;
  impuestos: number;
  neto: number;
}

export interface DetalleFacturaSiesa {
  fecha: Date;
  bruto: number;
  descuento: number;
  impuestos: number;
  neto: number;
  /** Retenciones practicadas a la factura (f461_vlr_ret). */
  retenciones: number;
  /** Valor que quedó por cobrar (cuentas por cobrar) al facturar. */
  cuentasPorCobrar: number;
  lineas: LineaFacturaSiesa[];
  /** Factura electrónica certificada en la DIAN; null si Siesa no la tiene o no se pudo leer. */
  facturaElectronica: FacturaElectronicaSiesa | null;
}

/**
 * Detalle de UNA factura de venta de un cliente, identificada como en la cartera abierta
 * (tipo de documento + prefijo + consecutivo, t353 -> t350). Encabezado en t461 y líneas en
 * v470_ventas (mismas fuentes ya usadas para los despachos). Verificado en vivo: las líneas
 * suman el neto de la factura. Solo lectura. Se exige que la factura sea del cliente pedido,
 * así un consecutivo ajeno no devuelve datos de otro tercero. Devuelve null si el documento
 * no es una factura de venta (p. ej. una nota crédito) o no existe.
 */
export async function leerDetalleFacturaCliente(
  ciaId: number,
  clienteRowId: number,
  doc: { tipoDocto: string; prefijo: string; consecutivo: number },
): Promise<DetalleFacturaSiesa | null> {
  const pool = await getSiesaPool();
  const { recordset: cab } = await pool
    .request()
    .input("ciaId", ciaId)
    .input("clienteRowId", clienteRowId)
    .input("tipoDocto", doc.tipoDocto)
    .input("prefijo", doc.prefijo)
    .input("consecutivo", doc.consecutivo).query<{
    docRowId: number;
    fecha: Date;
    bruto: number;
    descuento: number;
    impuestos: number;
    neto: number;
    retenciones: number | null;
    cuentasPorCobrar: number;
  }>(`
    SELECT TOP 1
      f.f461_rowid_docto AS docRowId,
      f.f461_id_fecha AS fecha,
      f.f461_vlr_bruto AS bruto,
      f.f461_vlr_dscto AS descuento,
      f.f461_vlr_imp AS impuestos,
      f.f461_vlr_neto AS neto,
      f.f461_vlr_ret AS retenciones,
      f.f461_vlr_cxc AS cuentasPorCobrar
    FROM t350_co_docto_contable d
    INNER JOIN t461_cm_docto_factura_venta f
      ON f.f461_rowid_docto = d.f350_rowid AND f.f461_id_cia = d.f350_id_cia
    WHERE d.f350_id_cia = @ciaId
      AND RTRIM(d.f350_id_tipo_docto) = @tipoDocto
      AND RTRIM(d.f350_prefijo) = @prefijo
      AND d.f350_consec_docto = @consecutivo
      AND f.f461_rowid_tercero_fact = @clienteRowId
  `);
  const c = cab[0];
  if (!c) return null;

  return {
    fecha: c.fecha,
    bruto: Number(c.bruto ?? 0),
    descuento: Number(c.descuento ?? 0),
    impuestos: Number(c.impuestos ?? 0),
    neto: Number(c.neto ?? 0),
    retenciones: Number(c.retenciones ?? 0),
    cuentasPorCobrar: Number(c.cuentasPorCobrar ?? 0),
    lineas: await leerLineasFactura(ciaId, c.docRowId),
    facturaElectronica: await leerFacturaElectronicaOpcional(ciaId, c.docRowId),
  };
}

/** La factura electrónica es un dato adicional: si falla su lectura, el detalle se muestra igual. */
async function leerFacturaElectronicaOpcional(
  ciaId: number,
  docRowId: number,
): Promise<FacturaElectronicaSiesa | null> {
  try {
    return await leerFacturaElectronicaSiesa(ciaId, docRowId);
  } catch (error) {
    console.error("No se pudo leer la factura electrónica en Siesa:", error);
    return null;
  }
}

/** Líneas de producto (con lote) de UNA factura de venta, por su id interno de Siesa (f461_rowid_docto). */
async function leerLineasFactura(ciaId: number, docRowId: number): Promise<LineaFacturaSiesa[]> {
  const pool = await getSiesaPool();
  const { recordset: lin } = await pool.request().input("ciaId", ciaId).input("docRowId", docRowId)
    .query<{
    referencia: string | null;
    descripcion: string | null;
    unidadMedida: string | null;
    lote: string | null;
    cantidad: number;
    precio: number;
    bruto: number;
    descuento: number;
    impuestos: number;
    neto: number;
  }>(`
    SELECT
      it.f120_referencia AS referencia,
      it.f120_descripcion AS descripcion,
      LTRIM(RTRIM(v.v470_id_unidad_medida)) AS unidadMedida,
      LTRIM(RTRIM(v.v470_id_lote)) AS lote,
      v.v470_cant_base AS cantidad,
      v.v470_precio_uni AS precio,
      v.v470_vlr_bruto AS bruto,
      v.v470_vlr_dscto_linea AS descuento,
      v.v470_vlr_imp AS impuestos,
      v.v470_vlr_neto AS neto
    FROM v470_ventas v
    LEFT JOIN t120_mc_items it ON it.f120_rowid = v.v470_rowid_item_ext
    WHERE v.v470_id_cia = @ciaId AND v.v470_rowid_docto_fact = @docRowId
    ORDER BY v.v470_rowid
  `);
  return lin.map((l) => ({
    referencia: l.referencia?.trim() || null,
    descripcion: l.descripcion?.trim() || null,
    unidadMedida: l.unidadMedida?.trim() || null,
    lote: l.lote?.trim() || null,
    cantidad: Number(l.cantidad ?? 0),
    precioUnitario: Number(l.precio ?? 0),
    bruto: Number(l.bruto ?? 0),
    descuento: Number(l.descuento ?? 0),
    impuestos: Number(l.impuestos ?? 0),
    neto: Number(l.neto ?? 0),
  }));
}

/** "FVE FV-32413": tipo de documento + prefijo + consecutivo, tal como se identifica la factura en Siesa. */
export function formatearNumeroFactura(
  tipoDocto: string | null,
  prefijo: string | null,
  consecutivo: number | null,
): string | null {
  if (consecutivo === null || consecutivo === undefined) return null;
  const pref = prefijo?.trim();
  const num = pref ? `${pref}-${consecutivo}` : String(consecutivo);
  const tipo = tipoDocto?.trim();
  return tipo ? `${tipo} ${num}` : num;
}

export interface DetalleFacturaVentaSiesa extends DetalleFacturaSiesa {
  numero: string | null;
  clienteNombre: string | null;
  clienteNit: string | null;
  /** Datos de la vista imprimible; null si no se pudieron leer (el detalle se muestra igual). */
  encabezado: EncabezadoFacturaSiesa | null;
}

/**
 * Detalle de UNA factura de venta por su id interno (f461_rowid_docto) — para abrirla desde
 * el detalle de lotes de un producto. La compañía Siesa sale del tenant autenticado y la
 * consulta la exige (f461_id_cia), así un id de otra compañía no devuelve nada. Solo lectura.
 * Devuelve null si no existe en esa compañía.
 */
export async function leerDetalleFacturaPorId(
  ciaId: number,
  docRowId: number,
): Promise<DetalleFacturaVentaSiesa | null> {
  const pool = await getSiesaPool();
  const { recordset: cab } = await pool.request().input("ciaId", ciaId).input("docRowId", docRowId)
    .query<{
    fecha: Date;
    bruto: number;
    descuento: number;
    impuestos: number;
    neto: number;
    retenciones: number | null;
    cuentasPorCobrar: number;
    tipoDocto: string | null;
    prefijo: string | null;
    consecutivo: number | null;
    clienteNombre: string | null;
    clienteNit: string | null;
  }>(`
    SELECT TOP 1
      f.f461_id_fecha AS fecha,
      f.f461_vlr_bruto AS bruto,
      f.f461_vlr_dscto AS descuento,
      f.f461_vlr_imp AS impuestos,
      f.f461_vlr_neto AS neto,
      f.f461_vlr_ret AS retenciones,
      f.f461_vlr_cxc AS cuentasPorCobrar,
      RTRIM(d.f350_id_tipo_docto) AS tipoDocto,
      RTRIM(d.f350_prefijo) AS prefijo,
      d.f350_consec_docto AS consecutivo,
      tc.f200_razon_social AS clienteNombre,
      tc.f200_nit AS clienteNit
    FROM t461_cm_docto_factura_venta f
    LEFT JOIN t350_co_docto_contable d
      ON d.f350_rowid = f.f461_rowid_docto AND d.f350_id_cia = f.f461_id_cia
    LEFT JOIN t200_mm_terceros tc ON tc.f200_rowid = f.f461_rowid_tercero_fact
    WHERE f.f461_id_cia = @ciaId AND f.f461_rowid_docto = @docRowId
  `);
  const c = cab[0];
  if (!c) return null;
  return {
    fecha: c.fecha,
    bruto: Number(c.bruto ?? 0),
    descuento: Number(c.descuento ?? 0),
    impuestos: Number(c.impuestos ?? 0),
    neto: Number(c.neto ?? 0),
    retenciones: Number(c.retenciones ?? 0),
    cuentasPorCobrar: Number(c.cuentasPorCobrar ?? 0),
    lineas: await leerLineasFactura(ciaId, docRowId),
    facturaElectronica: await leerFacturaElectronicaOpcional(ciaId, docRowId),
    numero: formatearNumeroFactura(c.tipoDocto, c.prefijo, c.consecutivo),
    clienteNombre: c.clienteNombre?.trim() || null,
    clienteNit: c.clienteNit?.trim() || null,
    encabezado: await leerEncabezadoFacturaOpcional(ciaId, docRowId),
  };
}

export interface LineaImpuestoSiesa {
  descripcion: string;
  base: number;
  tasa: number;
  valor: number;
}

/** Datos para la vista imprimible de la factura (formato Siesa). Solo lectura. */
export interface EncabezadoFacturaSiesa {
  empresa: {
    razonSocial: string | null;
    nit: string | null;
    dv: string | null;
    notas: string | null;
  };
  cliente: { nit: string | null; razonSocial: string | null; sucursal: string | null };
  contacto: {
    nombre: string | null;
    direccion: string | null;
    ciudad: string | null;
    telefono: string | null;
  };
  vendedor: string | null;
  ordenCompra: string | null;
  documentoAlterno: string | null;
  condicionPago: string | null;
  /** "Contado" o "Crédito", según los días de vencimiento de la condición de pago. */
  formaPago: string | null;
  fechaVencimiento: Date | null;
  moneda: string | null;
  notas: string | null;
  remisiones: string[];
  /** Cuentas de impuestos del documento (t351: crédito con base gravable). tasa = valor/base. */
  impuestos: LineaImpuestoSiesa[];
  /** Retenciones del documento (t351: débito con base gravable). */
  retenciones: LineaImpuestoSiesa[];
}

export async function leerEncabezadoFacturaSiesa(
  ciaId: number,
  docRowId: number,
): Promise<EncabezadoFacturaSiesa | null> {
  const pool = await getSiesaPool();
  const req = () => pool.request().input("ciaId", ciaId).input("docRowId", docRowId);
  const { recordset } = await req().query<Record<string, unknown>>(`
    SELECT
      c.f010_razon_social AS empRazon, c.f010_nit AS empNit, c.f010_dv_nit AS empDv, c.f010_notas AS empNotas,
      cl.f200_nit AS cliNit, cl.f200_razon_social AS cliRazon, cc.f201_descripcion_sucursal AS cliSuc,
      v.f200_razon_social AS vendNombre,
      f.f461_num_docto_referencia AS oc, f.f461_referencia AS docAlt, f.f461_notas AS notas,
      f.f461_id_moneda_docto AS moneda, f.f461_cond_pago_dias_vcto AS diasVcto,
      cp.f208_descripcion AS condicion,
      (SELECT MAX(s.f353_fecha_vcto) FROM t353_co_saldo_abierto s
        WHERE s.f353_rowid_docto = f.f461_rowid_docto AND s.f353_id_cia = f.f461_id_cia) AS vcto,
      ct.f015_contacto AS ctNombre, ct.f015_direccion1 AS ctDir, ct.f015_telefono AS ctTel,
      ci.f013_descripcion AS ctCiudad
    FROM t461_cm_docto_factura_venta f
    LEFT JOIN t010_mm_companias c ON c.f010_id = f.f461_id_cia
    LEFT JOIN t200_mm_terceros cl ON cl.f200_rowid = f.f461_rowid_tercero_fact
    LEFT JOIN t200_mm_terceros v ON v.f200_rowid = f.f461_rowid_tercero_vendedor
    LEFT JOIN t201_mm_clientes cc ON cc.f201_rowid_tercero = f.f461_rowid_tercero_fact
      AND cc.f201_id_sucursal = f.f461_id_sucursal_fact AND cc.f201_id_cia = f.f461_id_cia
    LEFT JOIN t208_mm_condiciones_pago cp ON cp.f208_id = f.f461_id_cond_pago AND cp.f208_id_cia = f.f461_id_cia
    LEFT JOIN t215_mm_puntos_envio_cliente pe ON pe.f215_rowid = f.f461_rowid_punto_envio_rem
    OUTER APPLY (
      SELECT TOP 1 k.* FROM t015_mm_contactos k
      WHERE k.f015_rowid IN (f.f461_rowid_contacto_docto_rem, pe.f215_rowid_contacto, cc.f201_rowid_contacto)
      ORDER BY CASE k.f015_rowid WHEN f.f461_rowid_contacto_docto_rem THEN 0 WHEN pe.f215_rowid_contacto THEN 1 ELSE 2 END
    ) ct
    LEFT JOIN t013_mm_ciudades ci ON ci.f013_id_pais = ct.f015_id_pais
      AND ci.f013_id_depto = ct.f015_id_depto AND ci.f013_id = ct.f015_id_ciudad
    WHERE f.f461_id_cia = @ciaId AND f.f461_rowid_docto = @docRowId
  `);
  const r = recordset[0];
  if (!r) return null;
  const rem = await req().query<{ t: string | null; c: number | null }>(`
    SELECT RTRIM(n.f350_id_tipo_docto) AS t, n.f350_consec_docto AS c
    FROM t460_cm_docto_remision_venta r
    JOIN t350_co_docto_contable n ON n.f350_rowid = r.f460_rowid_docto
    WHERE r.f460_id_cia = @ciaId AND r.f460_rowid_docto_factura = @docRowId
    ORDER BY n.f350_consec_docto
  `);
  const imp = await req().query<{ d: string | null; db: number; cr: number; base: number }>(`
    SELECT a.f253_descripcion AS d, m.f351_valor_db AS db, m.f351_valor_cr AS cr, m.f351_base_gravable AS base
    FROM t351_co_mov_docto m
    LEFT JOIN t253_co_auxiliares a ON a.f253_rowid = m.f351_rowid_auxiliar
    WHERE m.f351_id_cia = @ciaId AND m.f351_rowid_docto = @docRowId AND m.f351_base_gravable > 0
  `);
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const linea = (x: { d: string | null; base: number }, valor: number): LineaImpuestoSiesa => ({
    descripcion: x.d?.trim() || "—",
    base: Number(x.base),
    tasa: Number(x.base) > 0 ? Math.round((valor / Number(x.base)) * 1000) / 10 : 0,
    valor,
  });
  const nombreContacto = s(r.ctNombre);
  return {
    empresa: { razonSocial: s(r.empRazon), nit: s(r.empNit), dv: s(r.empDv), notas: s(r.empNotas) },
    cliente: { nit: s(r.cliNit), razonSocial: s(r.cliRazon), sucursal: s(r.cliSuc) },
    contacto: {
      nombre: nombreContacto === "." ? null : nombreContacto,
      direccion: s(r.ctDir),
      ciudad: s(r.ctCiudad),
      telefono: s(r.ctTel),
    },
    vendedor: s(r.vendNombre),
    ordenCompra: s(r.oc),
    documentoAlterno: s(r.docAlt),
    condicionPago: s(r.condicion),
    formaPago:
      r.diasVcto === null || r.diasVcto === undefined
        ? null
        : Number(r.diasVcto) > 0
          ? "Crédito"
          : "Contado",
    fechaVencimiento: (r.vcto as Date | null) ?? null,
    moneda: s(r.moneda),
    notas: s(r.notas),
    remisiones: rem.recordset
      .filter((x) => x.c !== null)
      .map((x) => `${x.t ? `${x.t}-` : ""}${String(x.c).padStart(8, "0")}`),
    impuestos: imp.recordset.filter((x) => Number(x.cr) > 0).map((x) => linea(x, Number(x.cr))),
    retenciones: imp.recordset.filter((x) => Number(x.db) > 0).map((x) => linea(x, Number(x.db))),
  };
}

async function leerEncabezadoFacturaOpcional(
  ciaId: number,
  docRowId: number,
): Promise<EncabezadoFacturaSiesa | null> {
  try {
    return await leerEncabezadoFacturaSiesa(ciaId, docRowId);
  } catch (error) {
    console.error("No se pudo leer el encabezado de la factura en Siesa:", error);
    return null;
  }
}
