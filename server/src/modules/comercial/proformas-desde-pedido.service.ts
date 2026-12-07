import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { resolverCiaSiesa } from "../../lib/siesa-tenant";
import { ESTADO_PROFORMA } from "../proformas/proformas-estados";
import {
  avanzarContadorProforma,
  siguienteNumeroProforma,
} from "../proformas/proformas-consecutivo";
import { leerConfiguracionRetencionSiesa, leerCotizacionOrigenPdv } from "./pedidos-siesa.service";
import { leerLineasPdv } from "./pedidos-estado-unoee.service";
import {
  calcularRetencionesSiesa,
  cantidadesAFacturar,
  cantidadesRemisionadas,
} from "./pedidos-proforma";
import { RETENCIONES_DEFECTO } from "../proformas/proformas.controller";

const MAX_INTENTOS_CONSECUTIVO = 5;

class PedidoYaTieneProformaError extends Error {}

function esViolacionUnicidadProforma(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002" &&
    error.meta?.modelName === "Proforma"
  );
}

/** `id` null = proceso del sistema (proforma automática): no hay usuario que referenciar. */
export interface ActorProforma {
  id: string | null;
  nombre: string;
}

/** Resultado tipado (sin HTTP): el controller lo traduce a códigos; el job, a su propio registro. */
export type ResultadoProformaDesdePedido =
  | { ok: true; id: string; numero: number }
  | {
      ok: false;
      codigo:
        | "PEDIDO_NO_ENCONTRADO"
        | "YA_TIENE_PROFORMA"
        | "PEDIDO_ANULADO"
        | "SIN_COMPANIA_SIESA"
        | "SIESA_NO_DISPONIBLE"
        | "LINEAS_NO_COINCIDEN"
        | "SIN_CANTIDADES";
      mensaje: string;
    };

/**
 * Crea la proforma de un pedido que no tiene (p. ej. uno sincronizado desde el CRM) con sus
 * datos e ítems, en estado PEDIDO_CREADO, y la vincula al pedido. Si el pedido está vinculado
 * a Siesa se toma de allí el número de cotización del CRM; si Siesa no responde no se crea
 * nada. Sirve tanto al endpoint como a la proforma automática: mismas reglas, sin duplicarlas.
 */
export async function crearProformaDesdePedidoServicio(
  tenantId: string,
  pedidoId: string,
  actor: ActorProforma,
): Promise<ResultadoProformaDesdePedido> {
  const fallo = (
    codigo: Extract<ResultadoProformaDesdePedido, { ok: false }>["codigo"],
    mensaje: string,
  ): ResultadoProformaDesdePedido => ({ ok: false, codigo, mensaje });

  const pedido = await prisma.pedidoComercial.findFirst({
    where: { id: pedidoId, tenantId },
    include: { items: { orderBy: { orden: "asc" } } },
  });
  if (!pedido) return fallo("PEDIDO_NO_ENCONTRADO", "Pedido no encontrado.");
  if (pedido.proformaId) return fallo("YA_TIENE_PROFORMA", "Este pedido ya tiene una proforma.");
  // Decisión del responsable (2026-12-04): un pedido ANULADO no genera proforma.
  if (pedido.estado === "ANULADO") {
    return fallo("PEDIDO_ANULADO", "Un pedido anulado no puede generar una proforma.");
  }

  const ciaId = await resolverCiaSiesa(tenantId);
  if (!ciaId) {
    return fallo(
      "SIN_COMPANIA_SIESA",
      "Este tenant no tiene una compañía de Siesa (siesaCiaId) configurada.",
    );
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
    return fallo(
      "SIESA_NO_DISPONIBLE",
      "No fue posible conectar con Siesa en este momento. Intenta de nuevo más tarde.",
    );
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
    return fallo(
      "LINEAS_NO_COINCIDEN",
      "Las líneas del pedido no coinciden con las de Siesa. Revísalo antes de crear la proforma.",
    );
  }
  const cantidades = cantidadesAFacturar(
    pedido.items.map((it) => Number(it.cantidad)),
    remisionadas,
  );
  const itemsProforma = pedido.items
    .map((it, i) => ({ it, cantidad: cantidades[i] }))
    .filter((x) => x.cantidad > 0);
  if (itemsProforma.length === 0) {
    return fallo("SIN_CANTIDADES", "El pedido no tiene cantidades para facturar.");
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
          creadoPorId: actor.id,
          creadoPorNombre: actor.nombre,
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
          usuarioId: actor.id,
          accion: "PROFORMA_CREADA_DESDE_PEDIDO",
          detalle: `${actor.nombre} creó la proforma ${proforma.numero} desde el pedido.`,
          entidadTipo: "Proforma",
          entidadId: proforma.id,
        },
      });
      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: actor.id,
          accion: "PEDIDO_COMERCIAL_PROFORMA_VINCULADA",
          detalle: `${actor.nombre} vinculó el pedido con la proforma ${proforma.numero}.`,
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
        if (intento < MAX_INTENTOS_CONSECUTIVO && esViolacionUnicidadProforma(error)) {
          continue;
        }
        throw error;
      }
    }
    return { ok: true, id: creada.id, numero: creada.numero };
  } catch (error) {
    if (error instanceof PedidoYaTieneProformaError) {
      return fallo("YA_TIENE_PROFORMA", "Este pedido ya tiene una proforma.");
    }
    throw error;
  }
}
