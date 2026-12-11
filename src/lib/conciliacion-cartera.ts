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

// ---------------------------------------------------------------------------
// Extractos, abonos y aplicaciones
// ---------------------------------------------------------------------------

export type ClasificacionMovimiento = "ABONO_CIERTO" | "DEBITO" | "NO_CLASIFICABLE";

interface InfoEtiqueta {
  etiqueta: string;
  descripcion: string;
  tono: TonoEstado;
}

export const INFO_CLASIFICACION: Record<ClasificacionMovimiento, InfoEtiqueta> = {
  ABONO_CIERTO: {
    etiqueta: "Abono",
    descripcion:
      "Ingreso confirmado por el lector (columna de crédito o marca CR) o verificado por una persona.",
    tono: "success",
  },
  DEBITO: {
    etiqueta: "Débito",
    descripcion: "Salida de dinero. No se sugiere ni se aplica contra facturas.",
    tono: "neutral",
  },
  NO_CLASIFICABLE: {
    etiqueta: "Sin clasificar",
    descripcion:
      "El lector no pudo afirmar si es abono o débito. No recibe sugerencias ni se aplica hasta que una persona lo verifique.",
    tono: "warning",
  },
};

export function infoClasificacion(clasificacion: string): InfoEtiqueta {
  return (
    INFO_CLASIFICACION[clasificacion as ClasificacionMovimiento] ?? {
      etiqueta: clasificacion,
      descripcion: "Clasificación no reconocida: se trata como sin clasificar.",
      tono: "warning",
    }
  );
}

export type RevisionAbono = "POR_REVISAR" | "PARCIAL" | "APLICADO";

export const INFO_REVISION: Record<RevisionAbono, InfoEtiqueta> = {
  POR_REVISAR: {
    etiqueta: "Por revisar",
    descripcion: "Todavía no se relacionó con ninguna factura.",
    tono: "warning",
  },
  PARCIAL: {
    etiqueta: "Parcial",
    descripcion: "Se aplicó una parte; el resto del abono sigue pendiente.",
    tono: "info",
  },
  APLICADO: {
    etiqueta: "Aplicado",
    descripcion: "Todo el valor del abono quedó relacionado con facturas.",
    tono: "success",
  },
};

export type EstadoAplicacion = "LISTA_PARA_SIESA" | "MARCADA_EN_SIESA" | "REFLEJADA" | "ANULADA";

export const INFO_APLICACION: Record<EstadoAplicacion, InfoEtiqueta> = {
  LISTA_PARA_SIESA: {
    etiqueta: "Lista para SIESA",
    descripcion: "Relación confirmada. Falta registrar el pago a mano en SIESA y marcarlo aquí.",
    tono: "info",
  },
  MARCADA_EN_SIESA: {
    etiqueta: "Marcada en SIESA",
    descripcion:
      "Se marcó como registrada en SIESA. Sigue descontando hasta que se verifique su reflejo.",
    tono: "warning",
  },
  REFLEJADA: {
    etiqueta: "Reflejada",
    descripcion: "Una persona verificó que el saldo sincronizado ya refleja el pago.",
    tono: "success",
  },
  ANULADA: {
    etiqueta: "Anulada",
    descripcion: "Se anuló; la fila se conserva como historial.",
    tono: "neutral",
  },
};

export function infoAplicacion(estado: string): InfoEtiqueta {
  return (
    INFO_APLICACION[estado as EstadoAplicacion] ?? {
      etiqueta: estado,
      descripcion: "Estado no reconocido.",
      tono: "neutral",
    }
  );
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

export const INFO_OBSERVACION: Record<ObservacionReflejo, InfoEtiqueta> = {
  COINCIDE: {
    etiqueta: "El saldo bajó lo esperado",
    descripcion:
      "Tras la última sincronización el saldo de SIESA bajó exactamente lo marcado. Falta tu verificación.",
    tono: "success",
  },
  PARCIAL: {
    etiqueta: "Bajó menos de lo esperado",
    descripcion: "El saldo de SIESA bajó menos de lo marcado. Revisa el registro en SIESA.",
    tono: "warning",
  },
  SIN_BAJA: {
    etiqueta: "El saldo no ha bajado",
    descripcion: "Aún no se ve el pago en el saldo de SIESA. Sincroniza o revisa si se registró.",
    tono: "warning",
  },
  SALDO_SUBIO: {
    etiqueta: "El saldo subió",
    descripcion: "El saldo de SIESA aumentó desde la marca (reverso o nota débito).",
    tono: "danger",
  },
  BAJA_MAYOR: {
    etiqueta: "Bajó más de lo esperado",
    descripcion: "El saldo bajó más de lo marcado: puede haber otros pagos o notas.",
    tono: "info",
  },
  CANCELADA_EN_SIESA: {
    etiqueta: "Factura cancelada en SIESA",
    descripcion: "SIESA marcó la factura como cancelada (saldada o cruzada).",
    tono: "info",
  },
  SALDO_CERO: {
    etiqueta: "Factura con saldo cero",
    descripcion: "La factura ya no tiene saldo en SIESA.",
    tono: "info",
  },
  FUERA_DEL_FILTRO: {
    etiqueta: "Factura fuera del filtro",
    descripcion: "La factura sigue en SIESA pero ya no cumple el criterio de cartera de clientes.",
    tono: "warning",
  },
  NO_ENCONTRADA: {
    etiqueta: "Factura no encontrada",
    descripcion: "La fila ya no existe en SIESA. Revísala.",
    tono: "danger",
  },
};

export function infoObservacion(observacion: string): InfoEtiqueta {
  return (
    INFO_OBSERVACION[observacion as ObservacionReflejo] ?? {
      etiqueta: observacion,
      descripcion: "Observación no reconocida.",
      tono: "neutral",
    }
  );
}

/** Solo COINCIDE se verifica sin explicación; cualquier otra observación exige una nota. */
export function requiereNotaReflejo(observacion: string | null | undefined): boolean {
  return observacion !== "COINCIDE";
}

export interface CruceMovimiento {
  resultado: "UNICO" | "AMBIGUO" | "NINGUNO";
  candidatos: number;
  /** La mejor sugerencia, para verla sin abrir el movimiento. */
  mejor?: { cliente: string | null; confianza: ConfianzaCruce; facturas: string[] } | null;
}

export type ConfianzaCruce = "ALTA" | "MEDIA" | "BAJA";

export function textoCruce(cruce: CruceMovimiento | null | undefined): string {
  if (!cruce) return "—";
  if (cruce.resultado === "UNICO") return "Sugerencia única";
  if (cruce.resultado === "AMBIGUO") return `${cruce.candidatos} candidatos`;
  return "Sin sugerencia";
}

const aCentavos = (valor: number) => Math.round(valor * 100);

export interface LineaReparto {
  valor: number;
  /** Saldo por conciliar de la factura (lo máximo que admite). */
  saldoPorConciliar: number;
}

export interface ValidacionReparto {
  ok: boolean;
  errores: string[];
  total: number;
  /** Lo que del abono queda sin aplicar (puede ser negativo si se pasó). */
  sobrante: number;
}

/**
 * Valida el reparto de un abono entre facturas ANTES de enviarlo (el backend lo
 * vuelve a validar): cada valor > 0, con 2 decimales, sin superar el saldo por
 * conciliar de su factura, y la suma sin superar el valor pendiente del abono.
 * El sobrante del abono queda pendiente: no es un error.
 */
export function validarReparto(pendienteAbono: number, lineas: LineaReparto[]): ValidacionReparto {
  const errores: string[] = [];
  if (lineas.length === 0) errores.push("Selecciona al menos una factura.");
  let totalCent = 0;
  lineas.forEach((l, i) => {
    const n = i + 1;
    if (!Number.isFinite(l.valor) || l.valor <= 0) {
      errores.push(`Factura ${n}: el valor debe ser mayor a cero.`);
      return;
    }
    if (Math.abs(l.valor * 100 - Math.round(l.valor * 100)) > 1e-6) {
      errores.push(`Factura ${n}: el valor admite máximo 2 decimales.`);
    }
    if (aCentavos(l.valor) > aCentavos(l.saldoPorConciliar)) {
      errores.push(`Factura ${n}: supera su saldo por conciliar.`);
    }
    totalCent += aCentavos(l.valor);
  });
  if (totalCent > aCentavos(pendienteAbono)) {
    errores.push("El reparto supera el valor pendiente del abono.");
  }
  return {
    ok: errores.length === 0,
    errores,
    total: totalCent / 100,
    sobrante: (aCentavos(pendienteAbono) - totalCent) / 100,
  };
}

/**
 * Regla para relacionar más de una factura: la primera siempre se puede; otra
 * solo si el pago pendiente es MAYOR que el saldo de las facturas ya relacionadas
 * (si no, una factura sola absorbe todo el pago y no hay a qué más aplicarlo).
 */
export function puedeAgregarOtraFactura(
  pendienteAbono: number,
  saldosRelacionados: number[],
): boolean {
  if (saldosRelacionados.length === 0) return true;
  const saldo = saldosRelacionados.reduce((acc, s) => acc + aCentavos(s), 0);
  return aCentavos(pendienteAbono) > saldo;
}

/** Valor sugerido para una factura nueva del reparto: lo que quede del abono, sin pasar de su saldo. */
export function valorInicialReparto(pendienteRestante: number, saldoPorConciliar: number): number {
  return Math.max(0, Math.min(aCentavos(pendienteRestante), aCentavos(saldoPorConciliar))) / 100;
}
