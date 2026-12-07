import { Response } from "express";
import { Prisma } from "@prisma/client";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";
import { prisma } from "../../config/prisma";
import { calcularTotalesComercial } from "../../domain/comercial/comercial-calculo";
import {
  idParamSchema,
  listarPedidosSchema,
  crearPedidoDesdeProformaSchema,
  accionConObservacionSchema,
  asignarErpPedidoSchema,
} from "./comercial.schemas";
import { resolverCiaSiesa } from "../../lib/siesa-tenant";
import { leerPdvSiesa } from "../integraciones-siesa/siesa-pedidos.service";
import {
  siguienteNumeroPedidoComercial,
  avanzarContadorPedidoComercial,
} from "./pedidos-consecutivo";
import { ESTADO_PROFORMA, puedeCrearPedidoDesdeProforma } from "../proformas/proformas-estados";
import {
  avanzarContadorProforma,
  siguienteNumeroProforma,
} from "../proformas/proformas-consecutivo";
import {
  obtenerCompromisoInventarioPedidos,
  SiesaConsultaError,
  SiesaNoConfiguradoError,
} from "./pedidos-compromiso.service";
import { obtenerEstadoPedidoUnoee } from "./pedidos-estado-unoee.service";
import { obtenerDespachoPedido } from "./pedidos-despacho.service";
import { leerConfiguracionRetencionSiesa, leerCotizacionOrigenPdv } from "./pedidos-siesa.service";
import { leerLineasPdv } from "./pedidos-estado-unoee.service";
import { editarProformaPedidoSchema } from "./comercial.schemas";
import {
  calcularRetencionesSiesa,
  cantidadesAFacturar,
  cantidadesRemisionadas,
} from "./pedidos-proforma";
import { RETENCIONES_DEFECTO } from "../proformas/proformas.controller";
import { adjuntarActores } from "../../lib/auditoria-usuarios";
import {
  construirEventosSiesa,
  construirSeguimiento,
  ENTIDAD_AUDITORIA_PEDIDO,
  unirSeguimiento,
  type EventoSeguimientoPedido,
} from "./pedidos-seguimiento";
import { leerHechosSiesaPedido } from "./pedidos-seguimiento-siesa.service";

function esViolacionUnicidad(error: unknown, modelName: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002" &&
    error.meta?.modelName === modelName
  );
}

/** Nombre real del índice único filtrado creado por SQL manual (migración
 * 20260922100000_pedido_comercial_erp_row_id_filtered_unique) — NO existe
 * como @@unique en schema.prisma (ver comentario junto a los campos erp*),
 * así que Prisma no lo conoce como constraint de su propio schema. */
const INDICE_UNICO_ERP_ROW_ID = "PedidoComercial_tenantId_erpRowId_filtered_uq";

/**
 * Verificado empíricamente (SQL Server + Prisma 5.22 reales, dentro de una
 * transacción de prueba revertida): aunque el índice no está declarado en
 * schema.prisma, el motor de Prisma SIGUE reportando su violación como
 * P2002/PrismaClientKnownRequestError — el mapeo lo hace a partir del error
 * nativo que devuelve el driver de SQL Server (2601/2627), no de un
 * catálogo estático de `@@unique` del schema. `meta.target` trae el nombre
 * real del índice violado, lo que permite distinguirlo de una eventual
 * violación de `@@unique([tenantId, numero])` sobre el mismo modelo (que
 * también sería P2002, pero con otro `target`) — nunca se asume "es P2002
 * sobre PedidoComercial, entonces es este índice" sin comprobar el nombre.
 */
function esViolacionIndiceUnicoErpRowId(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002" &&
    String(error.meta?.target ?? "").includes(INDICE_UNICO_ERP_ROW_ID)
  );
}

function serializarPedido(p: {
  items: {
    cantidad: Prisma.Decimal;
    precioUnitario: Prisma.Decimal;
    descuentoPct: Prisma.Decimal;
    ivaPct: Prisma.Decimal;
    [key: string]: unknown;
  }[];
  [key: string]: unknown;
}) {
  const items = p.items.map((it) => ({
    ...it,
    cantidad: Number(it.cantidad),
    precioUnitario: Number(it.precioUnitario),
    descuentoPct: Number(it.descuentoPct),
    ivaPct: Number(it.ivaPct),
  }));
  const totales = calcularTotalesComercial(items);
  return {
    ...p,
    numeroFormateado: (p.erpNumero as string | null | undefined) ?? "Pedido",
    items,
    ...totales,
  };
}

async function obtenerPedidoCompleto(id: string, tenantId: string) {
  return prisma.pedidoComercial.findFirst({
    where: { id, tenantId },
    include: {
      items: { orderBy: { orden: "asc" } },
      cotizacion: { select: { id: true, numero: true, estado: true } },
      proforma: { select: { id: true, numero: true, estado: true } },
    },
  });
}

export const listarPedidos = async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const parseo = listarPedidosSchema.safeParse(req.query);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }
  const { clienteRowId, estado, search, incluirCompromiso, page, pageSize } = parseo.data;

  const where: Prisma.PedidoComercialWhereInput = {
    tenantId,
    ...(clienteRowId !== undefined ? { clienteRowId } : {}),
    ...(estado ? { estado } : {}),
    ...(search
      ? {
          OR: [
            { clienteNombre: { contains: search } },
            { erpNumero: { contains: search } },
            ...(Number.isFinite(Number(search.replace(/\D/g, "")))
              ? [{ numero: Number(search.replace(/\D/g, "")) || -1 }]
              : []),
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.pedidoComercial.findMany({
      where,
      orderBy: { numero: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.pedidoComercial.count({ where }),
  ]);

  // Compromiso de inventario en Siesa de TODA la página en UNA consulta en
  // lote (sin N+1). Si Siesa falla, el listado sigue funcionando: cada pedido
  // queda con compromiso null y se avisa con compromisoDisponible=false.
  let compromisoPorPedido: Map<string, unknown> | null = null;
  let compromisoDisponible = true;
  if (incluirCompromiso) {
    try {
      const dtos = await obtenerCompromisoInventarioPedidos(
        tenantId,
        items.map((p) => p.id),
      );
      compromisoPorPedido = new Map(dtos.map((d) => [d.pedidoId, d]));
    } catch (error) {
      console.error("Error enriqueciendo pedidos con compromiso de Siesa:", error);
      compromisoDisponible = false;
    }
  }

  return res.json({
    items: items.map((p) => ({
      ...p,
      numeroFormateado: p.erpNumero ?? "Pedido",
      ...(incluirCompromiso ? { compromiso: compromisoPorPedido?.get(p.id) ?? null } : {}),
    })),
    page,
    pageSize,
    total,
    ...(incluirCompromiso ? { compromisoDisponible } : {}),
  });
};

/** GET /comercial/pedidos/:id/compromiso-inventario — trazabilidad del
 * compromiso de inventario del pedido en Siesa. Une SOLO por
 * PedidoComercial.erpRowId = t430.f430_rowid (nunca por número visible ni
 * cliente); la compañía Siesa sale del tenant autenticado (el cliente no
 * puede enviar ciaId/tenantId). Pedido de otro tenant -> 404. Sin vínculo
 * ERP -> 200 con compromiso SIN_VINCULO_ERP (sin consultar Siesa). Siesa
 * caído -> 502 con mensaje fijo. */
export const obtenerCompromisoInventarioPedido = async (
  req: AuthenticatedRequest,
  res: Response,
) => {
  const tenantId = req.user!.tenantId;
  const parseo = idParamSchema.safeParse(req.params);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }
  try {
    const [dto] = await obtenerCompromisoInventarioPedidos(tenantId, [parseo.data.id]);
    if (!dto) return res.status(404).json({ message: "Pedido no encontrado." });
    return res.json(dto);
  } catch (error) {
    if (error instanceof SiesaNoConfiguradoError) {
      return res.status(400).json({ message: error.message });
    }
    if (error instanceof SiesaConsultaError) {
      console.error("Error consultando el compromiso de inventario en Siesa:", error.causa);
      return res.status(502).json({
        message: "No fue posible conectar con Siesa en este momento. Intenta de nuevo más tarde.",
      });
    }
    throw error;
  }
};

export const obtenerPedido = async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const parseo = idParamSchema.safeParse(req.params);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }
  const pedido = await obtenerPedidoCompleto(parseo.data.id, tenantId);
  if (!pedido) {
    return res.status(404).json({ message: "Pedido no encontrado." });
  }
  return res.json(serializarPedido(pedido));
};

class PedidoYaTieneProformaError extends Error {}

/**
 * POST /comercial/pedidos/:id/proforma — crea la proforma de un pedido que no
 * tiene (p. ej. uno sincronizado desde el CRM) con sus datos e ítems, en estado
 * PEDIDO_CREADO, y la vincula al pedido. Si el pedido está vinculado a Siesa se
 * toma de allí el número de cotización del CRM; si Siesa no responde no se crea
 * nada, para no dejar la proforma sin ese dato.
 */
export const crearProformaDesdePedido = async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const parseo = idParamSchema.safeParse(req.params);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }

  const pedido = await prisma.pedidoComercial.findFirst({
    where: { id: parseo.data.id, tenantId },
    include: { items: { orderBy: { orden: "asc" } } },
  });
  if (!pedido) return res.status(404).json({ message: "Pedido no encontrado." });
  if (pedido.proformaId) {
    return res.status(409).json({ message: "Este pedido ya tiene una proforma." });
  }
  // Decisión del responsable (2026-12-04): un pedido ANULADO no genera proforma.
  if (pedido.estado === "ANULADO") {
    return res.status(409).json({ message: "Un pedido anulado no puede generar una proforma." });
  }

  const ciaId = await resolverCiaSiesa(tenantId);
  if (!ciaId) {
    return res.status(400).json({
      message: "Este tenant no tiene una compañía de Siesa (siesaCiaId) configurada.",
    });
  }

  let datosSiesa;
  try {
    datosSiesa = await Promise.all([
      leerConfiguracionRetencionSiesa(
        ciaId,
        pedido.clienteRowId,
        pedido.erpRowId,
        pedido.items.map((it) => it.itemRowId).filter((id): id is number => id !== null),
      ),
      pedido.erpRowId !== null
        ? leerCotizacionOrigenPdv(ciaId, pedido.erpRowId)
        : Promise.resolve(null),
      pedido.erpRowId !== null ? leerLineasPdv(ciaId, pedido.erpRowId) : Promise.resolve(null),
    ]);
  } catch (error) {
    console.error("Error leyendo el pedido en Siesa para crear la proforma:", error);
    return res.status(502).json({
      message: "No fue posible conectar con Siesa en este momento. Intenta de nuevo más tarde.",
    });
  }
  const [configRetencion, cotizacionNumero, lineasSiesa] = datosSiesa;

  const remisionadas =
    lineasSiesa === null
      ? null
      : cantidadesRemisionadas(
          pedido.items,
          lineasSiesa.map((l) => ({
            itemRowId: l.item.itemRowId,
            cantidadRemisionada: l.item.cantidadRemisionada,
          })),
        );
  if (lineasSiesa !== null && remisionadas === null) {
    return res.status(409).json({
      message:
        "Las líneas del pedido no coinciden con las de Siesa. Revísalo antes de crear la proforma.",
    });
  }
  const cantidades = cantidadesAFacturar(
    pedido.items.map((it) => Number(it.cantidad)),
    remisionadas,
  );
  const itemsProforma = pedido.items
    .map((it, i) => ({ it, cantidad: cantidades[i] }))
    .filter((x) => x.cantidad > 0);
  if (itemsProforma.length === 0) {
    return res.status(409).json({ message: "El pedido no tiene cantidades para facturar." });
  }

  const config = await prisma.configuracionComercial.findFirst({
    where: { tenantId },
    select: { retencionFuentePct: true, retencionIvaPct: true, retencionIcaPct: true },
  });
  // Retenciones como la factura real de Siesa (llaves, % base y base mínima).
  const { retenciones, advertencias } = calcularRetencionesSiesa(
    itemsProforma.map(({ it, cantidad }) => {
      const bruto = cantidad * Number(it.precioUnitario);
      const subtotal = bruto * (1 - Number(it.descuentoPct) / 100);
      return {
        itemRowId: it.itemRowId,
        bruto,
        iva: subtotal * (Number(it.ivaPct) / 100),
      };
    }),
    pedido.moneda,
    configRetencion,
    config
      ? {
          retencionFuentePct: Number(config.retencionFuentePct),
          retencionIvaPct: Number(config.retencionIvaPct),
          retencionIcaPct: Number(config.retencionIcaPct),
        }
      : RETENCIONES_DEFECTO,
  );
  for (const a of advertencias) console.warn(`[proforma-desde-pedido] ${a}`);

  const crearEnTransaccion = () =>
    prisma.$transaction(async (tx) => {
      const numero = await siguienteNumeroProforma(tx, tenantId);
      const proforma = await tx.proforma.create({
        data: {
          tenantId,
          numero,
          clienteRowId: pedido.clienteRowId,
          clienteNombre: pedido.clienteNombre,
          clienteNit: pedido.clienteNit,
          vendedorNombre: pedido.vendedorNombre,
          moneda: pedido.moneda,
          observaciones: pedido.observaciones,
          estado: ESTADO_PROFORMA.PEDIDO_CREADO,
          cotizacionOrigen: cotizacionNumero ? "siesa" : null,
          cotizacionNumero,
          erpDocumentoNumero: pedido.erpNumero,
          ...retenciones,
          creadoPorId: req.user!.id,
          creadoPorNombre: req.user!.nombre,
          items: {
            create: itemsProforma.map(({ it, cantidad }, orden) => ({
              orden,
              itemRowId: it.itemRowId,
              referencia: it.referencia,
              descripcion: it.descripcion,
              bodegaRowId: it.bodegaRowId,
              bodega: it.bodega,
              unidadMedida: it.unidadMedida,
              cantidad,
              precioUnitario: it.precioUnitario,
              descuentoPct: it.descuentoPct,
              ivaPct: it.ivaPct,
            })),
          },
        },
        select: { id: true, numero: true },
      });

      // Solo si el pedido sigue sin proforma: cierra la carrera con otra petición igual.
      const { count } = await tx.pedidoComercial.updateMany({
        where: { id: pedido.id, tenantId, proformaId: null },
        data: { proformaId: proforma.id },
      });
      if (count === 0) throw new PedidoYaTieneProformaError();

      await avanzarContadorProforma(tx, tenantId, numero);
      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: req.user!.id,
          accion: "PROFORMA_CREADA_DESDE_PEDIDO",
          detalle: `${req.user!.nombre} creó la proforma ${proforma.numero} desde el pedido.`,
          entidadTipo: "Proforma",
          entidadId: proforma.id,
        },
      });
      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: req.user!.id,
          accion: "PEDIDO_COMERCIAL_PROFORMA_VINCULADA",
          detalle: `${req.user!.nombre} vinculó el pedido con la proforma ${proforma.numero}.`,
          entidadTipo: "PedidoComercial",
          entidadId: pedido.id,
          datosNuevos: JSON.stringify({ proformaId: proforma.id, proformaNumero: proforma.numero }),
        },
      });
      return proforma;
    });

  try {
    // El número es automático: si otra creación tomó el mismo, se reintenta con el máximo actualizado.
    let creada;
    for (let intento = 1; ; intento++) {
      try {
        creada = await crearEnTransaccion();
        break;
      } catch (error) {
        if (intento < MAX_INTENTOS_CONSECUTIVO_PEDIDO && esViolacionUnicidad(error, "Proforma")) {
          continue;
        }
        throw error;
      }
    }
    return res.status(201).json({ id: creada.id, numero: creada.numero });
  } catch (error) {
    if (error instanceof PedidoYaTieneProformaError) {
      return res.status(409).json({ message: "Este pedido ya tiene una proforma." });
    }
    throw error;
  }
};

/**
 * PATCH /comercial/pedidos/:id/proforma — edita la proforma creada desde este
 * pedido: sus retenciones y la cantidad de sus ítems. El pedido no cambia: la
 * proforma guarda su propia copia, igual que al crearla.
 */
export const editarProformaDePedido = async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const parseoParams = idParamSchema.safeParse(req.params);
  if (!parseoParams.success) {
    return res
      .status(400)
      .json({ message: parseoParams.error.errors[0]?.message ?? "Datos inválidos." });
  }
  const parseo = editarProformaPedidoSchema.safeParse(req.body ?? {});
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }
  const { retenciones, items } = parseo.data;

  const pedido = await prisma.pedidoComercial.findFirst({
    where: { id: parseoParams.data.id, tenantId },
    select: { id: true, proformaId: true },
  });
  if (!pedido) return res.status(404).json({ message: "Pedido no encontrado." });
  if (!pedido.proformaId)
    return res.status(404).json({ message: "Este pedido no tiene proforma." });

  const creadaDesdePedido = await prisma.auditoria.findFirst({
    where: {
      tenantId,
      accion: "PROFORMA_CREADA_DESDE_PEDIDO",
      entidadTipo: "Proforma",
      entidadId: pedido.proformaId,
    },
    select: { id: true },
  });
  if (!creadaDesdePedido) {
    return res.status(409).json({
      message: "Esta proforma no se creó desde el pedido, así que no se edita desde aquí.",
    });
  }

  const proforma = await prisma.proforma.findFirst({
    where: { id: pedido.proformaId, tenantId },
    select: { id: true, numero: true, estado: true },
  });
  if (!proforma) return res.status(404).json({ message: "Proforma no encontrada." });
  if (proforma.estado === ESTADO_PROFORMA.ANULADA) {
    return res.status(409).json({ message: "La proforma está anulada y no admite cambios." });
  }

  if (items) {
    const ids = [...new Set(items.map((i) => i.id))];
    const existentes = await prisma.proformaItem.count({
      where: { proformaId: proforma.id, id: { in: ids } },
    });
    if (existentes !== ids.length) {
      return res.status(400).json({ message: "Hay ítems que no pertenecen a esta proforma." });
    }
  }

  await prisma.$transaction(async (tx) => {
    if (retenciones) {
      await tx.proforma.update({ where: { id: proforma.id }, data: retenciones });
    }
    for (const it of items ?? []) {
      await tx.proformaItem.updateMany({
        where: { id: it.id, proformaId: proforma.id },
        data: { cantidad: it.cantidad },
      });
    }
    const detalle = `${req.user!.nombre} editó la proforma ${proforma.numero} creada desde el pedido.`;
    await tx.auditoria.create({
      data: {
        tenantId,
        usuarioId: req.user!.id,
        accion: "PROFORMA_EDITADA_DESDE_PEDIDO",
        detalle,
        entidadTipo: "Proforma",
        entidadId: proforma.id,
        datosNuevos: JSON.stringify({ retenciones, items }),
      },
    });
    await tx.auditoria.create({
      data: {
        tenantId,
        usuarioId: req.user!.id,
        accion: "PEDIDO_COMERCIAL_PROFORMA_EDITADA",
        detalle,
        entidadTipo: "PedidoComercial",
        entidadId: pedido.id,
      },
    });
  });

  return res.json({ id: proforma.id, numero: proforma.numero });
};

/**
 * DELETE /comercial/pedidos/:id/proforma — elimina la proforma creada desde este
 * pedido (ver crearProformaDesdePedido) y desvincula el pedido, que no se toca.
 * Solo aplica a proformas creadas desde un pedido: las que dieron origen a un
 * pedido por el flujo de proformas siguen usando el borrado de proformas.
 */
export const eliminarProformaDePedido = async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const parseo = idParamSchema.safeParse(req.params);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }

  const pedido = await prisma.pedidoComercial.findFirst({
    where: { id: parseo.data.id, tenantId },
    select: { id: true, numero: true, proformaId: true },
  });
  if (!pedido) return res.status(404).json({ message: "Pedido no encontrado." });
  if (!pedido.proformaId)
    return res.status(404).json({ message: "Este pedido no tiene proforma." });

  const creadaDesdePedido = await prisma.auditoria.findFirst({
    where: {
      tenantId,
      accion: "PROFORMA_CREADA_DESDE_PEDIDO",
      entidadTipo: "Proforma",
      entidadId: pedido.proformaId,
    },
    select: { id: true },
  });
  if (!creadaDesdePedido) {
    return res.status(409).json({
      message: "Esta proforma no se creó desde el pedido, así que no se puede eliminar desde aquí.",
    });
  }

  const proforma = await prisma.proforma.findFirst({
    where: { id: pedido.proformaId, tenantId },
    select: { id: true, numero: true },
  });
  if (!proforma) return res.status(404).json({ message: "Proforma no encontrada." });

  await prisma.$transaction([
    prisma.pedidoComercial.updateMany({
      where: { id: pedido.id, tenantId, proformaId: proforma.id },
      data: { proformaId: null },
    }),
    prisma.proformaItem.deleteMany({ where: { proformaId: proforma.id } }),
    prisma.proforma.delete({ where: { id: proforma.id } }),
    prisma.auditoria.create({
      data: {
        tenantId,
        usuarioId: req.user!.id,
        accion: "PROFORMA_ELIMINADA_DESDE_PEDIDO",
        detalle: `${req.user!.nombre} eliminó la proforma ${proforma.numero} creada desde el pedido.`,
        entidadTipo: "Proforma",
        entidadId: proforma.id,
      },
    }),
    prisma.auditoria.create({
      data: {
        tenantId,
        usuarioId: req.user!.id,
        accion: "PEDIDO_COMERCIAL_PROFORMA_DESVINCULADA",
        detalle: `${req.user!.nombre} desvinculó la proforma ${proforma.numero} del pedido.`,
        entidadTipo: "PedidoComercial",
        entidadId: pedido.id,
        datosAnteriores: JSON.stringify({
          proformaId: proforma.id,
          proformaNumero: proforma.numero,
        }),
      },
    }),
  ]);
  return res.status(204).send();
};

/**
 * GET /comercial/pedidos/:id/seguimiento — historial del pedido: lo hecho en RicoSoft
 * (Auditoria) más, si el pedido está vinculado a Siesa, lo que ocurrió allá (aprobación,
 * compromiso, remisiones y facturas; solo lectura). El pedido se valida primero contra el
 * tenant de la sesión: un id de otra empresa responde 404 y nunca llega a consultar eventos.
 * La compañía de Siesa sale del tenant de la sesión. Si Siesa falla, se devuelven igual los
 * eventos de RicoSoft con `siesaDisponible: false`.
 */
export const obtenerSeguimientoPedido = async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const parseo = idParamSchema.safeParse(req.params);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }
  const pedido = await prisma.pedidoComercial.findFirst({
    where: { id: parseo.data.id, tenantId },
    select: { id: true, vendedorNombre: true, erpRowId: true },
  });
  if (!pedido) {
    return res.status(404).json({ message: "Pedido no encontrado." });
  }

  const filas = await prisma.auditoria.findMany({
    where: { tenantId, entidadTipo: ENTIDAD_AUDITORIA_PEDIDO, entidadId: pedido.id },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      usuarioId: true,
      accion: true,
      detalle: true,
      datosAnteriores: true,
      datosNuevos: true,
      createdAt: true,
    },
  });
  const eventos = await adjuntarActores(tenantId, filas);

  let eventosSiesa: EventoSeguimientoPedido[] = [];
  let creadoEnCrmEl: Date | null = null;
  let siesaDisponible = true;
  if (pedido.erpRowId !== null && pedido.erpRowId !== undefined) {
    try {
      const ciaId = await resolverCiaSiesa(tenantId);
      if (!ciaId) {
        siesaDisponible = false;
      } else {
        const hechos = await leerHechosSiesaPedido(ciaId, pedido.erpRowId);
        eventosSiesa = hechos ? construirEventosSiesa(hechos) : [];
        creadoEnCrmEl = hechos?.creadoEl ?? null;
      }
    } catch (error) {
      siesaDisponible = false;
      console.error("Error leyendo el seguimiento del pedido en Siesa:", error);
    }
  }
  const eventosRicosoft = construirSeguimiento(eventos, pedido.vendedorNombre, creadoEnCrmEl);
  return res.json({
    eventos: unirSeguimiento(eventosRicosoft, eventosSiesa),
    siesaDisponible,
  });
};

/** Nombre real del índice único filtrado (migración
 * 20260924100000_proforma_maquina_estados_pedido_consecutivo): máximo un
 * PedidoComercial por Proforma. No existe como @@unique en schema.prisma. */
const INDICE_UNICO_PROFORMA = "PedidoComercial_tenantId_proformaId_filtered_uq";

function esViolacionIndiceUnicoProforma(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002" &&
    String(error.meta?.target ?? "").includes(INDICE_UNICO_PROFORMA)
  );
}

/** Conflicto de escritura/deadlock transitorio de SQL Server. */
function esConflictoTransitorio(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034";
}

/** La proforma dejó de estar ACEPTADA entre la lectura y la transición. */
class ProformaYaNoAceptadaError extends Error {}

const MAX_INTENTOS_CONSECUTIVO_PEDIDO = 5;

/** POST /comercial/proformas/:id/pedido — crea un PedidoComercial desde una
 * Proforma ACTIVA. Copia snapshot de cliente/items/cantidades/precios/
 * descuentos/impuestos — nunca vuelve a leer la Proforma después de crear el
 * pedido (snapshot independiente, ver sección 16 del encargo). Conserva
 * proformaId y, si existe, la cotización interna de origen. */
export const crearPedidoDesdeProforma = async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const parseoParams = idParamSchema.safeParse(req.params);
  if (!parseoParams.success) {
    return res
      .status(400)
      .json({ message: parseoParams.error.errors[0]?.message ?? "Datos inválidos." });
  }
  const parseoBody = crearPedidoDesdeProformaSchema.safeParse(req.body ?? {});
  const observacionesExtra = parseoBody.success ? parseoBody.data.observaciones : null;

  const proforma = await prisma.proforma.findFirst({
    where: { id: parseoParams.data.id, tenantId },
    include: { items: { orderBy: { orden: "asc" } } },
  });
  if (!proforma) {
    return res.status(404).json({ message: "Proforma no encontrada." });
  }
  if (!puedeCrearPedidoDesdeProforma(proforma.estado)) {
    return res.status(409).json({
      message: `Solo se puede crear un pedido desde una proforma ACEPTADA (estado actual: ${proforma.estado}).`,
    });
  }

  const crearEnTransaccion = () =>
    prisma.$transaction(async (tx) => {
      // 1) Reclamar la proforma: transición CONDICIONAL, solo si sigue ACEPTADA.
      //    Si otra petición ya la pasó a PEDIDO_CREADO/ANULADA, count = 0 y toda
      //    la transacción se revierte. Al tomar primero este bloqueo de fila,
      //    una edición concurrente de la proforma espera y luego recibe 409.
      const { count } = await tx.proforma.updateMany({
        where: { id: proforma.id, tenantId, estado: ESTADO_PROFORMA.ACEPTADA },
        data: { estado: ESTADO_PROFORMA.PEDIDO_CREADO },
      });
      if (count === 0) throw new ProformaYaNoAceptadaError();

      // 2) Leer encabezado e ítems DENTRO de la transacción, ya reclamada: el
      //    pedido copia exactamente lo que quedó en la proforma, no un snapshot
      //    anterior a una edición.
      const vigente = await tx.proforma.findFirst({
        where: { id: proforma.id, tenantId },
        include: { items: { orderBy: { orden: "asc" } } },
      });
      if (!vigente) throw new ProformaYaNoAceptadaError();

      const numero = await siguienteNumeroPedidoComercial(tx, tenantId);
      const pedido = await tx.pedidoComercial.create({
        data: {
          tenantId,
          numero,
          cotizacionId: vigente.cotizacionId,
          proformaId: vigente.id,
          clienteRowId: vigente.clienteRowId,
          clienteNombre: vigente.clienteNombre,
          clienteNit: vigente.clienteNit,
          vendedorNombre: vigente.vendedorNombre,
          moneda: vigente.moneda,
          observaciones: observacionesExtra ?? vigente.observaciones,
          creadoPorId: req.user!.id,
          creadoPorNombre: req.user!.nombre,
          items: {
            create: vigente.items.map((it, idx) => ({
              orden: idx,
              itemRowId: it.itemRowId,
              referencia: it.referencia,
              descripcion: it.descripcion,
              bodegaRowId: it.bodegaRowId,
              bodega: it.bodega,
              unidadMedida: it.unidadMedida,
              cantidad: it.cantidad,
              precioUnitario: it.precioUnitario,
              descuentoPct: it.descuentoPct,
              ivaPct: it.ivaPct,
            })),
          },
        },
        include: { items: { orderBy: { orden: "asc" } } },
      });

      await avanzarContadorPedidoComercial(tx, tenantId, numero);

      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: req.user!.id,
          accion: "PEDIDO_COMERCIAL_CREADO",
          detalle: `${req.user!.nombre} creó el pedido desde la proforma ${proforma.numero} (proforma: ${ESTADO_PROFORMA.ACEPTADA} → ${ESTADO_PROFORMA.PEDIDO_CREADO}).`,
          entidadTipo: "PedidoComercial",
          entidadId: pedido.id,
          datosAnteriores: JSON.stringify({ proformaEstado: ESTADO_PROFORMA.ACEPTADA }),
          datosNuevos: JSON.stringify({ proformaEstado: ESTADO_PROFORMA.PEDIDO_CREADO }),
        },
      });
      return pedido;
    });

  try {
    // Reintentos SOLO ante carreras benignas del consecutivo (P2002 del número
    // de pedido o de la fila del contador) y conflictos transitorios (P2034);
    // cada intento es una transacción completa nueva.
    let creado;
    for (let intento = 1; ; intento++) {
      try {
        creado = await crearEnTransaccion();
        break;
      } catch (error) {
        const reintentable =
          intento < MAX_INTENTOS_CONSECUTIVO_PEDIDO &&
          !esViolacionIndiceUnicoProforma(error) &&
          (esViolacionUnicidad(error, "PedidoComercial") ||
            esViolacionUnicidad(error, "ConfiguracionComercial") ||
            esConflictoTransitorio(error));
        if (!reintentable) throw error;
      }
    }
    return res.status(201).json(serializarPedido(creado));
  } catch (error) {
    if (error instanceof ProformaYaNoAceptadaError) {
      return res.status(409).json({
        message:
          "La proforma ya no está ACEPTADA (otro proceso la modificó). Recarga e intenta de nuevo.",
      });
    }
    if (esViolacionIndiceUnicoProforma(error)) {
      return res.status(409).json({ message: "Esta proforma ya tiene un pedido comercial." });
    }
    if (
      esViolacionUnicidad(error, "PedidoComercial") ||
      esViolacionUnicidad(error, "ConfiguracionComercial") ||
      esConflictoTransitorio(error)
    ) {
      return res
        .status(409)
        .json({ message: "Conflicto generando el consecutivo del pedido, intenta de nuevo." });
    }
    console.error("Error creando el pedido comercial:", error);
    return res.status(500).json({ message: "No fue posible crear el pedido." });
  }
};

/** GET /comercial/pedidos/:id/estado-unoee — "Estado del Pedido UnoEE": cabecera
 * e ítems del PDV de Siesa vinculado (solo lectura). Une SOLO por
 * PedidoComercial.erpRowId; la compañía sale del tenant autenticado (no acepta
 * ciaId/tenantId del cliente). Pedido de otro tenant -> 404. Sin vínculo ERP ->
 * 200 con vinculado=false (sin consultar Siesa). Siesa caído -> 502 fijo. */
export const obtenerEstadoPedidoUnoeeHandler = async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const parseo = idParamSchema.safeParse(req.params);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }
  try {
    const dto = await obtenerEstadoPedidoUnoee(tenantId, parseo.data.id);
    if (!dto) return res.status(404).json({ message: "Pedido no encontrado." });
    return res.json(dto);
  } catch (error) {
    if (error instanceof SiesaNoConfiguradoError) {
      return res.status(400).json({ message: error.message });
    }
    if (error instanceof SiesaConsultaError) {
      console.error("Error consultando el estado UnoEE del pedido en Siesa:", error.causa);
      return res.status(502).json({
        message: "No fue posible conectar con Siesa en este momento. Intenta de nuevo más tarde.",
      });
    }
    throw error;
  }
};

/** GET /comercial/pedidos/:id/despacho — remisiones y factura del pedido (solo lectura de Siesa). */
export const obtenerDespachoPedidoHandler = async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const parseo = idParamSchema.safeParse(req.params);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }
  try {
    const dto = await obtenerDespachoPedido(tenantId, parseo.data.id);
    if (!dto) return res.status(404).json({ message: "Pedido no encontrado." });
    return res.json(dto);
  } catch (error) {
    if (error instanceof SiesaNoConfiguradoError) {
      return res.status(400).json({ message: error.message });
    }
    if (error instanceof SiesaConsultaError) {
      console.error("Error consultando el despacho del pedido en Siesa:", error.causa);
      return res.status(502).json({
        message: "No fue posible conectar con Siesa en este momento. Intenta de nuevo más tarde.",
      });
    }
    throw error;
  }
};

// Estado exclusivamente COMERCIAL — nunca mezcla el estado de integración
// con Siesa (ver erpEstadoSincronizacion, columna aparte). SINCRONIZADO/
// ERROR_SINCRONIZACION se retiraron de este mapa (microaudit 2026-09-22):
// eran valores declarados pero inalcanzables, ningún código los asignaba.
const TRANSICIONES_PEDIDO: Record<string, string[]> = {
  BORRADOR: ["CONFIRMADO", "ANULADO"],
  CONFIRMADO: ["LISTO_PARA_ERP", "ANULADO"],
  LISTO_PARA_ERP: ["ANULADO"],
  ANULADO: [],
};

async function cambiarEstadoPedido(
  req: AuthenticatedRequest,
  res: Response,
  siguiente: string,
  accionAuditoria: string,
) {
  const tenantId = req.user!.tenantId;
  const parseoParams = idParamSchema.safeParse(req.params);
  if (!parseoParams.success) {
    return res
      .status(400)
      .json({ message: parseoParams.error.errors[0]?.message ?? "Datos inválidos." });
  }
  const parseoBody = accionConObservacionSchema.safeParse(req.body ?? {});
  const observacion = parseoBody.success ? parseoBody.data.observacion : null;

  const existente = await prisma.pedidoComercial.findFirst({
    where: { id: parseoParams.data.id, tenantId },
  });
  if (!existente) {
    return res.status(404).json({ message: "Pedido no encontrado." });
  }

  const permitidas = TRANSICIONES_PEDIDO[existente.estado] ?? [];
  if (!permitidas.includes(siguiente)) {
    return res.status(400).json({
      message: `No es posible pasar el pedido de ${existente.estado} a ${siguiente}.`,
    });
  }

  // Transición condicional + auditoría en UNA transacción: si otro usuario cambió
  // el estado entre la lectura y la escritura (p. ej. anuló mientras éste
  // confirmaba) no se pisa su cambio (409), y nunca hay cambio sin auditoría.
  const aplicado = await prisma.$transaction(async (tx) => {
    const { count } = await tx.pedidoComercial.updateMany({
      where: { id: existente.id, tenantId, estado: existente.estado },
      data: { estado: siguiente },
    });
    if (count === 0) return false;
    await tx.auditoria.create({
      data: {
        tenantId,
        usuarioId: req.user!.id,
        accion: accionAuditoria,
        detalle: observacion ?? `${req.user!.nombre} cambió el pedido a ${siguiente}.`,
        entidadTipo: "PedidoComercial",
        entidadId: existente.id,
        datosAnteriores: JSON.stringify({ estado: existente.estado }),
        datosNuevos: JSON.stringify({ estado: siguiente }),
      },
    });
    return true;
  });
  if (!aplicado) {
    return res
      .status(409)
      .json({ message: "El pedido cambió de estado mientras se procesaba. Recárgalo." });
  }

  // Un pedido anulado cancela los despachos que aún no salieron (y avisa de los que
  // ya van en ruta). Best-effort y fuera de la respuesta: el job lo repite si falla.
  if (siguiente === "ANULADO") {
    void import("../despachos/despachos-sincronizacion.service")
      .then((m) => m.sincronizarDespachosDePedido(tenantId, existente.id))
      .catch((error) => console.error("No se pudo sincronizar los despachos del pedido:", error));
  }

  return res.json({ id: existente.id, estado: siguiente });
}

export const confirmarPedido = (req: AuthenticatedRequest, res: Response) =>
  cambiarEstadoPedido(req, res, "CONFIRMADO", "PEDIDO_COMERCIAL_CONFIRMADO");

export const marcarListoParaErpPedido = (req: AuthenticatedRequest, res: Response) =>
  cambiarEstadoPedido(req, res, "LISTO_PARA_ERP", "PEDIDO_COMERCIAL_LISTO_PARA_ERP");

export const anularPedido = (req: AuthenticatedRequest, res: Response) =>
  cambiarEstadoPedido(req, res, "ANULADO", "PEDIDO_COMERCIAL_ANULADO");

/**
 * POST /comercial/pedidos/:id/asignar-erp — vincula a mano un
 * PedidoComercial con el PDV real de Siesa (t430_cm_pv_docto,
 * f430_id_tipo_docto = 'PDV') que le corresponde. Mismo criterio que
 * asignarErpCotizacion (cotizaciones.controller.ts): erpRowId SIEMPRE se
 * revalida en vivo contra Siesa antes de guardar — nunca se confía en un
 * rowid que "se ve válido".
 *
 * V1 (alcance explícito):
 *  - Solo vincula el DOCUMENTO (f430_rowid) — no persiste líneas (f431).
 *  - RicoSoft no crea ni sincroniza nada hacia Siesa: solo lee y valida un
 *    PDV que YA existe.
 *  - Nunca toca `estado` (estado comercial) — el resultado de la
 *    vinculación se guarda exclusivamente en erpEstadoSincronizacion
 *    (estado de integración, columna aparte — nunca mezclados).
 *
 * Reglas de negocio de esta V1:
 *  1. Solo se puede vincular un pedido en estado comercial LISTO_PARA_ERP.
 *  2. El PDV debe pertenecer a la compañía Siesa del tenant (siesaCiaId) —
 *     lo garantiza el propio filtro `f430_id_cia = @ciaId` de leerPdvSiesa.
 *  3. El cliente del PDV (f430_rowid_tercero_fact) debe coincidir con
 *     PedidoComercial.clienteRowId — si no, se bloquea (nunca se confía
 *     solo en que el documento exista en la compañía correcta).
 *  4. Re-vinculación: el MISMO erpRowId ya vinculado es idempotente (se
 *     revalida contra Siesa y se responde 200 sin error); un erpRowId
 *     DISTINTO al ya vinculado se rechaza con 409 — nunca se reemplaza un
 *     PDV vinculado en silencio.
 *  5. La unicidad real (un mismo PDV no puede vincularse a dos pedidos del
 *     mismo tenant) la impone el índice único filtrado de BD, NUNCA un
 *     `findFirst` previo (esa comprobación tendría una carrera real bajo
 *     concurrencia) — ver esViolacionIndiceUnicoErpRowId.
 */
export const asignarErpPedido = async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const parseoParams = idParamSchema.safeParse(req.params);
  if (!parseoParams.success) {
    return res
      .status(400)
      .json({ message: parseoParams.error.errors[0]?.message ?? "Datos inválidos." });
  }
  const parseoBody = asignarErpPedidoSchema.safeParse(req.body);
  if (!parseoBody.success) {
    return res
      .status(400)
      .json({ message: parseoBody.error.errors[0]?.message ?? "Datos inválidos." });
  }
  const { erpRowId } = parseoBody.data;

  const existente = await prisma.pedidoComercial.findFirst({
    where: { id: parseoParams.data.id, tenantId },
  });
  if (!existente) {
    return res.status(404).json({ message: "Pedido no encontrado." });
  }

  if (existente.estado !== "LISTO_PARA_ERP") {
    return res.status(409).json({
      message: `Solo se puede vincular con Siesa un pedido en estado LISTO_PARA_ERP (estado actual: ${existente.estado}).`,
    });
  }

  // Un erpRowId DISTINTO al ya vinculado nunca reemplaza en silencio — se
  // rechaza antes de tocar Siesa (regla 7 del encargo). El MISMO erpRowId
  // continúa abajo: se revalida en vivo y responde idempotente.
  if (existente.erpRowId !== null && existente.erpRowId !== erpRowId) {
    return res.status(409).json({
      message: `Este pedido ya está vinculado al documento Siesa ${existente.erpNumero ?? existente.erpRowId}. No se puede vincular a otro documento sin desvincularlo primero.`,
    });
  }

  const siesaCiaId = await resolverCiaSiesa(tenantId);
  if (!siesaCiaId) {
    return res
      .status(400)
      .json({ message: "Este tenant no tiene una compañía de Siesa (siesaCiaId) configurada." });
  }

  let pdv;
  try {
    pdv = await leerPdvSiesa(siesaCiaId, erpRowId);
  } catch (error) {
    console.error("Error al validar el PDV con Siesa:", error);
    return res.status(502).json({
      message: "No fue posible conectar con Siesa en este momento. Intenta de nuevo más tarde.",
    });
  }
  if (!pdv) {
    return res
      .status(400)
      .json({ message: "El documento indicado no existe en Siesa para esta compañía." });
  }
  if (pdv.clienteRowId !== existente.clienteRowId) {
    return res.status(409).json({
      message: `El documento Siesa ${pdv.pdvNumero} pertenece a otro cliente (${pdv.clienteNombre ?? pdv.clienteRowId}), no al cliente de este pedido (${existente.clienteNombre}).`,
    });
  }

  // Escritura + auditoría en UNA sola transacción Prisma (microaudit
  // 2026-09-22, punto CRÍTICO): mismo patrón que ya usa eliminarPedido más
  // abajo en este archivo. Si auditoria.create falla, Prisma revierte
  // también el update del pedido — nunca debe quedar erpRowId persistido
  // junto con una respuesta 500. Siesa se consulta ANTES y fuera de este
  // bloque a propósito: es una conexión de red externa (pool mssql
  // separado) y no debe mantener abierta una transacción de BD mientras se
  // espera esa respuesta.
  let actualizado;
  try {
    actualizado = await prisma.$transaction(async (tx) => {
      const pedidoActualizado = await tx.pedidoComercial.update({
        where: { id: existente.id },
        data: {
          erpTipoDocumento: "PDV",
          erpRowId: pdv.pdvRowId,
          erpNumero: pdv.pdvNumero,
          erpFechaSincronizacion: new Date(),
          erpEstadoSincronizacion: "VINCULADO",
        },
      });

      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: req.user!.id,
          accion: "PEDIDO_COMERCIAL_ERP_VINCULADO",
          detalle: `${req.user!.nombre} vinculó el pedido con el documento Siesa ${pdv.pdvNumero} (rowid ${pdv.pdvRowId}).`,
          entidadTipo: "PedidoComercial",
          entidadId: pedidoActualizado.id,
        },
      });

      return pedidoActualizado;
    });
  } catch (error) {
    if (esViolacionIndiceUnicoErpRowId(error)) {
      return res.status(409).json({
        message: "Este documento Siesa ya está vinculado a otro pedido de esta empresa.",
      });
    }
    console.error("Error al guardar la vinculación Siesa del pedido:", error);
    return res.status(500).json({ message: "No fue posible vincular el pedido." });
  }

  return res.json({
    id: actualizado.id,
    erpTipoDocumento: actualizado.erpTipoDocumento,
    erpRowId: actualizado.erpRowId,
    erpNumero: actualizado.erpNumero,
    erpFechaSincronizacion: actualizado.erpFechaSincronizacion,
    erpEstadoSincronizacion: actualizado.erpEstadoSincronizacion,
  });
};

/** DELETE /comercial/pedidos/:id — borrado PERMANENTE, solo superadmin (ver
 * requireSuperadmin en la ruta). A diferencia de anular (que conserva el
 * histórico), esto elimina la fila y sus items sin dejar rastro. */
export const eliminarPedido = async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const parseo = idParamSchema.safeParse(req.params);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }

  const existente = await prisma.pedidoComercial.findFirst({
    where: { id: parseo.data.id, tenantId },
    select: { id: true, numero: true },
  });
  if (!existente) {
    return res.status(404).json({ message: "Pedido no encontrado." });
  }

  await prisma.$transaction([
    prisma.pedidoComercialItem.deleteMany({ where: { pedidoId: existente.id } }),
    prisma.pedidoComercial.delete({ where: { id: existente.id } }),
    prisma.auditoria.create({
      data: {
        tenantId,
        usuarioId: req.user!.id,
        accion: "PEDIDO_COMERCIAL_ELIMINADO",
        detalle: `${req.user!.nombre} eliminó permanentemente el pedido.`,
        entidadTipo: "PedidoComercial",
        entidadId: existente.id,
      },
    }),
  ]);
  return res.status(204).send();
};
