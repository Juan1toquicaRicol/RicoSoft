import { aCentavos } from "./conciliacion-saldo";

/**
 * Cuadre de un extracto y estado de revisión de un abono (funciones PURAS).
 *
 * Reglas confirmadas:
 *  - Cada movimiento está en EXACTAMENTE UNA categoría: abono cierto, débito o
 *    no clasificable. Verificar un no clasificable lo MUEVE de categoría, no lo
 *    duplica.
 *  - Los importes se comparan en VALOR ABSOLUTO (el signo no se guarda) y con
 *    aritmética exacta (centavos).
 *  - El extracto avanza con pendientes: los no clasificables solo son una
 *    advertencia, no bloquean los abonos ciertos.
 *
 * Honestidad sobre el alcance: hoy el cuadre NO se compara contra los totales
 * que imprime el banco (su formato no está verificado). Por eso el estado solo
 * dice si quedan pendientes de lectura; nunca afirma "cuadra con el banco".
 */

export type ClasificacionMovimiento = "ABONO_CIERTO" | "DEBITO" | "NO_CLASIFICABLE";

export const CLASIFICACIONES: readonly ClasificacionMovimiento[] = [
  "ABONO_CIERTO",
  "DEBITO",
  "NO_CLASIFICABLE",
];

export interface MovimientoParaCuadre {
  clasificacion: string;
  valorAbs: number;
}

export interface TotalCategoria {
  cantidad: number;
  valor: number;
}

export interface CuadreExtracto {
  total: TotalCategoria;
  abonos: TotalCategoria;
  debitos: TotalCategoria;
  noClasificables: TotalCategoria;
  lineasNoInterpretadas: number;
  /** total = abonos + débitos + no clasificables, en cantidad y en valor. */
  identidadOk: boolean;
  /** CON_PENDIENTES si hay no clasificables o líneas sin interpretar. */
  estado: "SIN_PENDIENTES" | "CON_PENDIENTES";
}

export function calcularCuadre(
  movimientos: MovimientoParaCuadre[],
  lineasNoInterpretadas = 0,
): CuadreExtracto {
  const acumulado = {
    ABONO_CIERTO: { cantidad: 0, centavos: 0 },
    DEBITO: { cantidad: 0, centavos: 0 },
    NO_CLASIFICABLE: { cantidad: 0, centavos: 0 },
  };
  for (const m of movimientos) {
    // Una clasificación desconocida se trata como no clasificable: nunca como abono.
    const clave: ClasificacionMovimiento = (CLASIFICACIONES as readonly string[]).includes(
      m.clasificacion,
    )
      ? (m.clasificacion as ClasificacionMovimiento)
      : "NO_CLASIFICABLE";
    acumulado[clave].cantidad += 1;
    acumulado[clave].centavos += aCentavos(Math.abs(m.valorAbs));
  }
  const aTotal = (c: { cantidad: number; centavos: number }): TotalCategoria => ({
    cantidad: c.cantidad,
    valor: c.centavos / 100,
  });
  const cantidadTotal = movimientos.length;
  const centavosTotal = movimientos.reduce((acc, m) => acc + aCentavos(Math.abs(m.valorAbs)), 0);
  const sumaCantidad =
    acumulado.ABONO_CIERTO.cantidad +
    acumulado.DEBITO.cantidad +
    acumulado.NO_CLASIFICABLE.cantidad;
  const sumaCentavos =
    acumulado.ABONO_CIERTO.centavos +
    acumulado.DEBITO.centavos +
    acumulado.NO_CLASIFICABLE.centavos;

  return {
    total: { cantidad: cantidadTotal, valor: centavosTotal / 100 },
    abonos: aTotal(acumulado.ABONO_CIERTO),
    debitos: aTotal(acumulado.DEBITO),
    noClasificables: aTotal(acumulado.NO_CLASIFICABLE),
    lineasNoInterpretadas,
    identidadOk: sumaCantidad === cantidadTotal && sumaCentavos === centavosTotal,
    estado:
      acumulado.NO_CLASIFICABLE.cantidad > 0 || lineasNoInterpretadas > 0
        ? "CON_PENDIENTES"
        : "SIN_PENDIENTES",
  };
}

export type EstadoRevisionAbono = "POR_REVISAR" | "PARCIAL" | "APLICADO";

/**
 * Estado de revisión de un abono derivado de lo aplicado (aplicaciones no
 * anuladas). No se guarda: así nunca puede quedar desfasado de las aplicaciones.
 */
export function estadoRevisionAbono(valorAbs: number, valorAplicado: number): EstadoRevisionAbono {
  const aplicado = aCentavos(valorAplicado);
  if (aplicado <= 0) return "POR_REVISAR";
  return aplicado >= aCentavos(valorAbs) ? "APLICADO" : "PARCIAL";
}

export function valorPendienteAbono(valorAbs: number, valorAplicado: number): number {
  return Math.max(0, aCentavos(valorAbs) - aCentavos(valorAplicado)) / 100;
}

/**
 * Cuadre a partir de totales ya agregados por clasificación (p. ej. un
 * `groupBy` de la base de datos), para listar extractos sin cargar todos sus
 * movimientos. Mismas reglas que `calcularCuadre`.
 */
export function cuadreDesdeAgregados(
  grupos: Array<{ clasificacion: string; cantidad: number; valor: number }>,
  lineasNoInterpretadas = 0,
): CuadreExtracto {
  const base = { ABONO_CIERTO: [0, 0], DEBITO: [0, 0], NO_CLASIFICABLE: [0, 0] } as Record<
    ClasificacionMovimiento,
    [number, number]
  >;
  for (const g of grupos) {
    const clave: ClasificacionMovimiento = (CLASIFICACIONES as readonly string[]).includes(
      g.clasificacion,
    )
      ? (g.clasificacion as ClasificacionMovimiento)
      : "NO_CLASIFICABLE";
    base[clave][0] += g.cantidad;
    base[clave][1] += aCentavos(Math.abs(g.valor));
  }
  const cat = ([cantidad, centavos]: [number, number]): TotalCategoria => ({
    cantidad,
    valor: centavos / 100,
  });
  const cantidadTotal = base.ABONO_CIERTO[0] + base.DEBITO[0] + base.NO_CLASIFICABLE[0];
  const centavosTotal = base.ABONO_CIERTO[1] + base.DEBITO[1] + base.NO_CLASIFICABLE[1];
  return {
    total: { cantidad: cantidadTotal, valor: centavosTotal / 100 },
    abonos: cat(base.ABONO_CIERTO),
    debitos: cat(base.DEBITO),
    noClasificables: cat(base.NO_CLASIFICABLE),
    lineasNoInterpretadas,
    identidadOk: true,
    estado:
      base.NO_CLASIFICABLE[0] > 0 || lineasNoInterpretadas > 0
        ? "CON_PENDIENTES"
        : "SIN_PENDIENTES",
  };
}
