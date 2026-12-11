/**
 * Planificador PURO de la sincronización de la copia de trabajo de la cartera
 * de clientes (Créditos > Conciliación bancaria). No toca la base de datos ni
 * SIESA: recibe lo leído y devuelve qué crear, qué actualizar y qué confirmar.
 *
 * Reglas (decisiones confirmadas):
 *  - SIESA es solo lectura y `saldoSiesa` es un snapshot que nunca se edita.
 *  - Los terceros excluidos nunca entran a la copia.
 *  - Este planificador solo registra el estado de cada fila en SIESA; no decide
 *    nada sobre aplicaciones (la confirmación automática está en `reflejo-automatico.ts`).
 *  - Una factura saldada no desaparece de t353: queda con fecha de cancelación.
 *    Por eso una fila que dejó de aparecer entre las abiertas se consulta por su
 *    clave y se clasifica como CANCELADA, SALDO_CERO, FUERA_DEL_FILTRO o
 *    NO_ENCONTRADA (esta última solo si la fila ya no existe en absoluto).
 */

export type EstadoSiesaCopia =
  "ABIERTA" | "CANCELADA" | "SALDO_CERO" | "FUERA_DEL_FILTRO" | "NO_ENCONTRADA";

/** Datos de una factura abierta tal como se copian desde SIESA. */
export interface DatosFacturaCopia {
  siesaRowId: number;
  terceroRowId: number;
  terceroNit: string | null;
  terceroNombre: string | null;
  tipoDocto: string | null;
  prefijo: string | null;
  consecutivo: number | null;
  nroCuota: number | null;
  fechaDocumento: Date | null;
  fechaVencimiento: Date;
  monedaDocumento: string;
  /** f353_total_db - f353_total_cr, en COP. */
  saldo: number;
}

/** Fila que ya existe en la copia. */
export interface CopiaExistente {
  id: string;
  siesaRowId: number;
  terceroRowId: number;
  terceroNit: string | null;
  terceroNombre: string | null;
  tipoDocto: string | null;
  prefijo: string | null;
  consecutivo: number | null;
  nroCuota: number | null;
  fechaDocumento: Date | null;
  fechaVencimiento: Date;
  monedaDocumento: string;
  saldoSiesa: number;
  estadoSiesa: string;
  canceladaEnSiesa: Date | null;
}

/** Estado actual en SIESA de una fila conocida (existe en t353). */
export interface EstadoFilaConocida {
  canceladaEn: Date | null;
  saldo: number;
}

export interface CambiosFila {
  terceroRowId?: number;
  terceroNit?: string | null;
  terceroNombre?: string | null;
  tipoDocto?: string | null;
  prefijo?: string | null;
  consecutivo?: number | null;
  nroCuota?: number | null;
  fechaDocumento?: Date | null;
  fechaVencimiento?: Date;
  monedaDocumento?: string;
  saldoSiesa?: number;
  estadoSiesa?: EstadoSiesaCopia;
  canceladaEnSiesa?: Date | null;
}

export interface ActualizacionFila {
  id: string;
  cambios: CambiosFila;
}

export interface ResumenSincronizacion {
  /** Filas abiertas que cumplen el filtro (ya sin terceros excluidos). */
  filasAbiertas: number;
  /** Suma de sus saldos (COP, 2 decimales). */
  saldoTotal: number;
  creadas: number;
  /** Filas abiertas existentes cuyos datos cambiaron. */
  actualizadas: number;
  /** Filas abiertas existentes sin ningún cambio. */
  sinCambios: number;
  /** Filas que estaban ABIERTAS y pasaron a cada uno de estos estados. */
  canceladas: number;
  saldoCero: number;
  fueraDelFiltro: number;
  noEncontradas: number;
}

export interface PlanSincronizacion {
  crear: DatosFacturaCopia[];
  actualizar: ActualizacionFila[];
  /** Ids de filas cuyo estado se confirmó sin cambios (solo se refresca `sincronizadoEn`). */
  confirmarSinCambios: string[];
  resumen: ResumenSincronizacion;
}

const aCentavos = (valor: number) => Math.round(valor * 100);
const mismaFecha = (a: Date | null, b: Date | null) =>
  (a === null && b === null) || (a !== null && b !== null && a.getTime() === b.getTime());

/** Suma en centavos (evita acumular error de punto flotante) y devuelve COP. */
const sumarSaldos = (saldos: number[]) => saldos.reduce((acc, s) => acc + aCentavos(s), 0) / 100;

/**
 * Compara una fila existente contra lo leído de SIESA y devuelve solo los
 * campos que cambiaron (más el reinicio de estado si no estaba ABIERTA).
 */
function diferencias(existente: CopiaExistente, abierta: DatosFacturaCopia): CambiosFila {
  const cambios: CambiosFila = {};
  if (existente.terceroRowId !== abierta.terceroRowId) cambios.terceroRowId = abierta.terceroRowId;
  if (existente.terceroNit !== abierta.terceroNit) cambios.terceroNit = abierta.terceroNit;
  if (existente.terceroNombre !== abierta.terceroNombre) {
    cambios.terceroNombre = abierta.terceroNombre;
  }
  if (existente.tipoDocto !== abierta.tipoDocto) cambios.tipoDocto = abierta.tipoDocto;
  if (existente.prefijo !== abierta.prefijo) cambios.prefijo = abierta.prefijo;
  if (existente.consecutivo !== abierta.consecutivo) cambios.consecutivo = abierta.consecutivo;
  if (existente.nroCuota !== abierta.nroCuota) cambios.nroCuota = abierta.nroCuota;
  if (!mismaFecha(existente.fechaDocumento, abierta.fechaDocumento)) {
    cambios.fechaDocumento = abierta.fechaDocumento;
  }
  if (!mismaFecha(existente.fechaVencimiento, abierta.fechaVencimiento)) {
    cambios.fechaVencimiento = abierta.fechaVencimiento;
  }
  if (existente.monedaDocumento !== abierta.monedaDocumento) {
    cambios.monedaDocumento = abierta.monedaDocumento;
  }
  if (aCentavos(existente.saldoSiesa) !== aCentavos(abierta.saldo)) {
    cambios.saldoSiesa = abierta.saldo;
  }
  if (existente.estadoSiesa !== "ABIERTA") cambios.estadoSiesa = "ABIERTA";
  if (existente.canceladaEnSiesa !== null) cambios.canceladaEnSiesa = null;
  return cambios;
}

interface EntradaFiltro {
  existentes: CopiaExistente[];
  abiertas: DatosFacturaCopia[];
  excluidos: ReadonlySet<number>;
}

/** Abiertas que entran a la copia: con saldo > 0, sin repetir rowid y sin terceros excluidos. */
function abiertasQueEntran({ abiertas, excluidos }: Omit<EntradaFiltro, "existentes">) {
  const porRowId = new Map<number, DatosFacturaCopia>();
  for (const fila of abiertas) {
    if (fila.saldo <= 0) continue;
    if (excluidos.has(fila.terceroRowId)) continue;
    if (!porRowId.has(fila.siesaRowId)) porRowId.set(fila.siesaRowId, fila);
  }
  return porRowId;
}

/**
 * Filas de la copia que estaban ABIERTAS y ya no aparecen entre las abiertas:
 * hay que consultar su estado actual en SIESA por clave. No incluye las de
 * terceros excluidos (esas salen del filtro sin consultar) ni las que ya
 * estaban en otro estado (un cierre rara vez se revierte y, si ocurre, la fila
 * reaparece entre las abiertas).
 */
export function rowIdsAConsultar(entrada: EntradaFiltro): number[] {
  const presentes = abiertasQueEntran(entrada);
  return entrada.existentes
    .filter(
      (e) =>
        e.estadoSiesa === "ABIERTA" &&
        !presentes.has(e.siesaRowId) &&
        !entrada.excluidos.has(e.terceroRowId),
    )
    .map((e) => e.siesaRowId);
}

export interface EntradaPlan extends EntradaFiltro {
  /** Resultado de consultar `rowIdsAConsultar`; lo que no esté aquí ya no existe en SIESA. */
  estadoConocidas: ReadonlyMap<number, EstadoFilaConocida>;
}

export function planificarSincronizacion(entrada: EntradaPlan): PlanSincronizacion {
  const { existentes, excluidos, estadoConocidas } = entrada;
  const presentes = abiertasQueEntran(entrada);
  const existentePorRowId = new Map(existentes.map((e) => [e.siesaRowId, e] as const));

  const crear: DatosFacturaCopia[] = [];
  const actualizar: ActualizacionFila[] = [];
  const confirmarSinCambios: string[] = [];
  let actualizadas = 0;
  let sinCambios = 0;
  let canceladas = 0;
  let saldoCero = 0;
  let fueraDelFiltro = 0;
  let noEncontradas = 0;

  // 1) Filas abiertas que entran: crear, actualizar o confirmar.
  for (const abierta of presentes.values()) {
    const existente = existentePorRowId.get(abierta.siesaRowId);
    if (!existente) {
      crear.push(abierta);
      continue;
    }
    const cambios = diferencias(existente, abierta);
    if (Object.keys(cambios).length > 0) {
      actualizar.push({ id: existente.id, cambios });
      actualizadas += 1;
    } else {
      confirmarSinCambios.push(existente.id);
      sinCambios += 1;
    }
  }

  // 2) Filas que estaban ABIERTAS y ya no aparecen: pasan a su estado real.
  for (const existente of existentes) {
    if (presentes.has(existente.siesaRowId)) continue;
    if (existente.estadoSiesa !== "ABIERTA") continue;

    let estado: EstadoSiesaCopia;
    let canceladaEnSiesa: Date | null = null;
    let saldo = existente.saldoSiesa;

    if (excluidos.has(existente.terceroRowId)) {
      estado = "FUERA_DEL_FILTRO";
    } else {
      const conocida = estadoConocidas.get(existente.siesaRowId);
      if (!conocida) {
        estado = "NO_ENCONTRADA";
      } else {
        saldo = conocida.saldo;
        if (conocida.canceladaEn !== null) {
          estado = "CANCELADA";
          canceladaEnSiesa = conocida.canceladaEn;
        } else if (conocida.saldo <= 0) {
          estado = "SALDO_CERO";
        } else {
          estado = "FUERA_DEL_FILTRO";
        }
      }
    }

    const cambios: CambiosFila = { estadoSiesa: estado, canceladaEnSiesa };
    if (aCentavos(saldo) !== aCentavos(existente.saldoSiesa)) cambios.saldoSiesa = saldo;
    actualizar.push({ id: existente.id, cambios });

    if (estado === "CANCELADA") canceladas += 1;
    else if (estado === "SALDO_CERO") saldoCero += 1;
    else if (estado === "FUERA_DEL_FILTRO") fueraDelFiltro += 1;
    else noEncontradas += 1;
  }

  return {
    crear,
    actualizar,
    confirmarSinCambios,
    resumen: {
      filasAbiertas: presentes.size,
      saldoTotal: sumarSaldos([...presentes.values()].map((f) => f.saldo)),
      creadas: crear.length,
      actualizadas,
      sinCambios,
      canceladas,
      saldoCero,
      fueraDelFiltro,
      noEncontradas,
    },
  };
}
