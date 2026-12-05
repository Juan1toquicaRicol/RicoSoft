import { Response } from "express";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";
import { prisma } from "../../config/prisma";
import { PERMISOS_SISTEMA } from "../../lib/permissions";
import { listarDocumentosSchema, sugerenciasDocumentosSchema } from "./comercial.schemas";
import { sugerirPorSimilitud } from "../../lib/similitud-texto";
import { compararPorConsecutivoErpDesc } from "./documentos-orden";
import { formatearNumeroCotizacion } from "./cotizaciones.controller";
import {
  estadoMostradoPedido,
  obtenerCompromisoInventarioPedidos,
  type CompromisoInventarioPedidoDto,
} from "./pedidos-compromiso.service";
import { sincronizarPedidosSiesaAutomatico } from "./pedidos-siesa.service";

type DocumentoBandeja = {
  tipo: "cotizacion" | "proforma" | "pedido";
  id: string;
  numero: string;
  cliente: string;
  fecha: Date;
  estado: string;
  valor: number;
  documentoRelacionado: string | null;
  erp: string | null;
  /** Solo pedidos: cliente de RicoSoft (enlace a su cartera). */
  clienteRowId?: number;
  /** Solo pedidos: NIT del cliente (búsqueda en la pantalla de Cartera). */
  clienteNit?: string | null;
  /** Solo pedidos con incluirCompromiso=true. */
  compromiso?: CompromisoInventarioPedidoDto | null;
};

/** Un "hasta" de solo día (00:00:00.000 UTC) cubre hasta el final de ese día. */
function finDeDiaSiEsSoloDia(fecha: Date): Date {
  return fecha.getTime() % (24 * 60 * 60 * 1000) === 0
    ? new Date(fecha.getTime() + 24 * 60 * 60 * 1000 - 1)
    : fecha;
}

/** GET /comercial/documentos — bandeja agregada de Cotizaciones/Proformas/
 * Pedidos comerciales, paginada SIEMPRE (sección 14 del encargo: nunca
 * findMany sin paginación sobre tablas comerciales). tenantId sale SOLO de
 * req.user — nunca del query. La paginación se aplica por tipo en la
 * consulta a BD y se recorta/ordena en memoria al combinar — con volúmenes
 * moderados por tenant esto es aceptable; si el volumen crece, cada tipo ya
 * tiene su propio endpoint paginado real (listarCotizaciones/listarPedidos/
 * listarProformas) para consultas más grandes. */
export const listarDocumentosComerciales = async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const parseo = listarDocumentosSchema.safeParse(req.query);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }
  const {
    tipo,
    estado,
    clienteRowId,
    vendedorNombre,
    desde,
    hasta,
    search,
    cliente,
    estadoPedido,
    proformaNumero,
    valorMin,
    valorMax,
    incluirCompromiso,
    page,
    pageSize,
  } = parseo.data;

  const filtroFecha =
    desde || hasta
      ? {
          gte: desde ?? undefined,
          // "hasta" llega como día (medianoche UTC): se incluye el día COMPLETO.
          lte: hasta ? finDeDiaSiEsSoloDia(hasta) : undefined,
        }
      : undefined;

  const documentos: DocumentoBandeja[] = [];

  // Cada tipo de documento se agrega solo si el usuario tiene el VER de su
  // propia sección — el permiso de entrada a este endpoint (requireAnyPermission
  // en comercial.routes.ts) solo garantiza acceso a AL MENOS una sección, no a
  // las tres. Sin este filtro, alguien con únicamente pedidos_comerciales.ver
  // vería también las cotizaciones y proformas de todo el tenant.
  const puede = (permiso: string) => req.user!.isSuperadmin || req.user!.permisos.includes(permiso);
  const puedeVerCotizaciones = puede(PERMISOS_SISTEMA.COTIZACIONES_VER);
  const puedeVerProformas = puede(PERMISOS_SISTEMA.PROFORMAS_VER);
  const puedeVerPedidos = puede(PERMISOS_SISTEMA.PEDIDOS_COMERCIALES_VER);

  if ((tipo === "todos" || tipo === "cotizacion") && puedeVerCotizaciones) {
    const cotizaciones = await prisma.cotizacion.findMany({
      where: {
        tenantId,
        ...(estado ? { estado } : {}),
        ...(clienteRowId !== undefined ? { clienteRowId } : {}),
        ...(vendedorNombre ? { vendedorNombre: { contains: vendedorNombre } } : {}),
        ...(cliente ? { clienteNombre: { contains: cliente } } : {}),
        ...(filtroFecha ? { fecha: filtroFecha } : {}),
        ...(search
          ? { OR: [{ clienteNombre: { contains: search } }, { erpNumero: { contains: search } }] }
          : {}),
      },
      include: { items: true },
      orderBy: { fecha: "desc" },
      take: 500,
    });
    for (const c of cotizaciones) {
      const valor = c.items.reduce(
        (acc, it) => acc + Number(it.cantidad) * Number(it.precioUnitario),
        0,
      );
      documentos.push({
        tipo: "cotizacion",
        id: c.id,
        numero: formatearNumeroCotizacion(c.numero),
        cliente: c.clienteNombre,
        fecha: c.fecha,
        estado: c.estado,
        valor,
        documentoRelacionado: null,
        erp: c.erpNumero,
      });
    }
  }

  if ((tipo === "todos" || tipo === "proforma") && puedeVerProformas) {
    const proformas = await prisma.proforma.findMany({
      where: {
        tenantId,
        ...(estado ? { estado } : {}),
        ...(clienteRowId !== undefined ? { clienteRowId } : {}),
        ...(vendedorNombre ? { vendedorNombre: { contains: vendedorNombre } } : {}),
        ...(cliente ? { clienteNombre: { contains: cliente } } : {}),
        ...(filtroFecha ? { createdAt: filtroFecha } : {}),
        ...(search
          ? {
              OR: [
                { clienteNombre: { contains: search } },
                { erpDocumentoNumero: { contains: search } },
              ],
            }
          : {}),
      },
      include: { items: true },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    for (const p of proformas) {
      const valor = p.items.reduce(
        (acc, it) => acc + Number(it.cantidad) * Number(it.precioUnitario),
        0,
      );
      documentos.push({
        tipo: "proforma",
        id: p.id,
        numero: String(p.numero),
        cliente: p.clienteNombre,
        fecha: p.createdAt,
        estado: p.estado,
        valor,
        documentoRelacionado: p.cotizacionNumero,
        erp: p.erpDocumentoNumero,
      });
    }
  }

  if ((tipo === "todos" || tipo === "pedido") && puedeVerPedidos) {
    // Los pedidos de Siesa entran solos al abrir la bandeja (sin pulsar "Sincronizar").
    if (tipo === "pedido") {
      await sincronizarPedidosSiesaAutomatico(tenantId, {
        id: req.user!.id,
        nombre: req.user!.nombre,
      });
    }
    const pedidos = await prisma.pedidoComercial.findMany({
      where: {
        tenantId,
        ...(proformaNumero !== undefined ? { proforma: { is: { numero: proformaNumero } } } : {}),
        ...(estado ? { estado } : {}),
        ...(clienteRowId !== undefined ? { clienteRowId } : {}),
        ...(vendedorNombre ? { vendedorNombre: { contains: vendedorNombre } } : {}),
        ...(cliente ? { clienteNombre: { contains: cliente } } : {}),
        ...(filtroFecha ? { fecha: filtroFecha } : {}),
        ...(search
          ? { OR: [{ clienteNombre: { contains: search } }, { erpNumero: { contains: search } }] }
          : {}),
      },
      include: { items: true, proforma: { select: { numero: true } } },
      orderBy: { fecha: "desc" },
      take: 500,
    });
    for (const p of pedidos) {
      const valor = p.items.reduce(
        (acc, it) => acc + Number(it.cantidad) * Number(it.precioUnitario),
        0,
      );
      documentos.push({
        tipo: "pedido",
        id: p.id,
        // El consecutivo interno PC-xxxxx no se muestra: el pedido se identifica por su número del CRM.
        numero: p.erpNumero ?? "—",
        cliente: p.clienteNombre,
        clienteRowId: p.clienteRowId,
        clienteNit: p.clienteNit,
        fecha: p.fecha,
        estado: p.estado,
        valor,
        documentoRelacionado: p.proforma ? String(p.proforma.numero) : null,
        erp: p.erpNumero,
      });
    }
  }

  // Rango de valor: el valor sale de los ítems, así que se filtra en memoria.
  let candidatos =
    valorMin !== undefined || valorMax !== undefined
      ? documentos.filter(
          (d) =>
            (valorMin === undefined || d.valor >= valorMin) &&
            (valorMax === undefined || d.valor <= valorMax),
        )
      : documentos;

  // Estado de Siesa por pedido. Para filtrar por el estado VISIBLE hay que consultarlo
  // para todos los candidatos (en lotes de 500, sin N+1); si no, solo los de la página.
  let compromisoDisponible = true;
  let compromisoPorId: Map<string, CompromisoInventarioPedidoDto> | null = null;
  const consultarCompromiso = async (ids: string[]) => {
    if (ids.length === 0) return new Map<string, CompromisoInventarioPedidoDto>();
    try {
      const dtos = await obtenerCompromisoInventarioPedidos(tenantId, ids);
      return new Map(dtos.map((d) => [d.pedidoId, d]));
    } catch (error) {
      console.error("Error enriqueciendo la bandeja de pedidos con Siesa:", error);
      compromisoDisponible = false;
      return new Map<string, CompromisoInventarioPedidoDto>();
    }
  };
  if (tipo === "pedido" && estadoPedido) {
    if (incluirCompromiso) {
      compromisoPorId = await consultarCompromiso(
        candidatos.filter((d) => d.tipo === "pedido").map((d) => d.id),
      );
    }
    const mapa = compromisoPorId;
    candidatos = candidatos.filter(
      (d) => estadoMostradoPedido(d.estado, mapa?.get(d.id)) === estadoPedido,
    );
  }

  candidatos.sort(
    tipo === "pedido"
      ? compararPorConsecutivoErpDesc
      : (a, b) => b.fecha.getTime() - a.fecha.getTime(),
  );
  const total = candidatos.length;
  const paginados = candidatos.slice((page - 1) * pageSize, (page - 1) * pageSize + pageSize);

  // Estado en Siesa de los PEDIDOS de la página, en UN lote (sin N+1). Si Siesa
  // falla, la bandeja sigue funcionando: compromisoDisponible=false.
  if (incluirCompromiso) {
    const porId =
      compromisoPorId ??
      (await consultarCompromiso(paginados.filter((d) => d.tipo === "pedido").map((d) => d.id)));
    for (const d of paginados) {
      if (d.tipo === "pedido") d.compromiso = porId.get(d.id) ?? null;
    }
  }

  return res.json({
    items: paginados,
    page,
    pageSize,
    total,
    ...(incluirCompromiso ? { compromisoDisponible } : {}),
  });
};

/** GET /comercial/documentos/sugerencias?campo=cliente|vendedor&tipo=&q= — nombres de
 * cliente o vendedor de la bandeja parecidos a lo que el usuario escribe (tolera tildes
 * y errores de digitación). Solo de las secciones que el usuario puede ver y SIEMPRE
 * del tenant de la sesión. */
export const sugerirNombresDocumentos = async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const parseo = sugerenciasDocumentosSchema.safeParse(req.query);
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }
  const { campo, tipo, q } = parseo.data;

  const puede = (permiso: string) => req.user!.isSuperadmin || req.user!.permisos.includes(permiso);
  const nombres: string[] = [];

  if ((tipo === "todos" || tipo === "proforma") && puede(PERMISOS_SISTEMA.PROFORMAS_VER)) {
    if (campo === "cliente") {
      const filas = await prisma.proforma.groupBy({ by: ["clienteNombre"], where: { tenantId } });
      for (const f of filas) nombres.push(f.clienteNombre);
    } else {
      const filas = await prisma.proforma.groupBy({
        by: ["vendedorNombre"],
        where: { tenantId, vendedorNombre: { not: null } },
      });
      for (const f of filas) if (f.vendedorNombre) nombres.push(f.vendedorNombre);
    }
  }

  if ((tipo === "todos" || tipo === "pedido") && puede(PERMISOS_SISTEMA.PEDIDOS_COMERCIALES_VER)) {
    if (campo === "cliente") {
      const filas = await prisma.pedidoComercial.groupBy({
        by: ["clienteNombre"],
        where: { tenantId },
      });
      for (const f of filas) nombres.push(f.clienteNombre);
    } else {
      const filas = await prisma.pedidoComercial.groupBy({
        by: ["vendedorNombre"],
        where: { tenantId, vendedorNombre: { not: null } },
      });
      for (const f of filas) if (f.vendedorNombre) nombres.push(f.vendedorNombre);
    }
  }

  return res.json({
    sugerencias: sugerirPorSimilitud(
      q,
      nombres.map((n) => n.trim()),
    ),
  });
};
