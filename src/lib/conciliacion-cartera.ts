import type { TonoEstado } from "@/lib/estado-tono";

/**
 * Lógica pura de la pestaña Conciliación bancaria (copia de trabajo de la
 * cartera de clientes). Se mantiene fuera del componente para poder probarla
 * sin renderizar y para que la vista no decida estados ni textos por su cuenta.
 */

/** Estado de una fila de la copia en SIESA, tal como lo devuelve el backend. */
export type EstadoSiesaCopia =
  "ABIERTA" | "CANCELADA" | "SALDO_CERO" | "FUERA_DEL_FILTRO" | "NO_ENCONTRADA";

export type FiltroEstadoSiesa = EstadoSiesaCopia | "TODAS";

interface InfoEstadoSiesa {
  etiqueta: string;
  /** Texto de ayuda para que nadie tenga que adivinar qué significa. */
  descripcion: string;
  tono: TonoEstado;
}

export const ESTADOS_SIESA_COPIA: Record<EstadoSiesaCopia, InfoEstadoSiesa> = {
  ABIERTA: {
    etiqueta: "Abierta",
    descripcion: "Tiene saldo pendiente en SIESA.",
    tono: "info",
  },
  CANCELADA: {
    etiqueta: "Cancelada en SIESA",
    descripcion:
      "SIESA la marcó como cancelada (saldada o cruzada). No es lo mismo que haber desaparecido.",
    tono: "neutral",
  },
  SALDO_CERO: {
    etiqueta: "Saldo cero",
    descripcion: "Ya no tiene saldo en SIESA, aunque no figura como cancelada.",
    tono: "neutral",
  },
  FUERA_DEL_FILTRO: {
    etiqueta: "Fuera del filtro",
    descripcion:
      "Sigue en SIESA, pero ya no cumple el criterio de cartera de clientes o fue excluida.",
    tono: "neutral",
  },
  NO_ENCONTRADA: {
    etiqueta: "No encontrada",
    descripcion: "La fila ya no existe en SIESA. Conviene revisarla.",
    tono: "danger",
  },
};

export const OPCIONES_FILTRO_ESTADO_SIESA: ReadonlyArray<{
  valor: FiltroEstadoSiesa;
  etiqueta: string;
}> = [
  { valor: "ABIERTA", etiqueta: "Abiertas" },
  { valor: "CANCELADA", etiqueta: "Canceladas en SIESA" },
  { valor: "SALDO_CERO", etiqueta: "Saldo cero" },
  { valor: "FUERA_DEL_FILTRO", etiqueta: "Fuera del filtro" },
  { valor: "NO_ENCONTRADA", etiqueta: "No encontradas" },
  { valor: "TODAS", etiqueta: "Todas" },
];

/** Info de un estado crudo; un valor desconocido se muestra tal cual, en gris. */
export function infoEstadoSiesa(estado: string): InfoEstadoSiesa {
  return (
    ESTADOS_SIESA_COPIA[estado as EstadoSiesaCopia] ?? {
      etiqueta: estado,
      descripcion: "Estado no reconocido.",
      tono: "neutral",
    }
  );
}

/** Número visible del documento: prefijo + consecutivo tal como vienen de SIESA. */
export function numeroDocumento(
  prefijo: string | null | undefined,
  consecutivo: number | null | undefined,
): string {
  const partes = [prefijo?.trim() || null, consecutivo != null ? String(consecutivo) : null].filter(
    Boolean,
  );
  return partes.length > 0 ? partes.join("-") : "—";
}

/** La moneda es COP salvo que el documento diga otra cosa. */
export function esMonedaExtranjera(moneda: string | null | undefined): boolean {
  return !!moneda && moneda.trim().toUpperCase() !== "COP";
}

export interface ResumenSincronizacionVista {
  filasAbiertas: number;
  creadas: number;
  actualizadas: number;
  canceladas: number;
  saldoCero: number;
  fueraDelFiltro: number;
  noEncontradas: number;
}

const plural = (n: number, singular: string, pluralTexto: string) =>
  `${n} ${n === 1 ? singular : pluralTexto}`;

/** Frase corta del resultado de una sincronización (solo lo que cambió). */
export function textoResumenSincronizacion(r: ResumenSincronizacionVista): string {
  const base = plural(r.filasAbiertas, "factura abierta", "facturas abiertas");
  const cambios = [
    r.creadas > 0 ? plural(r.creadas, "nueva", "nuevas") : null,
    r.actualizadas > 0 ? plural(r.actualizadas, "actualizada", "actualizadas") : null,
    r.canceladas > 0 ? plural(r.canceladas, "cancelada en SIESA", "canceladas en SIESA") : null,
    r.saldoCero > 0 ? plural(r.saldoCero, "con saldo cero", "con saldo cero") : null,
    r.fueraDelFiltro > 0 ? `${r.fueraDelFiltro} fuera del filtro` : null,
    r.noEncontradas > 0 ? plural(r.noEncontradas, "no encontrada", "no encontradas") : null,
  ].filter((t): t is string => t !== null);
  return cambios.length > 0 ? `${base} (${cambios.join(", ")}).` : `${base}, sin cambios.`;
}
