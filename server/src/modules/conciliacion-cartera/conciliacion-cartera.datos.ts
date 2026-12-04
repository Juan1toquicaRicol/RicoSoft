import { Prisma } from "@prisma/client";
import type { TenantPrisma } from "../../lib/tenant-prisma";
import {
  descuentoPorReflejar,
  saldoPorConciliar,
  type AplicacionParaSaldo,
} from "../../domain/creditos/conciliacion-saldo";
import type {
  FacturaParaCruce,
  TerceroParaCruce,
} from "../../domain/creditos/conciliacion-matching";

/**
 * Lecturas compartidas por los controladores de la conciliación. Todas reciben
 * el tenant de la SESIÓN y lo aplican de forma explícita (además del scope
 * automático de req.tenantPrisma).
 */

export const aNumero = (valor: Prisma.Decimal | number | null | undefined) => Number(valor ?? 0);

export type FacturaCopia = Awaited<ReturnType<typeof cargarFacturasAbiertas>>[number];

/**
 * Facturas ABIERTAS de la copia con lo aplicado que todavía descuenta y su saldo
 * por conciliar. Una sola consulta para las facturas y otra para las aplicaciones.
 */
export async function cargarFacturasAbiertas(db: TenantPrisma, tenantId: string) {
  const [facturas, aplicaciones] = await Promise.all([
    db.carteraConciliacionFactura.findMany({ where: { tenantId, estadoSiesa: "ABIERTA" } }),
    db.carteraConciliacionAplicacion.findMany({
      where: { tenantId, estado: { in: ["LISTA_PARA_SIESA", "MARCADA_EN_SIESA"] } },
      select: {
        facturaId: true,
        estado: true,
        valorAplicado: true,
        saldoSiesaAlMarcar: true,
      },
    }),
  ]);
  const porFactura = new Map<string, AplicacionParaSaldo[]>();
  for (const a of aplicaciones) {
    const lista = porFactura.get(a.facturaId) ?? [];
    lista.push({
      estado: a.estado,
      valorAplicado: aNumero(a.valorAplicado),
      saldoSiesaAlMarcar: a.saldoSiesaAlMarcar == null ? null : aNumero(a.saldoSiesaAlMarcar),
    });
    porFactura.set(a.facturaId, lista);
  }
  return facturas.map((f) => {
    const apps = porFactura.get(f.id) ?? [];
    const saldo = aNumero(f.saldoSiesa);
    return {
      ...f,
      saldoSiesaNum: saldo,
      aplicaciones: apps,
      descuentoPorReflejar: descuentoPorReflejar(apps),
      saldoPorConciliar: saldoPorConciliar(saldo, apps),
    };
  });
}

const MS_DIA = 86_400_000;

export function paraCruce(f: FacturaCopia, ahora = new Date()): FacturaParaCruce {
  return {
    diasMora: f.fechaVencimiento
      ? Math.floor((ahora.getTime() - f.fechaVencimiento.getTime()) / MS_DIA)
      : undefined,
    id: f.id,
    terceroRowId: f.terceroRowId,
    terceroNit: f.terceroNit,
    terceroNombre: f.terceroNombre,
    tipoDocto: f.tipoDocto,
    prefijo: f.prefijo,
    consecutivo: f.consecutivo,
    saldoPorConciliar: f.saldoPorConciliar,
  };
}

/** Clientes distintos presentes en las facturas de la copia (del tenant de la sesión). */
export function tercerosDeFacturas(facturas: FacturaParaCruce[]): TerceroParaCruce[] {
  const porId = new Map<number, TerceroParaCruce>();
  for (const f of facturas) {
    if (!porId.has(f.terceroRowId)) {
      porId.set(f.terceroRowId, {
        rowId: f.terceroRowId,
        nit: f.terceroNit,
        nombre: f.terceroNombre,
      });
    }
  }
  return [...porId.values()];
}

/** Lo aplicado (aplicaciones NO anuladas) por movimiento. */
export async function aplicadoPorMovimiento(
  db: TenantPrisma,
  tenantId: string,
  movimientoIds: string[],
): Promise<Map<string, number>> {
  const mapa = new Map<string, number>();
  if (movimientoIds.length === 0) return mapa;
  const grupos = await db.carteraConciliacionAplicacion.groupBy({
    by: ["movimientoId"],
    where: { tenantId, movimientoId: { in: movimientoIds }, estado: { not: "ANULADA" } },
    _sum: { valorAplicado: true },
  });
  for (const g of grupos) mapa.set(g.movimientoId, aNumero(g._sum.valorAplicado));
  return mapa;
}

/** Quién hace la acción, tomado de la sesión (nunca del cuerpo de la petición). */
export function actor(req: { user?: { id: string; nombre: string } }) {
  return { id: req.user!.id, nombre: req.user!.nombre };
}
