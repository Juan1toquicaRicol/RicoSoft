import { prisma } from "../../config/prisma";
import { getSiesaPool } from "../../config/siesa";
import { resolverCiaSiesa } from "../../lib/siesa-tenant";
import { SiesaConsultaError, SiesaNoConfiguradoError } from "./pedidos-compromiso.service";
import { leerLineasPdv } from "./pedidos-estado-unoee.service";

/**
 * "Despacho del pedido": remisiones (y su factura) de un PedidoComercial, de
 * SOLO LECTURA de Siesa. Unión ÚNICAMENTE por PedidoComercial.erpRowId =
 * t430.f430_rowid (+ compañía del tenant y tipo 'PDV'); cada remisión sale de
 * t470 (movimientos de inventario ligados a las líneas del PDV) -> t460, y sus
 * números visibles (REM, FVE) de t350_co_docto_contable por rowid. Una remisión
 * anulada (t350.f350_ind_estado = 2, con f350_fecha_ts_anulacion) se muestra
 * como anulada y no cuenta como salida. Sin vínculo ERP no se consulta Siesa.
 */

export interface LineaRemisionDespacho {
  lineaRowId: number;
  referencia: string | null;
  descripcion: string | null;
  cantidad: number;
}

export interface FacturaDespacho {
  rowId: number;
  /** Ej. "FVE-33668" (solo para mostrar). */
  numero: string | null;
  /** Día de emisión (f350_fecha). Medianoche UTC: es solo fecha. */
  fechaEmision: Date | null;
  /** Momento de aprobación de la factura (f350_fecha_ts_aprobacion). Siesa lo guarda en hora local de Bogotá. */
  horaEmision: Date | null;
}

export interface RemisionDespacho {
  remisionRowId: number;
  /** Ej. "REM-67762" (solo para mostrar). */
  numero: string | null;
  fecha: Date;
  anulada: boolean;
  /** Factura de venta a la que quedó ligada la remisión (null si aún no se factura). */
  factura: FacturaDespacho | null;
  cantidadTotal: number;
  lineas: LineaRemisionDespacho[];
}

export type EstadoRemisionadoPedido =
  "Sin remisionar" | "Parcialmente remisionado" | "Remisionado completo";

export interface ResumenDespacho {
  cantidadPedida: number;
  cantidadRemisionada: number;
  cantidadPendiente: number;
  estado: EstadoRemisionadoPedido;
}

export interface DespachoPedidoDto {
  pedidoId: string;
  /** false = el pedido no tiene erpRowId ("El pedido no ha sido enviado"). */
  vinculado: boolean;
  /** Vinculado pero Siesa no devuelve ese PDV en la compañía del tenant. */
  encontradoEnSiesa: boolean;
  resumen: ResumenDespacho | null;
  remisiones: RemisionDespacho[];
}

export interface FilaRemisionSiesa {
  remisionRowId: number;
  fecha: Date;
  facturaRowId: number | null;
  lineaRowId: number;
  referencia: string | null;
  descripcion: string | null;
  cantidad: number | null;
  remTipo: string | null;
  remPrefijo: string | null;
  remConsec: number | null;
  remEstado: number | null;
  facTipo: string | null;
  facPrefijo: string | null;
  facConsec: number | null;
  facFecha: Date | null;
  facAprobacion: Date | null;
}

/** "REM-67762"; con prefijo: "FVE-FE-1234". Sin consecutivo no hay número que mostrar. */
export function formatearNumeroDocumentoSiesa(
  tipo: string | null,
  prefijo: string | null,
  consecutivo: number | null,
): string | null {
  if (consecutivo === null || consecutivo === undefined) return null;
  const pref = prefijo?.trim();
  const cuerpo = pref ? `${pref}-${consecutivo}` : String(consecutivo);
  const t = tipo?.trim();
  return t ? `${t}-${cuerpo}` : cuerpo;
}

/** Estado del despacho a partir de lo pedido y lo remisionado (cantidades de las líneas del PDV). */
export function resumirDespacho(
  lineas: { cantidad: number; cantidadRemisionada: number }[],
): ResumenDespacho {
  const cantidadPedida = lineas.reduce((acc, l) => acc + l.cantidad, 0);
  const cantidadRemisionada = lineas.reduce((acc, l) => acc + l.cantidadRemisionada, 0);
  const estado: EstadoRemisionadoPedido =
    cantidadRemisionada <= 0
      ? "Sin remisionar"
      : cantidadPedida > 0 && cantidadRemisionada >= cantidadPedida
        ? "Remisionado completo"
        : "Parcialmente remisionado";
  return {
    cantidadPedida,
    cantidadRemisionada,
    cantidadPendiente: Math.max(0, cantidadPedida - cantidadRemisionada),
    estado,
  };
}

/** Agrupa las filas (una por línea de remisión) en remisiones, en orden cronológico. */
export function agruparRemisiones(filas: FilaRemisionSiesa[]): RemisionDespacho[] {
  const porRemision = new Map<number, RemisionDespacho>();
  for (const f of filas) {
    let remision = porRemision.get(f.remisionRowId);
    if (!remision) {
      remision = {
        remisionRowId: f.remisionRowId,
        numero: formatearNumeroDocumentoSiesa(f.remTipo, f.remPrefijo, f.remConsec),
        fecha: f.fecha,
        anulada: f.remEstado === 2,
        factura:
          f.facturaRowId === null
            ? null
            : {
                rowId: f.facturaRowId,
                numero: formatearNumeroDocumentoSiesa(f.facTipo, f.facPrefijo, f.facConsec),
                fechaEmision: f.facFecha,
                horaEmision: f.facAprobacion,
              },
        cantidadTotal: 0,
        lineas: [],
      };
      porRemision.set(f.remisionRowId, remision);
    }
    const cantidad = Number(f.cantidad ?? 0);
    remision.cantidadTotal += cantidad;
    remision.lineas.push({
      lineaRowId: f.lineaRowId,
      referencia: f.referencia?.trim() || null,
      descripcion: f.descripcion?.trim() || null,
      cantidad,
    });
  }
  return [...porRemision.values()].sort(
    (a, b) => a.fecha.getTime() - b.fecha.getTime() || a.remisionRowId - b.remisionRowId,
  );
}

/** Remisiones del PDV (una consulta), filtradas por compañía y tipo PDV. */
export async function leerRemisionesDePdv(
  ciaId: number,
  pdvRowId: number,
): Promise<FilaRemisionSiesa[]> {
  const pool = await getSiesaPool();
  const { recordset } = await pool.request().input("ciaId", ciaId).input("pdvRowId", pdvRowId)
    .query<FilaRemisionSiesa>(`
      SELECT
        t.f470_rowid_docto AS remisionRowId,
        r.f460_id_fecha AS fecha,
        r.f460_rowid_docto_factura AS facturaRowId,
        m.f431_rowid AS lineaRowId,
        it.f120_referencia AS referencia,
        it.f120_descripcion AS descripcion,
        t.f470_cant_base AS cantidad,
        dr.f350_id_tipo_docto AS remTipo,
        dr.f350_prefijo AS remPrefijo,
        dr.f350_consec_docto AS remConsec,
        dr.f350_ind_estado AS remEstado,
        df.f350_id_tipo_docto AS facTipo,
        df.f350_prefijo AS facPrefijo,
        df.f350_consec_docto AS facConsec,
        df.f350_fecha AS facFecha,
        df.f350_fecha_ts_aprobacion AS facAprobacion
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
      LEFT JOIN t350_co_docto_contable df ON df.f350_rowid = r.f460_rowid_docto_factura
      LEFT JOIN t120_mc_items it ON it.f120_rowid = m.f431_rowid_item_ext
      WHERE m.f431_id_cia = @ciaId AND m.f431_rowid_pv_docto = @pdvRowId
      ORDER BY r.f460_id_fecha, t.f470_rowid_docto, m.f431_rowid
    `);
  return recordset;
}

/**
 * Despacho del pedido (por id de RicoSoft), acotado a `tenantId`. Devuelve null
 * si el pedido no existe en el tenant (404). Sin erpRowId no consulta Siesa.
 * Con vínculo: dos consultas (líneas del PDV + remisiones), nunca por línea.
 */
export async function obtenerDespachoPedido(
  tenantId: string,
  pedidoId: string,
): Promise<DespachoPedidoDto | null> {
  const pedido = await prisma.pedidoComercial.findFirst({
    where: { id: pedidoId, tenantId },
    select: { id: true, erpRowId: true },
  });
  if (!pedido) return null;

  if (pedido.erpRowId === null) {
    return {
      pedidoId: pedido.id,
      vinculado: false,
      encontradoEnSiesa: false,
      resumen: null,
      remisiones: [],
    };
  }

  const ciaId = await resolverCiaSiesa(tenantId);
  if (!ciaId) throw new SiesaNoConfiguradoError();

  try {
    const lineas = await leerLineasPdv(ciaId, pedido.erpRowId);
    if (lineas.length === 0) {
      return {
        pedidoId: pedido.id,
        vinculado: true,
        encontradoEnSiesa: false,
        resumen: null,
        remisiones: [],
      };
    }
    const filas = await leerRemisionesDePdv(ciaId, pedido.erpRowId);
    return {
      pedidoId: pedido.id,
      vinculado: true,
      encontradoEnSiesa: true,
      resumen: resumirDespacho(lineas.map((l) => l.item)),
      remisiones: agruparRemisiones(filas),
    };
  } catch (error) {
    throw new SiesaConsultaError(error);
  }
}
