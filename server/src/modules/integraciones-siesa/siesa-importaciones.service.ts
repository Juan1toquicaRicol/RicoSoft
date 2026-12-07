import { getSiesaPool } from "../../config/siesa";

/**
 * Módulo de importaciones de Siesa (UnoEE) — SOLO LECTURA.
 *
 * Tablas verificadas en vivo: t41850_import_docto (documento IMP: referencia,
 * fechas de embarque/arribo y marcas de ciclo de vida) y t41851_import_movto
 * (líneas: cantidades importada/facturada/nacionalizada/entrada por ítem,
 * enlazadas a la línea de la orden de compra t421 → t420). Las cantidades
 * `_base` están en la unidad de inventario del ítem (la misma que RicoSoft
 * exige al vincular un ítem de la orden con el maestro de Siesa).
 */

export type EstadoImportacionSiesa =
  "ELABORACION" | "APROBADO" | "COSTOS_PROCESADOS" | "CUMPLIDO" | "ANULADO";

export interface LineaImportacionSiesa {
  movtoRowId: number;
  itemRowId: number;
  referencia: string | null;
  descripcion: string | null;
  cantidadImportada: number;
  cantidadFacturada: number;
  cantidadNacionalizada: number;
  cantidadEntrada: number;
  /** Orden de compra de Siesa a la que pertenece la línea (ej. "CIR-1629"). */
  ordenCompra: string | null;
}

export interface DocumentoImportacionSiesa {
  rowId: number;
  /** Número visible del documento, ej. "IMP-413". */
  numero: string;
  referenciaImportacion: string | null;
  fecha: string | null;
  fechaEmbarque: string | null;
  fechaArribo: string | null;
  estado: EstadoImportacionSiesa;
  lineas: LineaImportacionSiesa[];
}

interface FilaDocumento {
  rowId: number;
  tipo: string | null;
  consecutivo: number | null;
  referencia: string | null;
  fecha: Date | null;
  fechaEmbarque: Date | null;
  fechaArribo: Date | null;
  indEstado: number | null;
  aprobado: Date | null;
  costos: Date | null;
  cumplido: Date | null;
  anulado: Date | null;
}

/**
 * Estado derivado de las marcas de tiempo del propio documento (no de un
 * código numérico asumido). Verificado contra los datos reales: todo documento
 * con anulación está en ind_estado 9, con cumplimiento en 4, con costos
 * procesados (sin cumplir) en 2, solo aprobado en 1 y sin aprobar en 0.
 */
export function derivarEstadoImportacion(f: {
  aprobado: Date | null;
  costos: Date | null;
  cumplido: Date | null;
  anulado: Date | null;
}): EstadoImportacionSiesa {
  if (f.anulado) return "ANULADO";
  if (f.cumplido) return "CUMPLIDO";
  if (f.costos) return "COSTOS_PROCESADOS";
  if (f.aprobado) return "APROBADO";
  return "ELABORACION";
}

const aFecha = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const texto = (v: string | null | undefined) => v?.trim() || null;

function armarDocumento(
  f: FilaDocumento,
  lineas: LineaImportacionSiesa[],
): DocumentoImportacionSiesa {
  const tipo = texto(f.tipo) ?? "IMP";
  return {
    rowId: f.rowId,
    numero: f.consecutivo === null ? tipo : `${tipo}-${f.consecutivo}`,
    referenciaImportacion: texto(f.referencia),
    fecha: aFecha(f.fecha),
    fechaEmbarque: aFecha(f.fechaEmbarque),
    fechaArribo: aFecha(f.fechaArribo),
    estado: derivarEstadoImportacion(f),
    lineas,
  };
}

const COLUMNAS_DOCUMENTO = `
  d.f41850_rowid AS rowId,
  d.f41850_id_tipo_docto AS tipo,
  d.f41850_consec_docto AS consecutivo,
  d.f41850_referencia_import AS referencia,
  d.f41850_fecha AS fecha,
  d.f41850_fecha_embarque AS fechaEmbarque,
  d.f41850_fecha_arribo AS fechaArribo,
  d.f41850_ind_estado AS indEstado,
  d.f41850_fecha_ts_aprobacion AS aprobado,
  d.f41850_fecha_ts_proc_costos AS costos,
  d.f41850_fecha_ts_cumplido AS cumplido,
  d.f41850_fecha_ts_anulacion AS anulado`;

async function leerLineas(
  ciaId: number,
  docRowIds: number[],
): Promise<Map<number, LineaImportacionSiesa[]>> {
  const porDoc = new Map<number, LineaImportacionSiesa[]>();
  // Los ids vienen de la propia Siesa (enteros); se vuelve a validar antes de
  // interpolarlos en el IN para no depender de ello.
  const ids = docRowIds.filter((id) => Number.isInteger(id));
  if (ids.length === 0) return porDoc;
  const pool = await getSiesaPool();
  const { recordset } = await pool.request().input("ciaId", ciaId).query<{
    docRowId: number;
    movtoRowId: number;
    itemRowId: number;
    referencia: string | null;
    descripcion: string | null;
    importada: number;
    facturada: number;
    nacionalizada: number;
    entrada: number;
    ocTipo: string | null;
    ocNumero: number | null;
  }>(`
    SELECT
      m.f41851_rowid_docto_import AS docRowId,
      m.f41851_rowid AS movtoRowId,
      m.f41851_rowid_item_ext AS itemRowId,
      it.f120_referencia AS referencia,
      it.f120_descripcion AS descripcion,
      m.f41851_cant_importacion_base AS importada,
      m.f41851_cant_facturada_base AS facturada,
      m.f41851_cant_nacionaliza_base AS nacionalizada,
      m.f41851_cant_entrada_base AS entrada,
      o.f420_id_tipo_docto AS ocTipo,
      o.f420_consec_docto AS ocNumero
    FROM t41851_import_movto m
    LEFT JOIN t120_mc_items it ON it.f120_rowid = m.f41851_rowid_item_ext
    LEFT JOIN t421_cm_oc_movto om ON om.f421_rowid = m.f41851_rowid_oc_movto
    LEFT JOIN t420_cm_oc_docto o ON o.f420_rowid = om.f421_rowid_oc_docto
    WHERE m.f41851_id_cia = @ciaId
      AND m.f41851_rowid_docto_import IN (${ids.join(",")})
      AND m.f41851_ind_estado <> 9
    ORDER BY m.f41851_rowid
  `);
  for (const r of recordset) {
    const lista = porDoc.get(r.docRowId) ?? [];
    const tipoOc = texto(r.ocTipo);
    lista.push({
      movtoRowId: r.movtoRowId,
      itemRowId: r.itemRowId,
      referencia: texto(r.referencia),
      descripcion: texto(r.descripcion),
      cantidadImportada: Number(r.importada ?? 0),
      cantidadFacturada: Number(r.facturada ?? 0),
      cantidadNacionalizada: Number(r.nacionalizada ?? 0),
      cantidadEntrada: Number(r.entrada ?? 0),
      ordenCompra:
        r.ocNumero === null ? null : tipoOc ? `${tipoOc}-${r.ocNumero}` : String(r.ocNumero),
    });
    porDoc.set(r.docRowId, lista);
  }
  return porDoc;
}

/** Un documento IMP de la compañía, con sus líneas; null si no existe en esa compañía. */
export async function leerDocumentoImportacionSiesa(
  ciaId: number,
  docRowId: number,
): Promise<DocumentoImportacionSiesa | null> {
  const pool = await getSiesaPool();
  const { recordset } = await pool.request().input("ciaId", ciaId).input("docRowId", docRowId)
    .query<FilaDocumento>(`
    SELECT ${COLUMNAS_DOCUMENTO}
    FROM t41850_import_docto d
    WHERE d.f41850_id_cia = @ciaId AND d.f41850_rowid = @docRowId
  `);
  if (recordset.length === 0) return null;
  const lineas = await leerLineas(ciaId, [docRowId]);
  return armarDocumento(recordset[0], lineas.get(docRowId) ?? []);
}

/**
 * Documentos IMP recientes y NO anulados de la compañía (candidatos a vincular
 * con un embarque). `desde` acota por fecha del documento.
 */
export async function listarDocumentosImportacionSiesa(
  ciaId: number,
  opciones: { desde: Date; limite?: number; incluirAnulados?: boolean },
): Promise<DocumentoImportacionSiesa[]> {
  const limite = Math.min(500, Math.max(1, Math.trunc(opciones.limite ?? 200)));
  const pool = await getSiesaPool();
  const { recordset } = await pool.request().input("ciaId", ciaId).input("desde", opciones.desde)
    .query<FilaDocumento>(`
    SELECT TOP ${limite} ${COLUMNAS_DOCUMENTO}
    FROM t41850_import_docto d
    WHERE d.f41850_id_cia = @ciaId
      AND d.f41850_fecha >= @desde
      ${opciones.incluirAnulados ? "" : "AND d.f41850_fecha_ts_anulacion IS NULL"}
    ORDER BY d.f41850_fecha DESC, d.f41850_rowid DESC
  `);
  const lineas = await leerLineas(
    ciaId,
    recordset.map((r) => r.rowId),
  );
  return recordset.map((r) => armarDocumento(r, lineas.get(r.rowId) ?? []));
}

export interface DatosOrdenImportacionSiesa {
  incoterm: string | null;
  origen: string | null;
  destino: string | null;
  via: string | null;
  notas: string | null;
  /** Datos de la orden de compra de Siesa a la que pertenece el IMP. */
  fechaOrden: string | null;
  moneda: string | null;
  /** Tasa a moneda local registrada en la orden de compra de Siesa. */
  tasaLocal: number | null;
  condicionPago: string | null;
  proveedor: { terceroRowId: number; nit: string | null; nombre: string | null } | null;
  lineas: {
    movtoRowId: number;
    unidad: string | null;
    precioUnitario: number | null;
    posicionArancelaria: string | null;
  }[];
}

/**
 * Datos comerciales del IMP (incoterm, origen/destino, proveedor, moneda,
 * tasa, precios) para prellenar una orden de RicoSoft. Solo lectura. La
 * compañía siempre viene del tenant; null si el documento no existe en ella.
 */
export async function leerDatosOrdenImportacionSiesa(
  ciaId: number,
  docRowId: number,
): Promise<DatosOrdenImportacionSiesa | null> {
  const pool = await getSiesaPool();
  const cab = await pool.request().input("ciaId", ciaId).input("docRowId", docRowId).query<{
    incoterm: string | null;
    origen: string | null;
    destino: string | null;
    via: string | null;
    notas: string | null;
  }>(`
    SELECT inc.f41803_id AS incoterm, org.f41806_descripcion AS origen,
           dst.f41806_descripcion AS destino, vi.f41807_descripcion AS via,
           d.f41850_notas AS notas
    FROM t41850_import_docto d
    LEFT JOIN t41803_import_incoterms inc ON inc.f41803_rowid = d.f41850_rowid_incoterms
    LEFT JOIN t41806_import_origen_destino org ON org.f41806_rowid = d.f41850_rowid_origen
    LEFT JOIN t41806_import_origen_destino dst ON dst.f41806_rowid = d.f41850_rowid_destino
    LEFT JOIN t41807_import_vias vi ON vi.f41807_rowid = d.f41850_rowid_via
    WHERE d.f41850_id_cia = @ciaId AND d.f41850_rowid = @docRowId
  `);
  if (cab.recordset.length === 0) return null;

  const det = await pool.request().input("ciaId", ciaId).input("docRowId", docRowId).query<{
    movtoRowId: number;
    unidad: string | null;
    pos: string | null;
    precio: number | null;
    ocFecha: Date | null;
    moneda: string | null;
    tasaLocal: number | null;
    condPago: string | null;
    terceroRowId: number | null;
    nit: string | null;
    razonSocial: string | null;
  }>(`
    SELECT m.f41851_rowid AS movtoRowId,
           m.f41851_id_unidad_medida AS unidad,
           m.f41851_id_pos_arancelaria AS pos,
           om.f421_precio_unitario AS precio,
           o.f420_fecha AS ocFecha,
           o.f420_id_moneda_docto AS moneda,
           o.f420_tasa_local AS tasaLocal,
           o.f420_id_cond_pago AS condPago,
           o.f420_rowid_tercero_prov AS terceroRowId,
           t.f200_nit AS nit,
           t.f200_razon_social AS razonSocial
    FROM t41851_import_movto m
    LEFT JOIN t421_cm_oc_movto om ON om.f421_rowid = m.f41851_rowid_oc_movto
    LEFT JOIN t420_cm_oc_docto o ON o.f420_rowid = om.f421_rowid_oc_docto
    LEFT JOIN t200_mm_terceros t ON t.f200_rowid = o.f420_rowid_tercero_prov
    WHERE m.f41851_id_cia = @ciaId
      AND m.f41851_rowid_docto_import = @docRowId
      AND m.f41851_ind_estado <> 9
    ORDER BY m.f41851_rowid
  `);
  const filas = det.recordset;
  const conOc = filas.find((f) => f.terceroRowId !== null) ?? filas[0] ?? null;
  const c = cab.recordset[0];
  return {
    incoterm: texto(c.incoterm),
    origen: texto(c.origen),
    destino: texto(c.destino),
    via: texto(c.via),
    notas: texto(c.notas),
    fechaOrden: conOc ? aFecha(conOc.ocFecha) : null,
    moneda: conOc ? texto(conOc.moneda) : null,
    tasaLocal: conOc?.tasaLocal != null ? Number(conOc.tasaLocal) : null,
    condicionPago: conOc ? texto(conOc.condPago) : null,
    proveedor:
      conOc?.terceroRowId != null
        ? {
            terceroRowId: conOc.terceroRowId,
            nit: texto(conOc.nit),
            nombre: texto(conOc.razonSocial),
          }
        : null,
    lineas: filas.map((f) => ({
      movtoRowId: f.movtoRowId,
      unidad: texto(f.unidad),
      precioUnitario: f.precio != null ? Number(f.precio) : null,
      posicionArancelaria: texto(f.pos),
    })),
  };
}

export interface CostoConceptoSiesa {
  cptoId: string;
  descripcion: string | null;
  moneda: string | null;
  costoDocumento: number;
  costoLocal: number;
}

/**
 * Costo acumulado del IMP por concepto (t41853), solo los conceptos que
 * afectan el costo. Solo lectura; la compañía viene siempre del tenant.
 */
export async function leerCostosImportacionSiesa(
  ciaId: number,
  docRowId: number,
): Promise<CostoConceptoSiesa[]> {
  const pool = await getSiesaPool();
  const { recordset } = await pool.request().input("ciaId", ciaId).input("docRowId", docRowId)
    .query<{
    cptoId: string | null;
    descripcion: string | null;
    moneda: string | null;
    costoDocumento: number | null;
    costoLocal: number | null;
  }>(`
    SELECT cc.f41801_id AS cptoId, cc.f41801_descripcion AS descripcion,
           c.f41853_id_moneda_docto AS moneda,
           SUM(c.f41853_costo_docto) AS costoDocumento,
           SUM(c.f41853_costo_local_acum) AS costoLocal
    FROM t41853_import_mov_costo_acum c
    JOIN t41851_import_movto m ON m.f41851_rowid = c.f41853_rowid_movto_import
    LEFT JOIN t41801_import_cptos cc ON cc.f41801_rowid = c.f41853_rowid_cpto_import
    WHERE m.f41851_id_cia = @ciaId
      AND m.f41851_rowid_docto_import = @docRowId
      AND m.f41851_ind_estado <> 9
      AND c.f41853_ind_afecta_costo = 1
    GROUP BY cc.f41801_id, cc.f41801_descripcion, c.f41853_id_moneda_docto
    ORDER BY cc.f41801_id
  `);
  return recordset.map((r) => ({
    cptoId: texto(r.cptoId) ?? "SIN-CONCEPTO",
    descripcion: texto(r.descripcion),
    moneda: texto(r.moneda),
    costoDocumento: Number(r.costoDocumento ?? 0),
    costoLocal: Number(r.costoLocal ?? 0),
  }));
}
