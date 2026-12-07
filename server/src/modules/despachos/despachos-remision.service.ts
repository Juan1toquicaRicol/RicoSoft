import { prisma } from "../../config/prisma";
import type { RemisionOrigen } from "./despachos-origen.service";

/** Actor de las acciones automáticas (sincronización con Siesa): no es un usuario real. */
export const SISTEMA_ID = "00000000-0000-0000-0000-000000000000";
export const SISTEMA_NOMBRE = "Sistema (sincronización con Siesa)";

export interface ActorDespacho {
  /** responsableId del despacho (UNIQUEIDENTIFIER, sin FK). */
  id: string;
  nombre: string;
  /** Usuario de la auditoría: null para acciones del sistema. */
  auditoriaUsuarioId: string | null;
}

export interface PedidoParaDespacho {
  id: string;
  numero: number;
  clienteNombre: string;
  clienteNit: string | null;
  items: { cantidad: unknown; precioUnitario: unknown; descuentoPct: unknown }[];
}

export interface DatosEntrega {
  direccionEntrega?: string | null;
  contactoEntrega?: string | null;
  telefonoContacto?: string | null;
  bodegaRowId?: number | null;
  bodegaNombre?: string | null;
  fechaEntregaEstimada?: Date | null;
}

/**
 * Crea (despacho + líneas + auditoría, en UNA transacción) el despacho de una
 * REMISIÓN de un pedido: nace DESPACHADO, con lo remisionado como preparado y
 * despachado. Lanza P2002 si ya existe un despacho de esa remisión en el tenant
 * (el llamador decide: 409 manual, o ignorar en la sincronización automática).
 */
export async function crearDespachoDeRemision(
  tenantId: string,
  pedido: PedidoParaDespacho,
  remision: RemisionOrigen,
  actor: ActorDespacho,
  entrega: DatosEntrega = {},
) {
  // Valor del pedido (neto sin IVA, como el neto de una factura de venta).
  const valorPedido = pedido.items.reduce(
    (acc, i) =>
      acc + Number(i.cantidad) * Number(i.precioUnitario) * (1 - Number(i.descuentoPct) / 100),
    0,
  );
  const numeroRemision = remision.numero ?? remision.remisionRowId;

  return prisma.$transaction(async (tx) => {
    const creado = await tx.despacho.create({
      data: {
        tenantId,
        origenTipo: "REMISION",
        // La remisión es la salida de la mercancía: el despacho nace ya DESPACHADO
        // (decisión del responsable, 2026-12-06) y sigue EN_TRANSITO -> ENTREGADO.
        estado: "DESPACHADO",
        fechaDespacho: new Date(),
        pedidoComercialId: pedido.id,
        siesaDocRowId: remision.remisionRowId,
        siesaDocReferencia: remision.numero,
        clienteNombre: pedido.clienteNombre,
        clienteNit: pedido.clienteNit,
        direccionEntrega: entrega.direccionEntrega ?? null,
        contactoEntrega: entrega.contactoEntrega ?? null,
        telefonoContacto: entrega.telefonoContacto ?? null,
        bodegaRowId: entrega.bodegaRowId ?? null,
        bodegaNombre: entrega.bodegaNombre ?? null,
        valorPedido: Math.round(valorPedido * 100) / 100,
        fechaEntregaEstimada: entrega.fechaEntregaEstimada ?? null,
        responsableId: actor.id,
        responsable: actor.nombre,
        lineas: {
          create: remision.lineas.map((l) => ({
            itemRowId: l.itemRowId,
            descripcion: l.descripcion,
            referencia: l.referencia,
            cantidadSolicitada: l.cantidad,
            // Lo remisionado es lo que salió físicamente.
            cantidadPreparada: l.cantidad,
            cantidadDespachada: l.cantidad,
          })),
        },
      },
      include: { _count: { select: { lineas: true } } },
    });
    await tx.auditoria.create({
      data: {
        tenantId,
        usuarioId: actor.auditoriaUsuarioId,
        accion: "PEDIDO_RECIBIDO",
        detalle: `Despacho creado desde la remisión ${numeroRemision} del pedido ${pedido.numero} (${pedido.clienteNombre}).`,
        entidadTipo: "Despacho",
        entidadId: creado.id,
        datosNuevos: JSON.stringify({ estado: "RECIBIDO", pedidoId: pedido.id }),
      },
    });
    await tx.auditoria.create({
      data: {
        tenantId,
        usuarioId: actor.auditoriaUsuarioId,
        accion: "ESTADO_DESPACHADO",
        detalle: "La remisión de Siesa indica que la mercancía salió.",
        entidadTipo: "Despacho",
        entidadId: creado.id,
        datosAnteriores: JSON.stringify({ estado: "RECIBIDO" }),
        datosNuevos: JSON.stringify({ estado: "DESPACHADO" }),
      },
    });
    return creado;
  });
}
