import { clasificarMonto, type EstadoCredito } from "./clasificacion";

/**
 * Un documento abierto de cartera (una factura, nota o cuota de Siesa,
 * t353_co_saldo_abierto) tal como se muestra en el detalle de cartera de un
 * cliente. El estado y los días de mora se calculan con la MISMA regla que
 * los totales (clasificarMonto), así la suma del detalle cuadra siempre con
 * vencido / por vencer / al día del cliente.
 */
export interface DocumentoCartera {
  tipoDocto: string | null;
  prefijo: string | null;
  consecutivo: number | null;
  nroCuota: number | null;
  fecha: Date | null;
  vence: Date;
  saldo: number;
  diasMora: number;
  estado: EstadoCredito;
}

/** Datos mínimos de un saldo abierto para construir su detalle. */
export interface SaldoDocumento {
  tipoDocto?: string | null;
  prefijo?: string | null;
  consecutivo?: number | null;
  nroCuota?: number | null;
  fecha?: Date | null;
  vence: Date;
  saldo: number;
}

/**
 * Convierte saldos abiertos en el detalle documento por documento, ordenado
 * del más antiguo en vencer al más reciente (lo más urgente arriba). Solo
 * incluye saldos a favor (saldo > 0): es cartera, no cuentas por pagar.
 * Función pura: `ahora` es inyectable para pruebas.
 */
export function construirDocumentosCartera(
  saldos: SaldoDocumento[],
  ahora: Date = new Date(),
): DocumentoCartera[] {
  return saldos
    .filter((s) => s.saldo > 0)
    .map((s) => {
      const c = clasificarMonto(s.saldo, s.vence, null, ahora);
      return {
        tipoDocto: s.tipoDocto ?? null,
        prefijo: s.prefijo ?? null,
        consecutivo: s.consecutivo ?? null,
        nroCuota: s.nroCuota ?? null,
        fecha: s.fecha ?? null,
        vence: s.vence,
        saldo: s.saldo,
        diasMora: c.diasMora,
        estado: c.estado,
      };
    })
    .sort(
      (a, b) =>
        a.vence.getTime() - b.vence.getTime() || (a.consecutivo ?? 0) - (b.consecutivo ?? 0),
    );
}
