import { getSiesaPool } from "../../config/siesa";

/**
 * Remisiones de UN cliente, encabezado paginado. Incluye tanto remisiones
 * con pedido (f460_rowid_pv_docto no nulo) como sin pedido — venta directa
 * (f470_id_concepto=501) o devolución (502), ver leerLineasRemisionSiesa
 * para el detalle que permite distinguirlas. No se fuerza ninguna relación
 * con pedido que no exista físicamente (confirmado con datos reales:
 * ~11.6K movimientos de remisión sin línea de pedido asociada).
 */
export interface RemisionClienteSiesa {
  remisionRowId: number;
  fecha: Date;
  pedidoRowId: number | null;
  numeroPedido: number | null;
  facturaRowId: number | null;
  valorNeto: number;
  cantidadTotal: number;
  numLineas: number;
}

const WHERE_REMISIONES_CLIENTE =
  "r.f460_id_cia = @ciaId AND r.f460_rowid_tercero_fact = @clienteRowId";

export async function contarRemisionesClienteSiesa(
  ciaId: number,
  clienteRowId: number,
): Promise<number> {
  const pool = await getSiesaPool();
  const { recordset } = await pool
    .request()
    .input("ciaId", ciaId)
    .input("clienteRowId", clienteRowId)
    .query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM t460_cm_docto_remision_venta r WHERE ${WHERE_REMISIONES_CLIENTE}`,
    );
  return recordset[0]?.n ?? 0;
}

export async function leerRemisionesClienteSiesa(
  ciaId: number,
  clienteRowId: number,
  page: number,
  pageSize: number,
): Promise<RemisionClienteSiesa[]> {
  const pool = await getSiesaPool();
  const { recordset } = await pool
    .request()
    .input("ciaId", ciaId)
    .input("clienteRowId", clienteRowId)
    .input("skip", (page - 1) * pageSize)
    .input("take", pageSize).query<{
    remisionRowId: number;
    fecha: Date;
    pedidoRowId: number | null;
    numeroPedido: number | null;
    facturaRowId: number | null;
    valorNeto: number | null;
    cantidadTotal: number | null;
    numLineas: number | null;
  }>(`
    SELECT
      r.f460_rowid_docto AS remisionRowId,
      r.f460_id_fecha AS fecha,
      r.f460_rowid_pv_docto AS pedidoRowId,
      pd.f430_consec_docto AS numeroPedido,
      r.f460_rowid_docto_factura AS facturaRowId,
      r.f460_vlr_neto AS valorNeto,
      ISNULL(SUM(t.f470_cant_base), 0) AS cantidadTotal,
      COUNT(t.f470_rowid) AS numLineas
    FROM t460_cm_docto_remision_venta r
    LEFT JOIN t430_cm_pv_docto pd ON pd.f430_rowid = r.f460_rowid_pv_docto
    LEFT JOIN t470_cm_movto_invent t ON t.f470_rowid_docto = r.f460_rowid_docto AND t.f470_id_cia = @ciaId
    WHERE ${WHERE_REMISIONES_CLIENTE}
    GROUP BY
      r.f460_rowid_docto, r.f460_id_fecha, r.f460_rowid_pv_docto, pd.f430_consec_docto,
      r.f460_rowid_docto_factura, r.f460_vlr_neto
    ORDER BY r.f460_id_fecha DESC, r.f460_rowid_docto DESC
    OFFSET @skip ROWS FETCH NEXT @take ROWS ONLY
  `);

  return recordset.map((r) => ({
    remisionRowId: r.remisionRowId,
    fecha: r.fecha,
    pedidoRowId: r.pedidoRowId,
    numeroPedido: r.numeroPedido,
    facturaRowId: r.facturaRowId,
    valorNeto: Number(r.valorNeto ?? 0),
    cantidadTotal: Number(r.cantidadTotal ?? 0),
    numLineas: Number(r.numLineas ?? 0),
  }));
}

export interface LineaRemisionSiesa {
  movtoRowId: number;
  lineaPedidoRowId: number | null;
  /** 501 = venta directa/asociada a pedido, 502 = devolución — confirmado con datos reales. */
  concepto: number;
  origen: "PEDIDO" | "VENTA_DIRECTA" | "DEVOLUCION";
  itemRowId: number;
  referencia: string | null;
  descripcion: string | null;
  cantidad: number;
  unidadMedida: string | null;
  bodegaRowId: number | null;
  bodegaNombre: string | null;
  lote: string | null;
  costoTotal: number;
}

const CONCEPTO_VENTA = 501;
const CONCEPTO_DEVOLUCION = 502;

function clasificarOrigen(
  concepto: number,
  lineaPedidoRowId: number | null,
): LineaRemisionSiesa["origen"] {
  if (concepto === CONCEPTO_DEVOLUCION) return "DEVOLUCION";
  return lineaPedidoRowId !== null ? "PEDIDO" : "VENTA_DIRECTA";
}

/**
 * Líneas de UNA remisión — unida contra t460 filtrando por (ciaId,
 * clienteRowId) para impedir IDOR (mismo criterio que las líneas de
 * pedido). Trae bodega/lote reales por línea (confirmado con datos reales
 * que pueden variar entre remisiones de una misma línea de pedido).
 */
export async function leerLineasRemisionClienteSiesa(
  ciaId: number,
  clienteRowId: number,
  remisionRowId: number,
): Promise<LineaRemisionSiesa[]> {
  const pool = await getSiesaPool();
  const { recordset } = await pool
    .request()
    .input("ciaId", ciaId)
    .input("clienteRowId", clienteRowId)
    .input("remisionRowId", remisionRowId).query<{
    movtoRowId: number;
    lineaPedidoRowId: number | null;
    concepto: number;
    itemRowId: number;
    referencia: string | null;
    descripcion: string | null;
    cantidad: number;
    unidadMedida: string | null;
    bodegaRowId: number | null;
    bodegaNombre: string | null;
    lote: string | null;
    costoTotal: number;
  }>(`
    SELECT
      t.f470_rowid AS movtoRowId,
      t.f470_rowid_pv_movto AS lineaPedidoRowId,
      t.f470_id_concepto AS concepto,
      t.f470_rowid_item_ext AS itemRowId,
      it.f120_referencia AS referencia,
      it.f120_descripcion AS descripcion,
      t.f470_cant_base AS cantidad,
      t.f470_id_unidad_medida AS unidadMedida,
      t.f470_rowid_bodega AS bodegaRowId,
      b.f150_descripcion AS bodegaNombre,
      t.f470_id_lote AS lote,
      t.f470_costo_prom_tot AS costoTotal
    FROM t470_cm_movto_invent t
    INNER JOIN t460_cm_docto_remision_venta r
      ON r.f460_rowid_docto = t.f470_rowid_docto
      AND r.f460_id_cia = @ciaId
      AND r.f460_rowid_tercero_fact = @clienteRowId
    LEFT JOIN t120_mc_items it ON it.f120_rowid = t.f470_rowid_item_ext
    LEFT JOIN t150_mc_bodegas b ON b.f150_rowid = t.f470_rowid_bodega
    WHERE t.f470_id_cia = @ciaId AND t.f470_rowid_docto = @remisionRowId
    ORDER BY t.f470_rowid
  `);

  return recordset.map((r) => ({
    movtoRowId: r.movtoRowId,
    lineaPedidoRowId: r.lineaPedidoRowId,
    concepto: r.concepto,
    origen: clasificarOrigen(r.concepto, r.lineaPedidoRowId),
    itemRowId: r.itemRowId,
    referencia: r.referencia?.trim() || null,
    descripcion: r.descripcion?.trim() || null,
    cantidad: Number(r.cantidad ?? 0),
    unidadMedida: r.unidadMedida?.trim() || null,
    bodegaRowId: r.bodegaRowId,
    bodegaNombre: r.bodegaNombre?.trim() || null,
    lote: r.lote?.trim() || null,
    costoTotal: Number(r.costoTotal ?? 0),
  }));
}

export interface EncabezadoRemisionSiesa {
  remisionRowId: number;
  tipo: string | null;
  prefijo: string | null;
  consecutivo: number | null;
  fecha: Date | null;
  anulada: boolean;
  /** t010: razón social/NIT/notas (dirección, teléfono) de la compañía SIESA del tenant. */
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
    fax: string | null;
  };
  vendedor: { nit: string | null; nombre: string | null };
  /** f460_num_docto_referencia (OC del cliente). */
  ordenCompra: string | null;
  /** f460_referencia (documento alterno, ej. cotización). */
  documentoAlterno: string | null;
  pedido: { tipo: string | null; consecutivo: number | null } | null;
  observacion: string | null;
  elaboradoPor: string | null;
  aprobadoPor: string | null;
}

/**
 * Encabezado de UNA remisión para su vista imprimible. Mismo filtro
 * (ciaId, clienteRowId) que las líneas para impedir IDOR. El contacto sale
 * del documento, con respaldo en el punto de envío y en el cliente.
 */
export async function leerEncabezadoRemisionClienteSiesa(
  ciaId: number,
  clienteRowId: number,
  remisionRowId: number,
): Promise<EncabezadoRemisionSiesa | null> {
  const pool = await getSiesaPool();
  const { recordset } = await pool
    .request()
    .input("ciaId", ciaId)
    .input("clienteRowId", clienteRowId)
    .input("remisionRowId", remisionRowId).query<Record<string, unknown>>(`
    SELECT
      r.f460_rowid_docto AS rid,
      n.f350_id_tipo_docto AS tipo, n.f350_prefijo AS prefijo, n.f350_consec_docto AS consec,
      n.f350_fecha AS fecha, n.f350_ind_estado AS estado,
      n.f350_usuario_creacion AS creadoPor,
      r.f460_usuario_aprobacion_cm AS aprobadoPor,
      r.f460_num_docto_referencia AS oc, r.f460_referencia AS docAlt, r.f460_notas AS notas,
      c.f010_razon_social AS empRazon, c.f010_nit AS empNit, c.f010_dv_nit AS empDv, c.f010_notas AS empNotas,
      cl.f200_nit AS cliNit, cl.f200_razon_social AS cliRazon, r.f460_id_sucursal_rem AS cliSuc,
      v.f200_nit AS vendNit, v.f200_razon_social AS vendNombre,
      ct.f015_contacto AS ctNombre, ct.f015_direccion1 AS ctDir, ct.f015_telefono AS ctTel, ct.f015_fax AS ctFax,
      ci.f013_descripcion AS ctCiudad,
      pd.f430_id_tipo_docto AS pvTipo, pd.f430_consec_docto AS pvConsec
    FROM t460_cm_docto_remision_venta r
    LEFT JOIN t350_co_docto_contable n ON n.f350_rowid = r.f460_rowid_docto
    LEFT JOIN t010_mm_companias c ON c.f010_id = r.f460_id_cia
    LEFT JOIN t200_mm_terceros cl ON cl.f200_rowid = r.f460_rowid_tercero_rem
    LEFT JOIN t200_mm_terceros v ON v.f200_rowid = r.f460_rowid_tercero_vendedor
    LEFT JOIN t215_mm_puntos_envio_cliente pe ON pe.f215_rowid = r.f460_rowid_punto_envio_rem
    LEFT JOIN t201_mm_clientes cc ON cc.f201_rowid_tercero = r.f460_rowid_tercero_rem
      AND cc.f201_id_sucursal = r.f460_id_sucursal_rem AND cc.f201_id_cia = r.f460_id_cia
    OUTER APPLY (
      SELECT TOP 1 k.* FROM t015_mm_contactos k
      WHERE k.f015_rowid IN (r.f460_rowid_contacto_docto_rem, pe.f215_rowid_contacto, cc.f201_rowid_contacto)
      ORDER BY CASE k.f015_rowid WHEN r.f460_rowid_contacto_docto_rem THEN 0 WHEN pe.f215_rowid_contacto THEN 1 ELSE 2 END
    ) ct
    LEFT JOIN t013_mm_ciudades ci ON ci.f013_id_pais = ct.f015_id_pais
      AND ci.f013_id_depto = ct.f015_id_depto AND ci.f013_id = ct.f015_id_ciudad
    LEFT JOIN t430_cm_pv_docto pd ON pd.f430_rowid = r.f460_rowid_pv_docto
    WHERE r.f460_id_cia = @ciaId AND r.f460_rowid_tercero_fact = @clienteRowId
      AND r.f460_rowid_docto = @remisionRowId
  `);
  const r = recordset[0];
  if (!r) return null;
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    remisionRowId: Number(r.rid),
    tipo: s(r.tipo),
    prefijo: s(r.prefijo),
    consecutivo: r.consec === null || r.consec === undefined ? null : Number(r.consec),
    fecha: (r.fecha as Date | null) ?? null,
    anulada: Number(r.estado) === 2,
    empresa: { razonSocial: s(r.empRazon), nit: s(r.empNit), dv: s(r.empDv), notas: s(r.empNotas) },
    cliente: { nit: s(r.cliNit), razonSocial: s(r.cliRazon), sucursal: s(r.cliSuc) },
    contacto: {
      nombre: s(r.ctNombre) === "." ? null : s(r.ctNombre),
      direccion: s(r.ctDir),
      ciudad: s(r.ctCiudad),
      telefono: s(r.ctTel),
      fax: s(r.ctFax),
    },
    vendedor: { nit: s(r.vendNit), nombre: s(r.vendNombre) },
    ordenCompra: s(r.oc),
    documentoAlterno: s(r.docAlt),
    pedido:
      r.pvConsec === null || r.pvConsec === undefined
        ? null
        : { tipo: s(r.pvTipo), consecutivo: Number(r.pvConsec) },
    observacion: s(r.notas),
    elaboradoPor: s(r.creadoPor),
    aprobadoPor: s(r.aprobadoPor),
  };
}
