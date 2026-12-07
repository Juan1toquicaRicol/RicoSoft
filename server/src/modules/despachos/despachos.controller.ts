import { Response } from "express";
import { Prisma } from "@prisma/client";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";
import { prisma } from "../../config/prisma";
import {
  leerHistoricoVentasSiesa,
  contarHistoricoVentasSiesa,
  leerDocumentoVentaPorIdSiesa,
  leerLineasDocumentoVentaSiesa,
} from "../integraciones-siesa/siesa-ventas.service";
import {
  esTransicionValidaDespacho,
  camposRequeridosParaTransicion,
  calcularFaltantesPreparacion,
  esDespachoInmutable,
  exigeMotivoCorreccion,
  validarTopesLinea,
  ESTADOS_NO_PENDIENTES_DESPACHO,
  type EstadoDespacho,
} from "../../lib/despachos";
import {
  crearNotificacion,
  notificarPorPermiso,
  resolverPlantillaNotificacion,
} from "../../lib/notificaciones";
import { adjuntarActores } from "../../lib/auditoria-usuarios";
import { leerRemisionDePdv, resolverPedidoDeFactura } from "./despachos-origen.service";
import { crearDespachoDeRemision } from "./despachos-remision.service";
import { sincronizarDespachosDePedido } from "./despachos-sincronizacion.service";
import { resolverCiaSiesa } from "../../lib/siesa-tenant";
import {
  obtenerClavesActivasCatalogo,
  resolverClaveCatalogo,
} from "../catalogos/catalogos.controller";
import {
  crearDespachoSchema,
  crearDespachoDesdeRemisionSchema,
  actualizarDespachoSchema,
  eliminarDespachoSchema,
  actualizarEstadoDespachoSchema,
  actualizarLineaDespachoSchema,
  crearNovedadSchema,
  TIPOS_NOVEDAD,
  resolverNovedadSchema,
  listarDespachosSchema,
  documentosVentaParaDespachoSchema,
} from "./despachos.schemas";

/**
 * Busca el despacho por id verificando que pertenezca al tenant
 * autenticado — req.tenantPrisma ya lo filtra (Despacho está en
 * MODELOS_TENANT_SCOPED), pero se re-confirma explícitamente antes de
 * tocar sus líneas/novedades (que NO tienen tenantId propio, se aíslan vía
 * esta relación — mismo patrón documentado en lib/tenant-prisma.ts para
 * TomaFisicaLinea).
 */
async function buscarDespachoDelTenant(req: AuthenticatedRequest, id: string) {
  return req.tenantPrisma!.despacho.findUnique({ where: { id } });
}

/**
 * Avisa al creador del pedido comercial enlazado (p. ej. el vendedor) de un hecho
 * del despacho. Es una conveniencia: no lanza ni bloquea la operación. No se
 * notifica a quien ejecutó la acción.
 */
async function notificarCreadorDelPedido(
  tenantId: string,
  despacho: { id: string; pedidoComercialId: string | null },
  actorId: string,
  datos: { tipo: string; titulo: string; mensaje: string },
): Promise<void> {
  if (!despacho.pedidoComercialId) return;
  try {
    const pedido = await prisma.pedidoComercial.findFirst({
      where: { id: despacho.pedidoComercialId, tenantId },
      select: { creadoPorId: true },
    });
    if (!pedido?.creadoPorId || pedido.creadoPorId === actorId) return;
    await crearNotificacion({
      tenantId,
      usuarioId: pedido.creadoPorId,
      enlace: `/despachos/${despacho.id}`,
      ...datos,
    });
  } catch (error) {
    console.error("No se pudo notificar al creador del pedido:", error);
  }
}

/**
 * Documentos de venta reales de Siesa disponibles para originar un
 * despacho — reutiliza tal cual leerHistoricoVentasSiesa/
 * contarHistoricoVentasSiesa (ya paginado, ya con búsqueda), el mismo
 * motor que usa el histórico de Analítica. Ventana de 90 días: un despacho
 * se crea sobre una venta reciente, no sobre el histórico completo.
 */
export const listarDocumentosVentaParaDespacho = async (
  req: AuthenticatedRequest,
  res: Response,
) => {
  const tenantId = req.user!.tenantId;
  const parseo = documentosVentaParaDespachoSchema.safeParse(req.query);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }

  const siesaCiaId = await resolverCiaSiesa(tenantId);
  if (!siesaCiaId) {
    return res.json({
      disponible: false,
      motivo: "Este tenant no tiene una compañía de Siesa (siesaCiaId) configurada.",
    });
  }

  const hasta = new Date();
  const desde = new Date(hasta.getTime() - 90 * 24 * 60 * 60 * 1000);
  const filtros = { ciaId: siesaCiaId, desde, hasta, search: parseo.data.search };

  try {
    const [items, total] = await Promise.all([
      leerHistoricoVentasSiesa(filtros, parseo.data.page, parseo.data.pageSize),
      contarHistoricoVentasSiesa(filtros),
    ]);
    return res.json({
      disponible: true,
      items,
      page: parseo.data.page,
      pageSize: parseo.data.pageSize,
      total,
    });
  } catch (error) {
    console.error("Error al leer documentos de venta desde Siesa:", error);
    return res.json({
      disponible: false,
      motivo: "No fue posible conectar con Siesa en este momento. Intenta de nuevo más tarde.",
    });
  }
};

/**
 * Crea un despacho a partir de un documento de venta REAL de Siesa —
 * cliente y líneas se congelan como snapshot (mismo patrón que TomaFisica
 * con la existencia): no son una relación viva a Siesa, así que si el
 * documento cambia después en Siesa, este despacho conserva el contexto
 * real del momento en que se creó. RicoSoft nunca escribe de vuelta a
 * Siesa — crear un despacho no modifica el documento de venta original.
 */
export const crearDespacho = async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const parseo = crearDespachoSchema.safeParse(req.body);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }

  const siesaCiaId = await resolverCiaSiesa(tenantId);
  if (!siesaCiaId) {
    return res
      .status(400)
      .json({ message: "Este tenant no tiene una compañía de Siesa (siesaCiaId) configurada." });
  }

  let doc, lineas;
  try {
    [doc, lineas] = await Promise.all([
      leerDocumentoVentaPorIdSiesa(siesaCiaId, parseo.data.siesaDocRowId),
      leerLineasDocumentoVentaSiesa(siesaCiaId, parseo.data.siesaDocRowId),
    ]);
  } catch (error) {
    console.error("Error al leer el documento de venta desde Siesa:", error);
    return res.status(502).json({
      message: "No fue posible conectar con Siesa en este momento. Intenta de nuevo más tarde.",
    });
  }
  if (!doc) {
    return res
      .status(404)
      .json({ message: "El documento de venta indicado no existe en Siesa para este tenant." });
  }
  if (lineas.length === 0) {
    return res.status(400).json({
      message:
        "El documento de venta no tiene líneas de producto — no se puede crear un despacho vacío.",
    });
  }

  const mensajeYaExiste = `Ya existe un despacho para el documento ${doc.referencia ?? doc.id}.`;

  // Comprobación previa solo para responder rápido en el caso común; NO es la
  // garantía de unicidad (tendría una carrera real bajo concurrencia). La
  // garantía es @@unique([tenantId, siesaDocRowId]) — ver el catch de abajo.
  const yaExiste = await req.tenantPrisma!.despacho.findFirst({
    where: { origenTipo: "FACTURA", siesaDocRowId: doc.id },
  });
  if (yaExiste) {
    return res.status(409).json({ message: mensajeYaExiste });
  }

  // Enlace de mejor esfuerzo con el pedido comercial (nunca viene del cliente).
  const pedidoComercialId = await resolverPedidoDeFactura(tenantId, siesaCiaId, doc.id);

  // Despacho + líneas + auditoría en UNA sola transacción: si la auditoría (o
  // cualquier línea) falla, no queda un despacho huérfano ni sin trazabilidad.
  // Se usa el cliente base `prisma` (no req.tenantPrisma, que no participa en
  // $transaction): el aislamiento por tenant se garantiza fijando tenantId en
  // el create.
  let despacho;
  try {
    despacho = await prisma.$transaction(async (tx) => {
      const creado = await tx.despacho.create({
        data: {
          tenantId,
          origenTipo: "FACTURA",
          pedidoComercialId,
          siesaDocRowId: doc.id,
          siesaDocReferencia: doc.referencia,
          clienteNombre: doc.clienteNombre ?? "Cliente sin nombre",
          clienteNit: doc.clienteNit,
          direccionEntrega: parseo.data.direccionEntrega ?? null,
          contactoEntrega: parseo.data.contactoEntrega ?? null,
          telefonoContacto: parseo.data.telefonoContacto ?? null,
          bodegaRowId: parseo.data.bodegaRowId ?? null,
          bodegaNombre: parseo.data.bodegaNombre ?? null,
          valorPedido: doc.neto,
          fechaEntregaEstimada: parseo.data.fechaEntregaEstimada ?? null,
          responsableId: req.user!.id,
          responsable: req.user!.nombre,
          lineas: {
            create: lineas.map((l) => ({
              itemRowId: l.itemRowId,
              descripcion: l.descripcion,
              referencia: l.referencia,
              unidadMedida: l.unidadMedida,
              cantidadSolicitada: l.cantidad,
            })),
          },
        },
        include: { _count: { select: { lineas: true } } },
      });

      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: req.user!.id,
          accion: "PEDIDO_RECIBIDO",
          detalle: `Despacho creado desde el documento de venta ${doc.referencia ?? doc.id} (${doc.clienteNombre ?? "cliente sin nombre"}).`,
          entidadTipo: "Despacho",
          entidadId: creado.id,
          datosNuevos: JSON.stringify({ estado: "RECIBIDO" }),
        },
      });

      return creado;
    });
  } catch (error) {
    // Dos peticiones simultáneas pasan ambas la comprobación previa; la
    // segunda choca contra el índice único y su transacción se revierte
    // completa (sin despacho, líneas ni auditoría huérfanos).
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json({ message: mensajeYaExiste });
    }
    console.error("Error al crear el despacho:", error);
    return res.status(500).json({ message: "No fue posible crear el despacho." });
  }

  return res.status(201).json(despacho);
};

/** Lista despachos del tenant, paginado y filtrable — nunca descarga el histórico completo. */
export const listarDespachos = async (req: AuthenticatedRequest, res: Response) => {
  const parseo = listarDespachosSchema.safeParse(req.query);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }
  const {
    page,
    pageSize,
    estado,
    clienteSearch,
    bodegaRowId,
    conductorSearch,
    documentoSearch,
    pedidoComercialId,
    atrasados,
    desde,
    hasta,
  } = parseo.data;

  const where: Record<string, unknown> = {};
  if (documentoSearch) where.siesaDocReferencia = { contains: documentoSearch };
  if (pedidoComercialId) where.pedidoComercialId = pedidoComercialId;
  if (atrasados) {
    where.fechaEntregaEstimada = { lt: new Date() };
    where.estado = { notIn: ESTADOS_NO_PENDIENTES_DESPACHO };
  }
  if (estado && !atrasados) where.estado = estado;
  if (bodegaRowId !== undefined) where.bodegaRowId = bodegaRowId;
  if (clienteSearch) where.clienteNombre = { contains: clienteSearch };
  if (conductorSearch) where.conductorNombre = { contains: conductorSearch };
  if (desde || hasta) {
    where.createdAt = {
      ...(desde ? { gte: desde } : {}),
      ...(hasta ? { lte: hasta } : {}),
    };
  }

  const [items, total] = await Promise.all([
    req.tenantPrisma!.despacho.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { _count: { select: { lineas: true, novedades: true } } },
    }),
    req.tenantPrisma!.despacho.count({ where }),
  ]);

  return res.json({
    items,
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  });
};

/** Conteo por estado — para los indicadores clicables del listado (Sección 4). */
export const obtenerResumenDespachos = async (req: AuthenticatedRequest, res: Response) => {
  const conteos = await req.tenantPrisma!.despacho.groupBy({
    by: ["estado"],
    _count: { _all: true },
  });
  const porEstado: Record<string, number> = {};
  for (const c of conteos) porEstado[c.estado] = c._count._all;
  const atrasados = await req.tenantPrisma!.despacho.count({
    where: {
      fechaEntregaEstimada: { lt: new Date() },
      estado: { notIn: ESTADOS_NO_PENDIENTES_DESPACHO },
    },
  });
  return res.json({ porEstado, atrasados });
};

/**
 * Detalle de un despacho: cabecera + líneas + línea de tiempo. La línea de
 * tiempo REUTILIZA el modelo Auditoria existente (entidadTipo="Despacho")
 * en vez de una tabla de eventos paralela — mismo mecanismo de
 * trazabilidad que ya usa el resto del sistema.
 */
export const obtenerDespacho = async (req: AuthenticatedRequest, res: Response) => {
  const despacho = await buscarDespachoDelTenant(req, req.params.id);
  if (!despacho) return res.status(404).json({ message: "Despacho no encontrado." });

  const [lineas, novedades, filasEventos] = await Promise.all([
    prisma.despachoLinea.findMany({
      where: { despachoId: despacho.id },
      orderBy: { descripcion: "asc" },
    }),
    prisma.despachoNovedad.findMany({
      where: { despachoId: despacho.id },
      orderBy: { createdAt: "desc" },
    }),
    prisma.auditoria.findMany({
      where: { tenantId: req.user!.tenantId, entidadTipo: "Despacho", entidadId: despacho.id },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        accion: true,
        detalle: true,
        datosAnteriores: true,
        datosNuevos: true,
        usuarioAfectado: true,
        createdAt: true,
        usuarioId: true,
      },
    }),
  ]);

  // Actor de cada evento (usuario vigente o su snapshot si fue eliminado).
  const eventos = await adjuntarActores(req.user!.tenantId, filasEventos);

  // Pedido comercial enlazado y alerta INFORMATIVA de cartera (nunca bloquea).
  const pedido = despacho.pedidoComercialId
    ? await prisma.pedidoComercial.findFirst({
        where: { id: despacho.pedidoComercialId, tenantId: req.user!.tenantId },
        select: {
          id: true,
          numero: true,
          estado: true,
          clienteRowId: true,
          erpNumero: true,
          vendedorNombre: true,
        },
      })
    : null;

  let alertaCartera: {
    bloqueado: boolean;
    carteraVencida: number;
    diasPromedioVencido: number | null;
    actualizadoEn: Date;
  } | null = null;
  const puedeVerCartera = req.user!.isSuperadmin || req.user!.permisos.includes("creditos.ver");
  if (pedido && puedeVerCartera) {
    const indicador = await prisma.indicadorCreditoCliente.findFirst({
      where: { tenantId: req.user!.tenantId, clienteRowId: pedido.clienteRowId },
    });
    if (indicador && (indicador.bloquear || Number(indicador.carteraVencida) > 0)) {
      alertaCartera = {
        bloqueado: indicador.bloquear,
        carteraVencida: Number(indicador.carteraVencida),
        diasPromedioVencido: indicador.diasPromedioVencido,
        actualizadoEn: indicador.actualizadoEn,
      };
    }
  }

  return res.json({ despacho, lineas, novedades, eventos, pedido, alertaCartera });
};

/**
 * Avanza el estado logístico — valida la transición (lib/despachos.ts) y
 * que vengan los campos que esa transición exige (ej. no se puede
 * "CARGANDO" sin vehículo/conductor) ANTES de escribir nada. Transaccional:
 * actualización + evento de auditoría en una sola operación de base de
 * datos (Sección 26).
 */
export const actualizarEstadoDespacho = async (req: AuthenticatedRequest, res: Response) => {
  const despacho = await buscarDespachoDelTenant(req, req.params.id);
  if (!despacho) return res.status(404).json({ message: "Despacho no encontrado." });

  const parseo = actualizarEstadoDespachoSchema.safeParse(req.body);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }

  const actual = despacho.estado as EstadoDespacho;
  const siguiente = parseo.data.estado;
  if (!esTransicionValidaDespacho(actual, siguiente)) {
    return res.status(400).json({ message: `No se puede pasar de "${actual}" a "${siguiente}".` });
  }

  const camposRequeridos = camposRequeridosParaTransicion(siguiente);
  const datosEntrada = parseo.data as Record<string, unknown>;
  const faltantes = camposRequeridos.filter((campo) => {
    if (campo === "fechaDespacho") return false; // se genera automáticamente al despachar
    return !datosEntrada[campo];
  });
  if (faltantes.length > 0) {
    return res.status(400).json({
      message: `Para pasar a "${siguiente}" hace falta: ${faltantes.join(", ")}.`,
    });
  }

  // No se puede marcar un despacho como entregado (total o parcial) sin
  // haber confirmado antes cuánto se entregó realmente por línea — evita
  // cerrar el despacho "a ciegas" sin dejar registro de cantidades reales.
  if (siguiente === "ENTREGADO" || siguiente === "ENTREGA_PARCIAL") {
    const lineas = await prisma.despachoLinea.findMany({ where: { despachoId: despacho.id } });
    const sinConfirmar = lineas.some((l) => l.cantidadEntregada == null);
    if (sinConfirmar) {
      return res.status(409).json({
        message: `Registra la cantidad entregada de todas las líneas antes de pasar a "${siguiente}".`,
      });
    }
  }

  // PREPARADO exige registrar lo preparado de CADA línea. Preparar MENOS de lo
  // solicitado es válido (los faltantes quedan en la auditoría); lo que no se
  // admite es no haber registrado la preparación.
  let detallePreparacion: string | null = null;
  if (siguiente === "PREPARADO") {
    const lineas = await prisma.despachoLinea.findMany({ where: { despachoId: despacho.id } });
    if (lineas.some((l) => l.cantidadPreparada == null)) {
      return res.status(409).json({
        message: 'Registra la cantidad preparada de todas las líneas antes de pasar a "PREPARADO".',
      });
    }
    const faltantes = calcularFaltantesPreparacion(
      lineas.map((l) => ({
        itemRowId: l.itemRowId,
        cantidadSolicitada: Number(l.cantidadSolicitada),
        cantidadPreparada: l.cantidadPreparada == null ? null : Number(l.cantidadPreparada),
      })),
    );
    if (faltantes.length > 0) {
      detallePreparacion = `Estado cambiado de ${actual} a ${siguiente} con faltantes en ${faltantes.length} línea(s).`;
    }
  }

  const ahora = new Date();
  const dataActualizacion: Record<string, unknown> = { estado: siguiente };
  if (parseo.data.vehiculoPlaca !== undefined)
    dataActualizacion.vehiculoPlaca = parseo.data.vehiculoPlaca;
  if (parseo.data.vehiculoTipo !== undefined)
    dataActualizacion.vehiculoTipo = parseo.data.vehiculoTipo;
  if (parseo.data.conductorNombre !== undefined)
    dataActualizacion.conductorNombre = parseo.data.conductorNombre;
  if (parseo.data.conductorTelefono !== undefined)
    dataActualizacion.conductorTelefono = parseo.data.conductorTelefono;
  if (parseo.data.recibidoPor !== undefined)
    dataActualizacion.recibidoPor = parseo.data.recibidoPor;
  if (siguiente === "CARGANDO") dataActualizacion.fechaCargue = ahora;
  if (siguiente === "DESPACHADO") dataActualizacion.fechaDespacho = ahora;
  if (siguiente === "ENTREGADO" || siguiente === "ENTREGA_PARCIAL")
    dataActualizacion.fechaEntregaReal = ahora;

  // Transición condicional: solo si el estado SIGUE siendo el leído. Sin esto, dos
  // PATCH simultáneos (p. ej. DESPACHADO y CANCELADO desde CARGADO) validaban
  // ambos contra CARGADO y el último en escribir ganaba, saltándose la máquina
  // de estados y duplicando auditoría/notificaciones.
  const actualizado = await prisma.$transaction(async (tx) => {
    const { count } = await tx.despacho.updateMany({
      where: { id: despacho.id, tenantId: req.user!.tenantId, estado: actual },
      data: dataActualizacion,
    });
    if (count === 0) return null;
    await tx.auditoria.create({
      data: {
        tenantId: req.user!.tenantId,
        usuarioId: req.user!.id,
        accion: `ESTADO_${siguiente}`,
        detalle:
          parseo.data.observacion ??
          detallePreparacion ??
          `Estado cambiado de ${actual} a ${siguiente}.`,
        entidadTipo: "Despacho",
        entidadId: despacho.id,
        datosAnteriores: JSON.stringify({ estado: actual }),
        datosNuevos: JSON.stringify({ estado: siguiente }),
      },
    });
    return tx.despacho.findFirst({ where: { id: despacho.id } });
  });
  if (!actualizado) {
    return res
      .status(409)
      .json({ message: "El despacho cambió de estado mientras se procesaba. Recárgalo." });
  }

  if (siguiente === "DESPACHADO" || siguiente === "ENTREGADO") {
    const referencia = String(despacho.siesaDocReferencia ?? despacho.siesaDocRowId);
    const tipoEvento = siguiente === "DESPACHADO" ? "DESPACHO_EN_CAMINO" : "DESPACHO_ENTREGADO";
    const { titulo, mensaje } = await resolverPlantillaNotificacion(
      req.user!.tenantId,
      tipoEvento,
      { cliente: despacho.clienteNombre, referencia, estado: siguiente },
      {
        titulo: siguiente === "DESPACHADO" ? "Despacho en camino" : "Despacho entregado",
        mensaje: `El despacho de "${despacho.clienteNombre}" (${referencia}) pasó a ${siguiente}.`,
      },
    );
    await notificarPorPermiso(
      req.user!.tenantId,
      // Solo quien gestiona despachos (antes: todo el que tuviera despachos.ver).
      "despachos.gestionar",
      {
        tipo: "despacho",
        titulo,
        mensaje,
        enlace: `/despachos/${despacho.id}`,
        entidadTipo: "Despacho",
        entidadId: `${despacho.id}:${siguiente}`,
      },
      { excluirUsuarioId: req.user!.id },
    );
    await notificarCreadorDelPedido(req.user!.tenantId, despacho, req.user!.id, {
      tipo: "despacho",
      titulo,
      mensaje,
    });
  }

  return res.json(actualizado);
};

/**
 * Registra avance de preparación/despacho/entrega de una línea concreta.
 * Reglas (responsable, 2026-12-06): nunca más de lo solicitado (sí menos); un
 * despacho CANCELADO/DEVUELTO no admite cambios; uno ENTREGADO/ENTREGA_PARCIAL
 * se puede corregir pero exige motivo. Cambio + auditoría atómicos, condicionados
 * a que el despacho siga en el mismo estado.
 */
export const actualizarLineaDespacho = async (req: AuthenticatedRequest, res: Response) => {
  const despacho = await buscarDespachoDelTenant(req, req.params.id);
  if (!despacho) return res.status(404).json({ message: "Despacho no encontrado." });

  const parseo = actualizarLineaDespachoSchema.safeParse(req.body);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }

  const estado = despacho.estado as EstadoDespacho;
  if (esDespachoInmutable(estado)) {
    return res
      .status(409)
      .json({ message: `Un despacho ${estado} ya no admite cambios en sus líneas.` });
  }
  const { motivo, ...datos } = parseo.data;
  if (exigeMotivoCorreccion(estado) && !motivo) {
    return res
      .status(400)
      .json({ message: "Indica el motivo de la corrección de un despacho ya entregado." });
  }

  const linea = await prisma.despachoLinea.findFirst({
    where: { id: req.params.lineaId, despachoId: despacho.id },
  });
  if (!linea) return res.status(404).json({ message: "Línea no encontrada en este despacho." });

  const aNumero = (v: unknown) => (v == null ? null : Number(v));
  const cambiosCantidad = {
    ...(datos.cantidadPreparada !== undefined && { cantidadPreparada: datos.cantidadPreparada }),
    ...(datos.cantidadDespachada !== undefined && { cantidadDespachada: datos.cantidadDespachada }),
    ...(datos.cantidadEntregada !== undefined && { cantidadEntregada: datos.cantidadEntregada }),
  };
  const errorTope = validarTopesLinea(
    {
      cantidadSolicitada: Number(linea.cantidadSolicitada),
      cantidadPreparada: aNumero(linea.cantidadPreparada),
      cantidadDespachada: aNumero(linea.cantidadDespachada),
      cantidadEntregada: aNumero(linea.cantidadEntregada),
    },
    cambiosCantidad,
  );
  if (errorTope) return res.status(400).json({ message: errorTope });

  const antes = {
    cantidadPreparada: aNumero(linea.cantidadPreparada),
    cantidadDespachada: aNumero(linea.cantidadDespachada),
    cantidadEntregada: aNumero(linea.cantidadEntregada),
    observacion: linea.observacion,
  };

  const actualizada = await prisma.$transaction(async (tx) => {
    const { count } = await tx.despachoLinea.updateMany({
      where: {
        id: linea.id,
        despachoId: despacho.id,
        despacho: { tenantId: req.user!.tenantId, estado },
      },
      data: datos,
    });
    if (count === 0) return null;
    await tx.auditoria.create({
      data: {
        tenantId: req.user!.tenantId,
        usuarioId: req.user!.id,
        accion: exigeMotivoCorreccion(estado) ? "LINEA_CORREGIDA" : "LINEA_ACTUALIZADA",
        detalle:
          motivo ??
          `Línea "${linea.descripcion ?? linea.referencia ?? linea.itemRowId}" actualizada.`,
        entidadTipo: "Despacho",
        entidadId: despacho.id,
        datosAnteriores: JSON.stringify({ lineaId: linea.id, ...antes }),
        datosNuevos: JSON.stringify({ lineaId: linea.id, ...datos }),
      },
    });
    return tx.despachoLinea.findFirst({ where: { id: linea.id } });
  });
  if (!actualizada) {
    return res
      .status(409)
      .json({ message: "El despacho cambió de estado mientras se procesaba. Recárgalo." });
  }

  return res.json(actualizada);
};

/** Corrige el encabezado (dirección, contacto, fecha estimada, vehículo, conductor). */
export const actualizarDespacho = async (req: AuthenticatedRequest, res: Response) => {
  const despacho = await buscarDespachoDelTenant(req, req.params.id);
  if (!despacho) return res.status(404).json({ message: "Despacho no encontrado." });

  const parseo = actualizarDespachoSchema.safeParse(req.body);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }

  const estado = despacho.estado as EstadoDespacho;
  if (esDespachoInmutable(estado)) {
    return res.status(409).json({ message: `Un despacho ${estado} ya no admite cambios.` });
  }
  const { motivo, ...datos } = parseo.data;
  if (Object.keys(datos).length === 0) {
    return res.status(400).json({ message: "No hay campos para actualizar." });
  }
  if (exigeMotivoCorreccion(estado) && !motivo) {
    return res
      .status(400)
      .json({ message: "Indica el motivo de la corrección de un despacho ya entregado." });
  }

  const anterior = despacho as unknown as Record<string, unknown>;
  const antes: Record<string, unknown> = {};
  for (const clave of Object.keys(datos)) antes[clave] = anterior[clave];

  const actualizado = await prisma.$transaction(async (tx) => {
    const { count } = await tx.despacho.updateMany({
      where: { id: despacho.id, tenantId: req.user!.tenantId, estado },
      data: datos,
    });
    if (count === 0) return null;
    await tx.auditoria.create({
      data: {
        tenantId: req.user!.tenantId,
        usuarioId: req.user!.id,
        accion: "ENCABEZADO_ACTUALIZADO",
        detalle: motivo ?? `Datos del despacho actualizados (${Object.keys(datos).join(", ")}).`,
        entidadTipo: "Despacho",
        entidadId: despacho.id,
        datosAnteriores: JSON.stringify(antes),
        datosNuevos: JSON.stringify(datos),
      },
    });
    return tx.despacho.findFirst({ where: { id: despacho.id } });
  });
  if (!actualizado) {
    return res
      .status(409)
      .json({ message: "El despacho cambió de estado mientras se procesaba. Recárgalo." });
  }
  return res.json(actualizado);
};

/**
 * Elimina un despacho del tenant (decisión del responsable, 2026-12-06). Exige
 * motivo. El historial de auditoría del despacho NO se borra: se agrega el evento
 * DESPACHO_ELIMINADO con un resumen (cabecera, nº de líneas y novedades) y, en la
 * misma transacción, se borran el despacho y — en cascada — sus líneas y novedades.
 * Libera el documento de origen para volver a crear un despacho de él.
 */
export const eliminarDespacho = async (req: AuthenticatedRequest, res: Response) => {
  const despacho = await buscarDespachoDelTenant(req, req.params.id);
  if (!despacho) return res.status(404).json({ message: "Despacho no encontrado." });

  const parseo = eliminarDespachoSchema.safeParse(req.body ?? {});
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }

  const eliminado = await prisma.$transaction(async (tx) => {
    const [lineas, novedades] = await Promise.all([
      tx.despachoLinea.count({ where: { despachoId: despacho.id } }),
      tx.despachoNovedad.count({ where: { despachoId: despacho.id } }),
    ]);
    const { count } = await tx.despacho.deleteMany({
      where: { id: despacho.id, tenantId: req.user!.tenantId },
    });
    if (count === 0) return false;
    await tx.auditoria.create({
      data: {
        tenantId: req.user!.tenantId,
        usuarioId: req.user!.id,
        accion: "DESPACHO_ELIMINADO",
        detalle: parseo.data.motivo,
        entidadTipo: "Despacho",
        entidadId: despacho.id,
        datosAnteriores: JSON.stringify({
          estado: despacho.estado,
          origenTipo: despacho.origenTipo,
          siesaDocRowId: despacho.siesaDocRowId,
          siesaDocReferencia: despacho.siesaDocReferencia,
          clienteNombre: despacho.clienteNombre,
          pedidoComercialId: despacho.pedidoComercialId,
          valorPedido: Number(despacho.valorPedido),
          lineas,
          novedades,
        }),
      },
    });
    return true;
  });
  if (!eliminado) return res.status(404).json({ message: "Despacho no encontrado." });
  return res.json({ message: "Despacho eliminado." });
};

/**
 * Crea un despacho desde una REMISIÓN de Siesa de un pedido comercial vinculado
 * (la remisión es la salida física de la mercancía, normalmente antes de
 * facturar); el despacho nace DESPACHADO. El pedido es del tenant (404 si no), la remisión debe pertenecer a
 * su PDV y a la compañía del tenant, y no puede estar anulada. Cliente y valor
 * salen del pedido; las líneas, de la remisión (snapshot).
 */
export const crearDespachoDesdeRemision = async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const parseo = crearDespachoDesdeRemisionSchema.safeParse(req.body);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }
  const datos = parseo.data;

  const pedido = await prisma.pedidoComercial.findFirst({
    where: { id: datos.pedidoId, tenantId },
    include: { items: true },
  });
  if (!pedido) return res.status(404).json({ message: "Pedido no encontrado." });
  if (pedido.estado === "ANULADO") {
    return res.status(409).json({ message: "Un pedido anulado no puede originar un despacho." });
  }
  if (pedido.erpRowId === null) {
    return res.status(400).json({ message: "El pedido aún no está vinculado a Siesa." });
  }

  const siesaCiaId = await resolverCiaSiesa(tenantId);
  if (!siesaCiaId) {
    return res
      .status(400)
      .json({ message: "Este tenant no tiene una compañía de Siesa (siesaCiaId) configurada." });
  }

  let remision;
  try {
    remision = await leerRemisionDePdv(siesaCiaId, pedido.erpRowId, datos.remisionRowId);
  } catch (error) {
    console.error("Error al leer la remisión desde Siesa:", error);
    return res.status(502).json({
      message: "No fue posible conectar con Siesa en este momento. Intenta de nuevo más tarde.",
    });
  }
  if (!remision) {
    return res.status(404).json({ message: "La remisión no pertenece a este pedido." });
  }
  if (remision.anulada) {
    return res.status(409).json({ message: "La remisión está anulada." });
  }
  if (remision.lineas.length === 0) {
    return res.status(400).json({ message: "La remisión no tiene líneas de producto." });
  }

  const mensajeYaExiste = `Ya existe un despacho para la remisión ${remision.numero ?? remision.remisionRowId}.`;
  const yaExiste = await req.tenantPrisma!.despacho.findFirst({
    where: { origenTipo: "REMISION", siesaDocRowId: remision.remisionRowId },
  });
  if (yaExiste) return res.status(409).json({ message: mensajeYaExiste });

  let despacho;
  try {
    despacho = await crearDespachoDeRemision(
      tenantId,
      pedido,
      remision,
      { id: req.user!.id, nombre: req.user!.nombre, auditoriaUsuarioId: req.user!.id },
      datos,
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json({ message: mensajeYaExiste });
    }
    console.error("Error al crear el despacho desde la remisión:", error);
    return res.status(500).json({ message: "No fue posible crear el despacho." });
  }
  return res.status(201).json(despacho);
};

/**
 * Clave canónica del motivo de novedad según el catálogo MOTIVO_NOVEDAD_DESPACHO
 * del tenant (acepta también los alias heredados, p. ej. "PRODUCTO_FALTANTE"
 * → "FALTANTE"). Si el catálogo no tiene NINGÚN valor para el tenant (base que
 * aún no corrió el seed) se conserva el conjunto histórico fijo, para no
 * bloquear el registro de novedades por una migración pendiente.
 */
async function resolverTipoNovedad(tenantId: string, valor: string): Promise<string | null> {
  const canonica = await resolverClaveCatalogo(tenantId, "MOTIVO_NOVEDAD_DESPACHO", valor);
  if (canonica) return canonica;
  const vigentes = await obtenerClavesActivasCatalogo(tenantId, "MOTIVO_NOVEDAD_DESPACHO");
  if (vigentes.size === 0 && (TIPOS_NOVEDAD as readonly string[]).includes(valor)) return valor;
  return null;
}

/** Registra una novedad — no cambia el estado automáticamente (ver lib/despachos.ts). */
export const crearNovedad = async (req: AuthenticatedRequest, res: Response) => {
  const despacho = await buscarDespachoDelTenant(req, req.params.id);
  if (!despacho) return res.status(404).json({ message: "Despacho no encontrado." });

  const parseo = crearNovedadSchema.safeParse(req.body);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }

  const tipoNovedad = await resolverTipoNovedad(req.user!.tenantId, parseo.data.tipo);
  if (!tipoNovedad) {
    return res.status(400).json({ message: "El tipo de novedad no es válido." });
  }

  // Novedad + auditoría atómicas: no queda una novedad sin rastro ni un reintento
  // la duplica tras un 500 de la auditoría.
  const novedad = await prisma.$transaction(async (tx) => {
    const creada = await tx.despachoNovedad.create({
      data: {
        despachoId: despacho.id,
        tipo: tipoNovedad,
        descripcion: parseo.data.descripcion,
        usuarioId: req.user!.id,
        usuario: req.user!.nombre,
      },
    });
    await tx.auditoria.create({
      data: {
        tenantId: req.user!.tenantId,
        usuarioId: req.user!.id,
        accion: "NOVEDAD_REGISTRADA",
        detalle: `${tipoNovedad}: ${parseo.data.descripcion}`,
        entidadTipo: "Despacho",
        entidadId: despacho.id,
      },
    });
    return creada;
  });

  {
    const { titulo, mensaje } = await resolverPlantillaNotificacion(
      req.user!.tenantId,
      "DESPACHO_NOVEDAD_REGISTRADA",
      {
        cliente: despacho.clienteNombre,
        tipoNovedad,
        descripcion: parseo.data.descripcion,
      },
      {
        titulo: "Novedad en despacho",
        mensaje: `${despacho.clienteNombre}: ${tipoNovedad} — ${parseo.data.descripcion}`,
      },
    );
    await notificarPorPermiso(
      req.user!.tenantId,
      "despachos.gestionar",
      {
        tipo: "despacho_novedad",
        titulo,
        mensaje,
        enlace: `/despachos/${despacho.id}`,
      },
      { excluirUsuarioId: req.user!.id },
    );
    await notificarCreadorDelPedido(req.user!.tenantId, despacho, req.user!.id, {
      tipo: "despacho_novedad",
      titulo,
      mensaje,
    });
  }

  return res.status(201).json(novedad);
};

/** Marca una novedad como resuelta. */
export const resolverNovedad = async (req: AuthenticatedRequest, res: Response) => {
  const despacho = await buscarDespachoDelTenant(req, req.params.id);
  if (!despacho) return res.status(404).json({ message: "Despacho no encontrado." });

  const parseo = resolverNovedadSchema.safeParse(req.body);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }

  const novedad = await prisma.despachoNovedad.findFirst({
    where: { id: req.params.novedadId, despachoId: despacho.id },
  });
  if (!novedad) return res.status(404).json({ message: "Novedad no encontrada en este despacho." });
  if (novedad.estado === "RESUELTA") {
    return res.status(400).json({ message: "Esta novedad ya está resuelta." });
  }

  // Resolver es condicional (solo si sigue sin resolver) y atómico con su
  // auditoría: dos resoluciones simultáneas dejan UNA sola.
  const actualizada = await prisma.$transaction(async (tx) => {
    const { count } = await tx.despachoNovedad.updateMany({
      where: { id: novedad.id, despachoId: despacho.id, estado: { not: "RESUELTA" } },
      data: {
        estado: "RESUELTA",
        resueltaPorId: req.user!.id,
        resueltaPor: req.user!.nombre,
        fechaResolucion: new Date(),
        observacionResolucion: parseo.data.observacionResolucion ?? null,
      },
    });
    if (count === 0) return null;
    await tx.auditoria.create({
      data: {
        tenantId: req.user!.tenantId,
        usuarioId: req.user!.id,
        accion: "NOVEDAD_RESUELTA",
        detalle:
          parseo.data.observacionResolucion ?? `Novedad "${novedad.tipo}" marcada como resuelta.`,
        entidadTipo: "Despacho",
        entidadId: despacho.id,
        datosAnteriores: JSON.stringify({ novedadId: novedad.id, estado: novedad.estado }),
        datosNuevos: JSON.stringify({ novedadId: novedad.id, estado: "RESUELTA" }),
      },
    });
    return tx.despachoNovedad.findFirst({ where: { id: novedad.id } });
  });
  if (!actualizada) {
    return res.status(409).json({ message: "Esta novedad ya está resuelta." });
  }

  return res.json(actualizada);
};

/**
 * Sincroniza al instante los despachos de UN pedido con las remisiones de Siesa
 * (la misma lógica que el job automático). Idempotente y acotada al tenant; el
 * efecto es un espejo de Siesa, por eso basta `despachos.ver`.
 */
export const sincronizarDespachosPedido = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const resultado = await sincronizarDespachosDePedido(req.user!.tenantId, req.params.pedidoId);
    if (!resultado) return res.status(404).json({ message: "Pedido no encontrado." });
    return res.json(resultado);
  } catch (error) {
    console.error("Error al sincronizar los despachos del pedido:", error);
    return res.status(502).json({
      message: "No fue posible conectar con Siesa en este momento. Intenta de nuevo más tarde.",
    });
  }
};
