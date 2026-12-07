import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { ESTADOS_ANTES_DE_SALIDA, ESTADOS_EN_RUTA, type EstadoDespacho } from "../../lib/despachos";
import { crearNotificacion, notificarPorPermiso } from "../../lib/notificaciones";
import { resolverCiaSiesa } from "../../lib/siesa-tenant";
import {
  leerRemisionDePdv,
  leerRemisionesDePdvs,
  type RemisionDePdv,
} from "./despachos-origen.service";
import {
  crearDespachoDeRemision,
  SISTEMA_ID,
  SISTEMA_NOMBRE,
  type ActorDespacho,
  type PedidoParaDespacho,
} from "./despachos-remision.service";

/**
 * Sincronización AUTOMÁTICA de despachos desde Siesa (solo lectura): cada
 * remisión nueva de un pedido vinculado genera su despacho DESPACHADO; un pedido
 * anulado cancela los despachos que aún no salieron (y avisa con una novedad de los
 * que ya van en ruta); una remisión anulada en Siesa avisa con una novedad.
 * Entregar sigue siendo manual (Siesa no conoce la entrega). Idempotente: la
 * unicidad (tenantId, origenTipo, siesaDocRowId) hace inofensivo reintentar o
 * correr en dos procesos a la vez. Todo acotado al tenant y a su siesaCiaId.
 */

const ACTOR_SISTEMA: ActorDespacho = {
  id: SISTEMA_ID,
  nombre: SISTEMA_NOMBRE,
  auditoriaUsuarioId: null,
};

/** Pedidos más antiguos que esto no se revisan en cada ciclo del job. */
const VENTANA_PEDIDOS_DIAS = 120;

export interface ResultadoSincronizacion {
  creados: number;
  cancelados: number;
  novedades: number;
}

const vacio = (): ResultadoSincronizacion => ({ creados: 0, cancelados: 0, novedades: 0 });
const sumar = (a: ResultadoSincronizacion, b: ResultadoSincronizacion) => {
  a.creados += b.creados;
  a.cancelados += b.cancelados;
  a.novedades += b.novedades;
};

type PedidoSync = PedidoParaDespacho & {
  estado: string;
  erpRowId: number | null;
  creadoPorId: string | null;
};
type DespachoSync = {
  id: string;
  estado: string;
  origenTipo: string;
  siesaDocRowId: number;
  siesaDocReferencia: string | null;
  clienteNombre: string;
};

const esViolacionUnica = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

/** Registra una novedad automática UNA sola vez (marca por texto) y deja su auditoría. */
async function novedadUnica(
  tenantId: string,
  despacho: DespachoSync,
  descripcion: string,
): Promise<boolean> {
  const yaExiste = await prisma.despachoNovedad.findFirst({
    where: { despachoId: despacho.id, descripcion },
    select: { id: true },
  });
  if (yaExiste) return false;
  await prisma.$transaction(async (tx) => {
    await tx.despachoNovedad.create({
      data: {
        despachoId: despacho.id,
        tipo: "OTRA",
        descripcion,
        usuarioId: SISTEMA_ID,
        usuario: SISTEMA_NOMBRE,
      },
    });
    await tx.auditoria.create({
      data: {
        tenantId,
        usuarioId: null,
        accion: "NOVEDAD_REGISTRADA",
        detalle: `OTRA: ${descripcion}`,
        entidadTipo: "Despacho",
        entidadId: despacho.id,
      },
    });
  });
  await notificarPorPermiso(tenantId, "despachos.gestionar", {
    tipo: "despacho_novedad",
    titulo: "Novedad en despacho",
    mensaje: `${despacho.clienteNombre}: ${descripcion}`,
    enlace: `/despachos/${despacho.id}`,
  });
  return true;
}

/** Aplica las remisiones de Siesa de UN pedido a sus despachos (crea los que faltan). */
async function aplicarRemisiones(
  tenantId: string,
  ciaId: number,
  pedido: PedidoSync,
  pdvRowId: number,
  remisiones: RemisionDePdv[],
  despachos: DespachoSync[],
): Promise<ResultadoSincronizacion> {
  const res = vacio();
  for (const rem of remisiones) {
    const existente = despachos.find(
      (d) => d.origenTipo === "REMISION" && d.siesaDocRowId === rem.remisionRowId,
    );
    if (existente) {
      const sigueVivo = !["CANCELADO", "DEVUELTO", "ENTREGADO"].includes(existente.estado);
      if (rem.anulada && sigueVivo) {
        const ref = existente.siesaDocReferencia ?? String(rem.remisionRowId);
        if (
          await novedadUnica(
            tenantId,
            existente,
            `La remisión ${ref} fue anulada en Siesa. Revisar este despacho.`,
          )
        ) {
          res.novedades += 1;
        }
      }
      continue;
    }
    if (rem.anulada) continue;

    const remision = await leerRemisionDePdv(ciaId, pdvRowId, rem.remisionRowId);
    if (!remision || remision.anulada || remision.lineas.length === 0) continue;
    try {
      const creado = await crearDespachoDeRemision(tenantId, pedido, remision, ACTOR_SISTEMA);
      res.creados += 1;
      despachos.push({
        id: creado.id,
        estado: creado.estado,
        origenTipo: creado.origenTipo,
        siesaDocRowId: creado.siesaDocRowId,
        siesaDocReferencia: creado.siesaDocReferencia,
        clienteNombre: creado.clienteNombre,
      });
      const texto = `El despacho de "${pedido.clienteNombre}" (${remision.numero ?? remision.remisionRowId}) salió: remisión generada en Siesa.`;
      // Solo se avisa a quien creó el pedido (antes también a todo el tenant
      // con despachos.ver en cada remisión: ruido). Los gestores ven el
      // despacho en su tablero; las novedades sí les llegan.
      if (pedido.creadoPorId) {
        await crearNotificacion({
          tenantId,
          usuarioId: pedido.creadoPorId,
          tipo: "despacho",
          titulo: "Tu pedido salió",
          mensaje: texto,
          enlace: `/despachos/${creado.id}`,
          entidadTipo: "Despacho",
          entidadId: `${creado.id}:CREADO`,
        });
      }
    } catch (error) {
      if (!esViolacionUnica(error)) throw error; // otro proceso ya lo creó: es lo esperado
    }
  }
  return res;
}

/** Pedido anulado: cancela lo que no salió; avisa (novedad) de lo que ya va en ruta. */
async function aplicarAnulacion(
  tenantId: string,
  pedido: PedidoSync,
  despachos: DespachoSync[],
): Promise<ResultadoSincronizacion> {
  const res = vacio();
  for (const d of despachos) {
    const estado = d.estado as EstadoDespacho;
    if (ESTADOS_ANTES_DE_SALIDA.includes(estado)) {
      const cancelado = await prisma.$transaction(async (tx) => {
        const { count } = await tx.despacho.updateMany({
          where: { id: d.id, tenantId, estado },
          data: { estado: "CANCELADO" },
        });
        if (count === 0) return false;
        await tx.auditoria.create({
          data: {
            tenantId,
            usuarioId: null,
            accion: "ESTADO_CANCELADO",
            detalle: `Cancelado automáticamente: el pedido ${pedido.numero} fue anulado.`,
            entidadTipo: "Despacho",
            entidadId: d.id,
            datosAnteriores: JSON.stringify({ estado }),
            datosNuevos: JSON.stringify({ estado: "CANCELADO" }),
          },
        });
        return true;
      });
      if (cancelado) res.cancelados += 1;
    } else if (ESTADOS_EN_RUTA.includes(estado) || estado === "ENTREGA_PARCIAL") {
      if (
        await novedadUnica(
          tenantId,
          d,
          `El pedido ${pedido.numero} fue anulado y este despacho ya salió. Revisar con Comercial.`,
        )
      ) {
        res.novedades += 1;
      }
    }
  }
  return res;
}

const seleccionPedido = {
  id: true,
  numero: true,
  estado: true,
  erpRowId: true,
  creadoPorId: true,
  clienteNombre: true,
  clienteNit: true,
  items: { select: { cantidad: true, precioUnitario: true, descuentoPct: true } },
} as const;

const seleccionDespacho = {
  id: true,
  estado: true,
  origenTipo: true,
  siesaDocRowId: true,
  siesaDocReferencia: true,
  clienteNombre: true,
} as const;

/**
 * Sincroniza UN pedido del tenant. Devuelve null si el pedido no existe en el
 * tenant. Los errores de Siesa se propagan (el llamador decide: 502 o log).
 */
export async function sincronizarDespachosDePedido(
  tenantId: string,
  pedidoId: string,
): Promise<ResultadoSincronizacion | null> {
  const pedido = await prisma.pedidoComercial.findFirst({
    where: { id: pedidoId, tenantId },
    select: seleccionPedido,
  });
  if (!pedido) return null;
  const despachos = await prisma.despacho.findMany({
    where: { tenantId, pedidoComercialId: pedido.id },
    select: seleccionDespacho,
  });

  if (pedido.estado === "ANULADO") return aplicarAnulacion(tenantId, pedido, despachos);
  if (pedido.erpRowId === null) return vacio();
  const ciaId = await resolverCiaSiesa(tenantId);
  if (!ciaId) return vacio();

  const remisiones = await leerRemisionesDePdvs(ciaId, [pedido.erpRowId]);
  return aplicarRemisiones(tenantId, ciaId, pedido, pedido.erpRowId, remisiones, despachos);
}

/**
 * Sincroniza TODOS los pedidos recientes y vinculados de un tenant con pocas
 * consultas a Siesa (una por bloque de 500 PDV) y solo lee las líneas de las
 * remisiones nuevas. También procesa los pedidos anulados con despachos abiertos.
 */
export async function sincronizarDespachosDelTenant(
  tenantId: string,
): Promise<ResultadoSincronizacion> {
  const total = vacio();
  const ciaId = await resolverCiaSiesa(tenantId);
  if (!ciaId) return total;

  // 1) Anulados con despachos sin cerrar (no requiere Siesa).
  const anulados = await prisma.pedidoComercial.findMany({
    where: {
      tenantId,
      estado: "ANULADO",
      despachos: { some: { estado: { notIn: ["ENTREGADO", "DEVUELTO", "CANCELADO"] } } },
    },
    select: seleccionPedido,
    take: 500,
  });
  for (const p of anulados) {
    const despachos = await prisma.despacho.findMany({
      where: { tenantId, pedidoComercialId: p.id },
      select: seleccionDespacho,
    });
    sumar(total, await aplicarAnulacion(tenantId, p, despachos));
  }

  // 2) Pedidos vinculados recientes: remisiones nuevas o anuladas.
  const desde = new Date(Date.now() - VENTANA_PEDIDOS_DIAS * 24 * 60 * 60 * 1000);
  const pedidos = await prisma.pedidoComercial.findMany({
    where: { tenantId, estado: { not: "ANULADO" }, erpRowId: { not: null }, fecha: { gte: desde } },
    select: seleccionPedido,
    orderBy: { fecha: "desc" },
    take: 2000,
  });
  if (pedidos.length === 0) return total;

  const remisiones = await leerRemisionesDePdvs(
    ciaId,
    pedidos.map((p) => p.erpRowId as number),
  );
  const despachosExistentes = await prisma.despacho.findMany({
    where: { tenantId, pedidoComercialId: { in: pedidos.map((p) => p.id) } },
    select: { ...seleccionDespacho, pedidoComercialId: true },
  });

  for (const pedido of pedidos) {
    const susRemisiones = remisiones.filter((r) => r.pdvRowId === pedido.erpRowId);
    if (susRemisiones.length === 0) continue;
    const susDespachos = despachosExistentes.filter((d) => d.pedidoComercialId === pedido.id);
    sumar(
      total,
      await aplicarRemisiones(
        tenantId,
        ciaId,
        pedido,
        pedido.erpRowId as number,
        susRemisiones,
        susDespachos,
      ),
    );
  }
  return total;
}

/** Un ciclo del job: todos los tenants con compañía de Siesa; un tenant que falla no frena a los demás. */
export async function ejecutarCicloSincronizacionDespachos(): Promise<
  ResultadoSincronizacion & { tenantsConError: number }
> {
  const tenants = await prisma.tenant.findMany({
    where: { siesaCiaId: { not: null } },
    select: { id: true },
  });
  const total = vacio();
  let tenantsConError = 0;
  for (const t of tenants) {
    try {
      sumar(total, await sincronizarDespachosDelTenant(t.id));
    } catch (error) {
      tenantsConError += 1;
      console.error(`[despachos-sync] Error sincronizando el tenant ${t.id}:`, error);
    }
  }
  if (tenants.length > 0 && tenantsConError === tenants.length) {
    throw new Error("La sincronización de despachos falló en todos los tenants.");
  }
  if (total.creados || total.cancelados || total.novedades) {
    console.log(
      `[despachos-sync] creados=${total.creados} cancelados=${total.cancelados} novedades=${total.novedades}`,
    );
  }
  return { ...total, tenantsConError };
}
