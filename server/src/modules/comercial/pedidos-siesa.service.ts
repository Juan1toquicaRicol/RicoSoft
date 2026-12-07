import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { getSiesaPool } from "../../config/siesa";
import { resolverCiaSiesa } from "../../lib/siesa-tenant";
import {
  mapearLineaSiesa,
  MONEDA_POR_DEFECTO,
  SiesaCiaNoConfiguradaError,
  TAMANO_LOTE_LINEAS,
  type ActorSincronizacion,
  type ItemCotizacionSiesa,
} from "./cotizaciones-siesa.service";
import {
  avanzarContadorPedidoComercial,
  siguienteNumeroPedidoComercial,
} from "./pedidos-consecutivo";
import type {
  ConfiguracionRetencionSiesa,
  LlaveRetencionSiesa,
  ReglaGrupoSiesa,
  RetencionClienteSiesa,
} from "./pedidos-proforma";

/**
 * Ingesta de Pedidos (PDV) desde Siesa (UnoEE) hacia PedidoComercial.
 *
 * Mismo patrón y fuentes verificadas que la ingesta de cotizaciones
 * (cotizaciones-siesa.service.ts): los pedidos de Siesa son documentos
 * t430_cm_pv_docto con f430_id_tipo_docto = 'PDV' (las cotizaciones son 'CDV'),
 * con líneas en t431_cm_pv_movto. La identidad técnica es SIEMPRE f430_rowid
 * (PedidoComercial.erpRowId), nunca el consecutivo visible. Reglas:
 *  - la compañía Siesa sale SOLO del Tenant autenticado (siesaCiaId);
 *  - lectura en lote (1 consulta de encabezados + 1 de líneas por cada 500);
 *    RicoSoft nunca escribe hacia Siesa;
 *  - persistencia (guardar=true): cada pedido se crea en su PROPIA transacción
 *    (pedido + ítems + contador + auditoría);
 *  - un PDV que ya existe en Siesa entra como LISTO_PARA_ERP ya vinculado
 *    (erpRowId, erpTipoDocumento = "PDV", VINCULADO): es el estado comercial
 *    que asignarErpPedido exige para vincular, y el estado operativo real se
 *    sigue leyendo en vivo de Siesa;
 *  - un pedido ya vinculado (mismo erpRowId en el tenant) NO se modifica: la
 *    sincronización nunca pisa trabajo local.
 */

export const LIMITE_MAXIMO_PEDIDOS = 200;

export interface PedidoSiesaCanonico {
  /** f430_rowid — identidad técnica (única clave de unión). */
  erpRowId: number;
  /** Consecutivo visible, "PDV-<f430_consec_docto>" (mismo formato que leerPdvSiesa). */
  consecutivo: string;
  cliente: { rowId: number; nombre: string | null; nit: string | null };
  vendedorNombre: string | null;
  fecha: Date;
  /** f430_id_moneda_docto; 'COP' si viene vacío. */
  moneda: string;
  items: ItemCotizacionSiesa[];
}

interface FilaEncabezado {
  erpRowId: number;
  consec: number;
  clienteRowId: number;
  clienteNombre: string | null;
  clienteNit: string | null;
  fecha: Date;
  moneda: string | null;
  vendedorNombre: string | null;
}

type FilaLinea = Parameters<typeof mapearLineaSiesa>[0];

export const formatearConsecutivoPdvSiesa = (consec: number) => `PDV-${consec}`;

/** Pedidos (PDV) de la compañía Siesa `ciaId`, más recientes primero, con sus líneas, EN LOTE. */
export async function leerPedidosSiesa(
  ciaId: number,
  opciones: { desde?: Date; limite?: number } = {},
): Promise<PedidoSiesaCanonico[]> {
  // +1 sobre el máximo permitido: la sincronización lee uno de más para saber si hay más pedidos.
  const limite = Math.min(Math.max(opciones.limite ?? 50, 1), LIMITE_MAXIMO_PEDIDOS + 1);
  const pool = await getSiesaPool();

  const encabezados = pool.request().input("ciaId", ciaId).input("limite", limite);
  if (opciones.desde) encabezados.input("desde", opciones.desde);
  const { recordset } = await encabezados.query<FilaEncabezado>(`
    SELECT TOP (@limite)
      d.f430_rowid AS erpRowId,
      d.f430_consec_docto AS consec,
      d.f430_rowid_tercero_fact AS clienteRowId,
      tc.f200_razon_social AS clienteNombre,
      tc.f200_nit AS clienteNit,
      d.f430_id_fecha AS fecha,
      RTRIM(d.f430_id_moneda_docto) AS moneda,
      tv.f200_razon_social AS vendedorNombre
    FROM t430_cm_pv_docto d
    LEFT JOIN t200_mm_terceros tc ON tc.f200_rowid = d.f430_rowid_tercero_fact
    LEFT JOIN t200_mm_terceros tv ON tv.f200_rowid = d.f430_rowid_tercero_vendedor
    WHERE d.f430_id_cia = @ciaId
      AND d.f430_id_tipo_docto = 'PDV'
      ${opciones.desde ? "AND d.f430_id_fecha >= @desde" : ""}
    ORDER BY d.f430_id_fecha DESC, d.f430_rowid DESC
  `);
  if (recordset.length === 0) return [];

  const lineasPorDoc = new Map<number, ItemCotizacionSiesa[]>();
  const rowIds = recordset.map((r) => r.erpRowId);
  for (let i = 0; i < rowIds.length; i += TAMANO_LOTE_LINEAS) {
    const lote = rowIds.slice(i, i + TAMANO_LOTE_LINEAS);
    const request = pool.request().input("ciaId", ciaId);
    lote.forEach((rowId, idx) => request.input(`r${idx}`, rowId));
    const parametros = lote.map((_, idx) => `@r${idx}`).join(", ");
    const { recordset: lineas } = await request.query<FilaLinea & { docRowId: number }>(`
      SELECT
        m.f431_rowid_pv_docto AS docRowId,
        m.f431_rowid AS lineaRowId,
        m.f431_rowid_item_ext AS itemRowId,
        it.f120_referencia AS referencia,
        it.f120_descripcion AS descripcion,
        RTRIM(m.f431_id_unidad_medida) AS unidadMedida,
        RTRIM(m.f431_id_lista_precio) AS listaPrecio,
        m.f431_rowid_bodega AS bodegaRowId,
        imp.tasa AS tasaImpuesto,
        m.f431_cant1_pedida AS cantidad,
        m.f431_precio_unitario_base AS precioUnitario,
        m.f431_vlr_dscto_linea AS descuentoLinea,
        m.f431_vlr_dscto_global AS descuentoGlobal,
        m.f431_vlr_imp AS impuesto,
        m.f431_vlr_neto AS valorNeto
      FROM t431_cm_pv_movto m
      LEFT JOIN t120_mc_items it ON it.f120_rowid = m.f431_rowid_item_ext
      OUTER APPLY (
        SELECT SUM(i.f433_tasa) AS tasa
        FROM t433_cm_pv_movto_imp i
        WHERE i.f433_rowid_pv_movto = m.f431_rowid AND i.f433_id_cia = @ciaId
      ) imp
      WHERE m.f431_id_cia = @ciaId AND m.f431_rowid_pv_docto IN (${parametros})
      ORDER BY m.f431_rowid_pv_docto, m.f431_rowid
    `);
    for (const l of lineas) {
      const actuales = lineasPorDoc.get(l.docRowId) ?? [];
      actuales.push(mapearLineaSiesa(l));
      lineasPorDoc.set(l.docRowId, actuales);
    }
  }

  return recordset.map((r) => ({
    erpRowId: r.erpRowId,
    consecutivo: formatearConsecutivoPdvSiesa(r.consec),
    cliente: {
      rowId: r.clienteRowId,
      nombre: r.clienteNombre?.trim() || null,
      nit: r.clienteNit?.trim() || null,
    },
    vendedorNombre: r.vendedorNombre?.trim() || null,
    fecha: r.fecha,
    moneda: r.moneda?.trim() || MONEDA_POR_DEFECTO,
    items: lineasPorDoc.get(r.erpRowId) ?? [],
  }));
}

/**
 * Parametrización completa de retenciones para calcular la proforma como la factura
 * real de Siesa: llaves del cliente (t047, de la sucursal de facturación del PDV si
 * se conoce; si no, cualquier sucursal), grupo impositivo de los ítems (t120 + t115)
 * y parámetros de cada llave (t040). Solo lectura; la compañía viene del tenant.
 */
export async function leerConfiguracionRetencionSiesa(
  ciaId: number,
  clienteRowId: number,
  pdvRowId: number | null,
  itemRowIds: number[],
): Promise<ConfiguracionRetencionSiesa> {
  const pool = await getSiesaPool();

  let sucursal: string | null = null;
  if (pdvRowId !== null) {
    const { recordset } = await pool.request().input("ciaId", ciaId).input("rowId", pdvRowId)
      .query<{ suc: string | null }>(`
        SELECT RTRIM(f430_id_sucursal_fact) AS suc
        FROM t430_cm_pv_docto
        WHERE f430_id_cia = @ciaId AND f430_rowid = @rowId
      `);
    sucursal = recordset[0]?.suc ?? null;
  }

  const reqClientes = pool.request().input("ciaId", ciaId).input("clienteRowId", clienteRowId);
  let filtroSucursal = "";
  if (sucursal) {
    reqClientes.input("sucursal", sucursal);
    filtroSucursal = "AND RTRIM(f047_id_sucursal) = @sucursal";
  }
  const clientesRs = await reqClientes.query<{
    clase: number;
    valor: number | null;
    llave: string | null;
  }>(`
    SELECT f047_id_clase_retencion AS clase, f047_id_valor_tercero AS valor,
           RTRIM(f047_id_llave_ret) AS llave
    FROM t047_mm_cliente_base_retencion
    WHERE f047_id_cia = @ciaId
      AND f047_rowid_tercero = @clienteRowId
      AND f047_id_clase_retencion IN (1, 2, 3, 34)
      ${filtroSucursal}
  `);
  const clientes: RetencionClienteSiesa[] = clientesRs.recordset.map((r) => ({
    clase: r.clase,
    aplica: r.valor === 1,
    llave: r.llave?.trim() ? r.llave.trim() : null,
  }));

  const grupoPorItem = new Map<number, string | null>();
  let reglasGrupo: ReglaGrupoSiesa[] = [];
  const ids = [...new Set(itemRowIds)];
  if (ids.length > 0) {
    const reqItems = pool.request().input("ciaId", ciaId);
    ids.forEach((id, i) => reqItems.input(`it${i}`, id));
    const itemsRs = await reqItems.query<{ rowid: number; grupo: string | null }>(`
      SELECT f120_rowid AS rowid, RTRIM(f120_id_grupo_impositivo) AS grupo
      FROM t120_mc_items
      WHERE f120_id_cia = @ciaId AND f120_rowid IN (${ids.map((_, i) => `@it${i}`).join(",")})
    `);
    for (const r of itemsRs.recordset) grupoPorItem.set(r.rowid, r.grupo?.trim() || null);

    const grupos = [...new Set([...grupoPorItem.values()].filter((g): g is string => !!g))];
    if (grupos.length > 0) {
      const reqReglas = pool.request().input("ciaId", ciaId);
      grupos.forEach((g, i) => reqReglas.input(`g${i}`, g));
      const reglasRs = await reqReglas.query<{
        grupo: string;
        clase: number;
        llave: string | null;
        pais: string | null;
        depto: string | null;
        ciudad: string | null;
      }>(`
        SELECT RTRIM(f115_grupo_impositivo) AS grupo, f115_id_clase_retencion AS clase,
               RTRIM(f115_id_llave_retencion) AS llave,
               f115_id_pais AS pais, f115_id_depto AS depto, f115_id_ciudad AS ciudad
        FROM t115_mc_grupos_impo_ret
        WHERE f115_id_cia = @ciaId
          AND f115_id_clase_retencion IN (1, 2, 3, 34)
          AND RTRIM(f115_grupo_impositivo) IN (${grupos.map((_, i) => `@g${i}`).join(",")})
      `);
      reglasGrupo = reglasRs.recordset
        .filter((r) => r.llave?.trim())
        .map((r) => ({
          grupo: r.grupo,
          clase: r.clase,
          llave: r.llave!.trim(),
          conGeografia: !!(
            r.pais?.toString().trim() ||
            r.depto?.toString().trim() ||
            r.ciudad?.toString().trim()
          ),
        }));
    }
  }

  const llaves = new Map<string, LlaveRetencionSiesa>();
  const nombres = [
    ...new Set([
      ...clientes.map((c) => c.llave).filter((l): l is string => !!l),
      ...reglasGrupo.map((r) => r.llave),
    ]),
  ];
  if (nombres.length > 0) {
    const reqLlaves = pool.request().input("ciaId", ciaId);
    nombres.forEach((n, i) => reqLlaves.input(`l${i}`, n));
    const llavesRs = await reqLlaves.query<{
      llave: string;
      tasa: number | null;
      pb: number | null;
      mn: number | null;
    }>(`
      SELECT RTRIM(f040_id) AS llave, f040_tasa AS tasa, f040_porcentaje_base AS pb,
             f040_base_minima AS mn
      FROM t040_mm_llaves_retencion
      WHERE f040_id_cia = @ciaId AND RTRIM(f040_id) IN (${nombres.map((_, i) => `@l${i}`).join(",")})
    `);
    for (const r of llavesRs.recordset) {
      llaves.set(r.llave, {
        tasa: Number(r.tasa ?? 0),
        porcentajeBase: Number(r.pb ?? 100),
        baseMinima: Number(r.mn ?? 0),
      });
    }
  }

  return { clientes, grupoPorItem, reglasGrupo, llaves };
}

/**
 * Número de la cotización del CRM con la que se creó el PDV ("COT-35483"), tomado
 * de f430_referencia (texto libre que el CRM llena). Null si no trae un COT válido.
 */
export async function leerCotizacionOrigenPdv(
  ciaId: number,
  pdvRowId: number,
): Promise<string | null> {
  const pool = await getSiesaPool();
  const { recordset } = await pool.request().input("ciaId", ciaId).input("rowId", pdvRowId).query<{
    referencia: string | null;
  }>(`
    SELECT f430_referencia AS referencia
    FROM t430_cm_pv_docto
    WHERE f430_id_cia = @ciaId AND f430_rowid = @rowId AND f430_id_tipo_docto = 'PDV'
  `);
  const cot = recordset[0]?.referencia?.match(/COT-?\s*(\d+)/i);
  return cot ? `COT-${Number(cot[1])}` : null;
}

export type ResultadoPersistenciaPedido =
  | "CREADO"
  /** Ya existe un pedido del tenant con este erpRowId: no se toca. */
  | "YA_VINCULADO"
  /** Otra sincronización lo vinculó a la vez (índice único por erpRowId). */
  | "OMITIDO_CONCURRENCIA"
  | "ERROR";

export interface ResultadoSincronizacionPedidos {
  /** SIMULACION: solo lee y clasifica; GUARDADO: persistió (guardar=true). */
  modo: "SIMULACION" | "GUARDADO";
  total: number;
  /** true = en Siesa hay más pedidos desde esa fecha que el límite: los más antiguos no se leyeron. */
  hayMas: boolean;
  /** Sin pedido local con ese erpRowId. */
  nuevos: number;
  yaVinculados: number;
  /** Solo con guardar=true. */
  creados: number;
  omitidos: number;
  errores: { erpRowId: number; consecutivo: string; motivo: string }[];
  advertencias: string[];
}

const INDICE_UNICO_ERP_ROW_ID_PEDIDO = "PedidoComercial_tenantId_erpRowId_filtered_uq";
const MAX_INTENTOS_NUMERO = 5;

const esP2002 = (error: unknown): error is Prisma.PrismaClientKnownRequestError =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
const esViolacionIndiceErpRowId = (error: unknown) =>
  esP2002(error) && String(error.meta?.target ?? "").includes(INDICE_UNICO_ERP_ROW_ID_PEDIDO);
const esConflictoTransitorio = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034";

export function itemsPedidoLocal(p: PedidoSiesaCanonico) {
  return p.items.map((it, orden) => ({
    orden,
    itemRowId: it.itemRowId,
    referencia: it.codigo,
    descripcion: it.descripcion ?? "Sin descripción",
    bodegaRowId: it.bodegaRowId,
    unidadMedida: it.unidadMedida,
    cantidad: it.cantidad,
    precioUnitario: it.precioUnitario,
    descuentoPct: it.descuentoPct,
    ivaPct: it.impuestoPct ?? 0,
  }));
}

/** Crea el pedido local (LISTO_PARA_ERP, vinculado) + ítems + contador + auditoría en UNA transacción. */
/** `id` null = proceso del sistema (ingesta automática sin usuario). */
export interface ActorIngestaPedidos {
  id: string | null;
  nombre: string;
}

async function crearPedidoLocal(
  p: PedidoSiesaCanonico,
  tenantId: string,
  actor: ActorIngestaPedidos,
): Promise<void> {
  for (let intento = 1; ; intento++) {
    try {
      await prisma.$transaction(async (tx) => {
        const numero = await siguienteNumeroPedidoComercial(tx, tenantId);
        const nuevo = await tx.pedidoComercial.create({
          data: {
            tenantId,
            numero,
            clienteRowId: p.cliente.rowId,
            clienteNombre: p.cliente.nombre ?? "Cliente sin nombre",
            clienteNit: p.cliente.nit,
            vendedorNombre: p.vendedorNombre,
            fecha: p.fecha,
            estado: "LISTO_PARA_ERP",
            moneda: p.moneda,
            erpTipoDocumento: "PDV",
            erpRowId: p.erpRowId,
            erpNumero: p.consecutivo,
            erpFechaSincronizacion: new Date(),
            erpEstadoSincronizacion: "VINCULADO",
            creadoPorId: actor.id,
            creadoPorNombre: actor.nombre,
            items: { create: itemsPedidoLocal(p) },
          },
          select: { id: true, numero: true },
        });
        await avanzarContadorPedidoComercial(tx, tenantId, numero);
        await tx.auditoria.create({
          data: {
            tenantId,
            usuarioId: actor.id,
            accion: "PEDIDO_COMERCIAL_SIESA_CREADO",
            detalle: `Pedido creado desde el CRM (${p.consecutivo}, rowid ${p.erpRowId}).`,
            entidadTipo: "PedidoComercial",
            entidadId: nuevo.id,
            datosNuevos: JSON.stringify({
              estado: "LISTO_PARA_ERP",
              erpRowId: p.erpRowId,
              erpNumero: p.consecutivo,
              items: p.items.length,
            }),
          },
        });
      });
      return;
    } catch (error) {
      if (esViolacionIndiceErpRowId(error)) throw error; // otra sincronización ya lo vinculó
      const reintentable =
        intento < MAX_INTENTOS_NUMERO && (esP2002(error) || esConflictoTransitorio(error));
      if (!reintentable) throw error;
    }
  }
}

/**
 * Sincronización de pedidos desde Siesa. Siempre lee y clasifica contra los
 * PedidoComercial ya vinculados (por erpRowId, acotado a tenantId). Con
 * `guardar: true` crea, cada pedido en su propia transacción, los que aún no
 * existen. Un fallo de un documento no revierte los demás: queda en `errores`.
 */
export async function sincronizarPedidosSiesa(
  tenantId: string,
  opciones: { desde?: Date; limite?: number; guardar?: boolean } = {},
  actor?: ActorIngestaPedidos,
): Promise<ResultadoSincronizacionPedidos> {
  const guardar = opciones.guardar === true;
  if (guardar && !actor) throw new Error("guardar=true requiere el usuario que sincroniza.");

  const ciaId = await resolverCiaSiesa(tenantId);
  if (!ciaId) throw new SiesaCiaNoConfiguradaError();

  const limite = Math.min(Math.max(opciones.limite ?? 50, 1), LIMITE_MAXIMO_PEDIDOS);
  const leidos = await leerPedidosSiesa(ciaId, { desde: opciones.desde, limite: limite + 1 });
  const hayMas = leidos.length > limite;
  const desdeSiesa = leidos.slice(0, limite);

  const vinculados =
    desdeSiesa.length === 0
      ? []
      : await prisma.pedidoComercial.findMany({
          where: { tenantId, erpRowId: { in: desdeSiesa.map((p) => p.erpRowId) } },
          select: { erpRowId: true },
        });
  const yaVinculadosIds = new Set(vinculados.map((p) => p.erpRowId));

  const resultados = new Map<number, ResultadoPersistenciaPedido>();
  const errores: ResultadoSincronizacionPedidos["errores"] = [];

  for (const p of desdeSiesa) {
    if (yaVinculadosIds.has(p.erpRowId)) {
      resultados.set(p.erpRowId, "YA_VINCULADO");
      continue;
    }
    if (!guardar) continue;
    try {
      await crearPedidoLocal(p, tenantId, actor!);
      resultados.set(p.erpRowId, "CREADO");
    } catch (error) {
      if (esViolacionIndiceErpRowId(error)) {
        resultados.set(p.erpRowId, "OMITIDO_CONCURRENCIA");
      } else {
        console.error("Error persistiendo el pedido de Siesa:", p.erpRowId, error);
        resultados.set(p.erpRowId, "ERROR");
        errores.push({
          erpRowId: p.erpRowId,
          consecutivo: p.consecutivo,
          motivo: "No fue posible guardar este pedido.",
        });
      }
    }
  }

  const contar = (r: ResultadoPersistenciaPedido) =>
    [...resultados.values()].filter((x) => x === r).length;
  const yaVinculados = yaVinculadosIds.size;

  return {
    modo: guardar ? "GUARDADO" : "SIMULACION",
    total: desdeSiesa.length,
    hayMas,
    nuevos: desdeSiesa.length - yaVinculados,
    yaVinculados,
    creados: contar("CREADO"),
    omitidos: contar("OMITIDO_CONCURRENCIA"),
    errores,
    advertencias: [
      "Los pedidos nuevos entran como LISTO_PARA_ERP ya vinculados a su PDV; el estado operativo se lee en vivo de Siesa.",
      "Un pedido ya vinculado no se modifica al sincronizar.",
      ...(hayMas
        ? [
            `Hay más de ${limite} pedidos desde esa fecha: se leyeron los ${limite} más recientes. Acota la fecha para traer los demás.`,
          ]
        : []),
      ...(guardar ? [] : ["Modo simulación: no se creó ningún pedido en RicoSoft."]),
    ],
  };
}

/** Ventana y límite de la ingesta automática (la manual permite elegir la fecha). */
export const DIAS_SINCRONIZACION_AUTOMATICA = 30;
/** Mínimo entre dos ingestas automáticas del mismo tenant. */
export const INTERVALO_SINCRONIZACION_AUTOMATICA_MS = 60_000;

const ultimoIntentoAutomatico = new Map<string, number>();
const sincronizacionEnCurso = new Map<string, Promise<void>>();

/** Solo para pruebas: olvida los intentos previos. */
export function reiniciarSincronizacionAutomatica(): void {
  ultimoIntentoAutomatico.clear();
  sincronizacionEnCurso.clear();
}

/**
 * Ingesta automática de pedidos (PDV) desde Siesa al abrir la bandeja de Pedidos:
 * la misma ingesta que el botón "Sincronizar desde Siesa CRM" (solo crea los que
 * aún no existen, ya vinculados; nunca modifica uno existente ni escribe en Siesa),
 * acotada a los últimos DIAS_SINCRONIZACION_AUTOMATICA días y al tenant de la
 * sesión. Como la bandeja se abre muchas veces, se limita a una ejecución por
 * tenant cada INTERVALO_SINCRONIZACION_AUTOMATICA_MS y las llamadas simultáneas
 * comparten la misma ejecución. NUNCA lanza: si Siesa falla o el tenant no tiene
 * compañía Siesa, la bandeja sigue mostrando lo que ya existe en RicoSoft.
 */
export async function sincronizarPedidosSiesaAutomatico(
  tenantId: string,
  actor: ActorSincronizacion,
  ahora: Date = new Date(),
): Promise<void> {
  const enCurso = sincronizacionEnCurso.get(tenantId);
  if (enCurso) return enCurso;

  const ultimo = ultimoIntentoAutomatico.get(tenantId);
  if (ultimo !== undefined && ahora.getTime() - ultimo < INTERVALO_SINCRONIZACION_AUTOMATICA_MS) {
    return;
  }
  ultimoIntentoAutomatico.set(tenantId, ahora.getTime());

  const desde = new Date(ahora);
  desde.setDate(desde.getDate() - DIAS_SINCRONIZACION_AUTOMATICA);

  const ejecucion = (async () => {
    try {
      await sincronizarPedidosSiesa(
        tenantId,
        { desde, limite: LIMITE_MAXIMO_PEDIDOS, guardar: true },
        actor,
      );
    } catch (error) {
      if (!(error instanceof SiesaCiaNoConfiguradaError)) {
        console.error("Error en la ingesta automática de pedidos desde Siesa:", error);
      }
    } finally {
      sincronizacionEnCurso.delete(tenantId);
    }
  })();
  sincronizacionEnCurso.set(tenantId, ejecucion);
  return ejecucion;
}

/**
 * rowids (f430_rowid) de los PDV de la compañía con una condición de pago dada (código t208,
 * f430_id_cond_pago) desde una fecha. Solo lectura. La compañía llega ya resuelta desde el tenant.
 */
export async function leerRowIdsPdvPorCondicionSiesa(
  ciaId: number,
  condicionPago: string,
  desde: Date,
): Promise<number[]> {
  const pool = await getSiesaPool();
  const { recordset } = await pool
    .request()
    .input("ciaId", ciaId)
    .input("condicion", condicionPago.trim())
    .input("desde", desde).query<{ erpRowId: number }>(`
    SELECT d.f430_rowid AS erpRowId
    FROM t430_cm_pv_docto d
    WHERE d.f430_id_cia = @ciaId
      AND d.f430_id_tipo_docto = 'PDV'
      AND RTRIM(d.f430_id_cond_pago) = @condicion
      AND d.f430_id_fecha >= @desde
  `);
  return recordset.map((r) => r.erpRowId);
}
