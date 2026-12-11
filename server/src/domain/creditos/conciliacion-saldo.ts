/**
 * Saldo por conciliar y observación del reflejo en SIESA (funciones PURAS).
 *
 * Reglas confirmadas:
 *  - `saldoSiesa` es el saldo oficial y RicoSoft nunca lo modifica.
 *  - Una aplicación DESCUENTA del saldo por conciliar mientras esté
 *    LISTA_PARA_SIESA o MARCADA_EN_SIESA (enviada a SIESA).
 *  - Al sincronizar, una enviada pasa sola a REFLEJADA solo si el saldo de SIESA
 *    bajó EXACTAMENTE lo enviado (`reflejoConfirmado`). En cualquier otro caso
 *    sigue descontando hasta que una persona decida.
 *  - La observación se deriva de los datos guardados, no es un estado.
 */

export type EstadoAplicacion = "LISTA_PARA_SIESA" | "MARCADA_EN_SIESA" | "REFLEJADA" | "ANULADA";

const ESTADOS_QUE_DESCUENTAN: ReadonlySet<string> = new Set([
  "LISTA_PARA_SIESA",
  "MARCADA_EN_SIESA",
]);

/** Redondeo a centavos para comparar importes sin ruido de punto flotante. */
export const aCentavos = (valor: number) => Math.round(valor * 100);

export interface AplicacionParaSaldo {
  estado: string;
  valorAplicado: number;
  saldoSiesaAlMarcar?: number | null;
}

/** Aplicaciones que hoy restan del saldo por conciliar. */
export function descuentaDelSaldo(estado: string): boolean {
  return ESTADOS_QUE_DESCUENTAN.has(estado);
}

/** Suma (COP) de lo aplicado que todavía no se verificó como reflejado en SIESA. */
export function descuentoPorReflejar(aplicaciones: AplicacionParaSaldo[]): number {
  return (
    aplicaciones
      .filter((a) => descuentaDelSaldo(a.estado))
      .reduce((acc, a) => acc + aCentavos(a.valorAplicado), 0) / 100
  );
}

/**
 * Saldo por conciliar = saldo oficial de SIESA − lo aplicado aún sin verificar,
 * con piso en 0. Si el descuento supera el saldo, el piso oculta la diferencia:
 * `descuentoSuperaSaldo` permite avisarlo en pantalla.
 */
export function saldoPorConciliar(saldoSiesa: number, aplicaciones: AplicacionParaSaldo[]): number {
  const neto = aCentavos(saldoSiesa) - aCentavos(descuentoPorReflejar(aplicaciones));
  return Math.max(0, neto) / 100;
}

export function descuentoSuperaSaldo(
  saldoSiesa: number,
  aplicaciones: AplicacionParaSaldo[],
): boolean {
  return aCentavos(descuentoPorReflejar(aplicaciones)) > aCentavos(saldoSiesa);
}

export type ObservacionReflejo =
  | "COINCIDE"
  | "PARCIAL"
  | "SIN_BAJA"
  | "SALDO_SUBIO"
  | "BAJA_MAYOR"
  | "CANCELADA_EN_SIESA"
  | "SALDO_CERO"
  | "FUERA_DEL_FILTRO"
  | "NO_ENCONTRADA";

export interface ResultadoObservacion {
  observacion: ObservacionReflejo;
  /** Baja del saldo desde la marca (COP); negativa si el saldo subió. null si no aplica. */
  bajaObservada: number | null;
  /** Suma de lo marcado como aplicado en SIESA (COP). */
  bajaEsperada: number;
  /** bajaObservada − bajaEsperada. null si no aplica. */
  diferencia: number | null;
}

/**
 * Compara, POR FACTURA, la baja del saldo de SIESA desde que se marcó contra lo
 * marcado como aplicado. Es por factura porque el saldo de SIESA no permite
 * atribuir la baja a una sola aplicación. Devuelve null si no hay aplicaciones
 * marcadas pendientes de verificar.
 *
 * La base es el MAYOR `saldoSiesaAlMarcar` entre las marcadas (la más antigua):
 * si hubo una sincronización entre dos marcas, el saldo ya bajó por la primera y
 * la base de la segunda es menor; la baja total se mide desde la primera.
 */
export function observarReflejo(entrada: {
  estadoSiesa: string;
  saldoSiesaActual: number;
  aplicaciones: AplicacionParaSaldo[];
}): ResultadoObservacion | null {
  const marcadas = entrada.aplicaciones.filter((a) => a.estado === "MARCADA_EN_SIESA");
  if (marcadas.length === 0) return null;

  const bajaEsperadaCent = marcadas.reduce((acc, a) => acc + aCentavos(a.valorAplicado), 0);
  const bajaEsperada = bajaEsperadaCent / 100;

  // La fila ya no está abierta: la explicación está en el estado de la fila.
  const porEstado: Record<string, ObservacionReflejo> = {
    CANCELADA: "CANCELADA_EN_SIESA",
    SALDO_CERO: "SALDO_CERO",
    FUERA_DEL_FILTRO: "FUERA_DEL_FILTRO",
    NO_ENCONTRADA: "NO_ENCONTRADA",
  };
  const fueraDeAbiertas = porEstado[entrada.estadoSiesa];
  if (fueraDeAbiertas) {
    return { observacion: fueraDeAbiertas, bajaObservada: null, bajaEsperada, diferencia: null };
  }

  const bases = marcadas
    .map((a) => a.saldoSiesaAlMarcar)
    .filter((b): b is number => typeof b === "number");
  if (bases.length === 0) {
    // Sin base no se puede medir la baja: no se inventa una.
    return { observacion: "SIN_BAJA", bajaObservada: null, bajaEsperada, diferencia: null };
  }
  const base = Math.max(...bases);
  const bajaObservadaCent = aCentavos(base) - aCentavos(entrada.saldoSiesaActual);
  const resultado = (observacion: ObservacionReflejo): ResultadoObservacion => ({
    observacion,
    bajaObservada: bajaObservadaCent / 100,
    bajaEsperada,
    diferencia: (bajaObservadaCent - bajaEsperadaCent) / 100,
  });

  if (bajaObservadaCent < 0) return resultado("SALDO_SUBIO");
  if (bajaObservadaCent === 0) return resultado("SIN_BAJA");
  if (bajaObservadaCent === bajaEsperadaCent) return resultado("COINCIDE");
  if (bajaObservadaCent < bajaEsperadaCent) return resultado("PARCIAL");
  return resultado("BAJA_MAYOR");
}

/**
 * ¿SIESA ya registró exactamente lo enviado de esta factura? Se cumple si el saldo
 * bajó justo esa suma, o si la factura quedó saldada y lo enviado era todo su saldo.
 */
export function reflejoConfirmado(entrada: Parameters<typeof observarReflejo>[0]): boolean {
  const r = observarReflejo(entrada);
  if (!r) return false;
  if (r.observacion === "COINCIDE") return true;
  if (r.observacion !== "CANCELADA_EN_SIESA" && r.observacion !== "SALDO_CERO") return false;
  const bases = entrada.aplicaciones
    .filter((a) => a.estado === "MARCADA_EN_SIESA")
    .map((a) => a.saldoSiesaAlMarcar)
    .filter((b): b is number => typeof b === "number");
  return bases.length > 0 && aCentavos(Math.max(...bases)) === aCentavos(r.bajaEsperada);
}
