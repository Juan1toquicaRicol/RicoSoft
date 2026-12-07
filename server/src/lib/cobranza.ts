import type { SaldoAbiertoSiesa } from "../modules/integraciones-siesa/siesa-financiero.service";
import { agruparPorAntiguedad } from "./financiero-siesa";

/** Lógica pura de Cobranza (sin Express/Prisma/Siesa) para poder probarla aislada. */

export interface SnapshotClienteCalculado {
  clienteRowId: number;
  clienteNombre: string;
  saldoTotal: number;
  vencido: number;
  dias0a30: number;
  dias31a60: number;
  dias61a90: number;
  mas90: number;
  documentos: number;
}

/** Redondeo a centavos para no arrastrar ruido de coma flotante a DECIMAL(18,2). */
function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Agrupa los saldos abiertos de Siesa por cliente y calcula su antigüedad.
 * Se ignoran saldos sin tercero (no se pueden atribuir a un cliente) y saldos
 * a favor (<= 0): la serie histórica mide deuda, no anticipos.
 */
export function construirSnapshotsCartera(
  saldos: SaldoAbiertoSiesa[],
  ahora: Date,
): SnapshotClienteCalculado[] {
  const porCliente = new Map<number, SaldoAbiertoSiesa[]>();
  for (const s of saldos) {
    if (s.terceroRowId == null || s.saldo <= 0) continue;
    const lista = porCliente.get(s.terceroRowId) ?? [];
    lista.push(s);
    porCliente.set(s.terceroRowId, lista);
  }
  return [...porCliente.entries()].map(([clienteRowId, items]) => {
    const b = agruparPorAntiguedad(items, ahora);
    return {
      clienteRowId,
      clienteNombre: (items[0].terceroNombre ?? "Cliente sin nombre").slice(0, 255),
      saldoTotal: r2(items.reduce((a, s) => a + s.saldo, 0)),
      vencido: r2(b.vencido),
      dias0a30: r2(b.dias0a30),
      dias31a60: r2(b.dias31a60),
      dias61a90: r2(b.dias61a90),
      mas90: r2(b.mas90),
      documentos: items.length,
    };
  });
}

/** Día calendario UTC (00:00) de una fecha — llave de la serie diaria. */
export function diaDeCorte(ahora: Date): Date {
  return new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate()));
}

export interface PuntoTendencia {
  fecha: string;
  saldoTotal: number;
  vencido: number;
  clientes: number;
}

/** Suma las filas de snapshot por día para la gráfica de tendencia (orden ascendente). */
export function agruparTendencia(
  filas: { fecha: Date; saldoTotal: number; vencido: number }[],
): PuntoTendencia[] {
  const mapa = new Map<string, PuntoTendencia>();
  for (const f of filas) {
    const clave = f.fecha.toISOString().slice(0, 10);
    const p = mapa.get(clave) ?? { fecha: clave, saldoTotal: 0, vencido: 0, clientes: 0 };
    p.saldoTotal = r2(p.saldoTotal + f.saldoTotal);
    p.vencido = r2(p.vencido + f.vencido);
    p.clientes += 1;
    mapa.set(clave, p);
  }
  return [...mapa.values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/** Una promesa PENDIENTE cuya fecha ya pasó (comparación por día) está incumplida de hecho. */
export function promesaVencida(
  g: { promesaEstado: string | null; fechaPromesa: Date | null },
  ahora: Date,
): boolean {
  if (g.promesaEstado !== "PENDIENTE" || !g.fechaPromesa) return false;
  return g.fechaPromesa.getTime() < diaDeCorte(ahora).getTime();
}
