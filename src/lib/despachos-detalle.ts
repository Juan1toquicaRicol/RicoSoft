import type { DespachoLinea, EstadoDespacho, EventoDespacho } from "@/hooks/use-despachos";

/** Etapas del recorrido normal de un despacho (de izquierda a derecha). */
export const ETAPAS_DESPACHO: { estado: EstadoDespacho; label: string }[] = [
  { estado: "RECIBIDO", label: "Recibido" },
  { estado: "PREPARANDO", label: "Preparando" },
  { estado: "PREPARADO", label: "Preparado" },
  { estado: "PENDIENTE_CARGUE", label: "Por cargar" },
  { estado: "CARGANDO", label: "Cargando" },
  { estado: "CARGADO", label: "Cargado" },
  { estado: "DESPACHADO", label: "Despachado" },
  { estado: "EN_TRANSITO", label: "En tránsito" },
  { estado: "ENTREGADO", label: "Entregado" },
];

/** Posición del estado en el recorrido: ENTREGA_PARCIAL y DEVUELTO cierran en la última etapa; CANCELADO sale del recorrido (-1). */
export function indiceEtapaDespacho(estado: EstadoDespacho): number {
  if (estado === "ENTREGA_PARCIAL" || estado === "DEVUELTO") return ETAPAS_DESPACHO.length - 1;
  return ETAPAS_DESPACHO.findIndex((e) => e.estado === estado);
}

export interface AvanceDespacho {
  /** Unidad común de todas las líneas (p. ej. "KG"); null si hay unidades mezcladas o ausentes. */
  unidad: string | null;
  solicitada: number;
  preparada: number;
  entregada: number;
  /** 0-100, sobre lo solicitado. */
  pctPreparado: number;
  pctEntregado: number;
  /** Líneas donde lo entregado (o preparado) quedó por debajo de lo solicitado. */
  lineasConFaltante: number;
}

const pct = (parte: number, total: number) =>
  total > 0 ? Math.min(100, Math.round((parte / total) * 100)) : 0;

/** Avance agregado del despacho a partir de sus líneas (cantidades no registradas cuentan 0). */
export function calcularAvanceDespacho(
  lineas: (Pick<DespachoLinea, "cantidadSolicitada" | "cantidadPreparada" | "cantidadEntregada"> & {
    unidadMedida?: string | null;
  })[],
): AvanceDespacho {
  let solicitada = 0;
  let preparada = 0;
  let entregada = 0;
  let lineasConFaltante = 0;
  let sumaPctPrep = 0;
  let sumaPctEnt = 0;
  const unidades = new Set(lineas.map((l) => (l.unidadMedida ?? "").trim().toUpperCase()));
  const unidad = unidades.size === 1 && [...unidades][0] !== "" ? [...unidades][0] : null;
  for (const l of lineas) {
    const sol = Number(l.cantidadSolicitada);
    const prep = Number(l.cantidadPreparada ?? 0);
    const ent = Number(l.cantidadEntregada ?? 0);
    solicitada += sol;
    preparada += prep;
    entregada += ent;
    sumaPctPrep += pct(prep, sol);
    sumaPctEnt += pct(ent, sol);
    // Con entrega registrada se compara contra lo entregado; si no, contra lo preparado.
    const real = l.cantidadEntregada != null ? ent : l.cantidadPreparada != null ? prep : null;
    if (real !== null && real < sol) lineasConFaltante += 1;
  }
  // Con unidades mezcladas (kg + unidades) sumar cantidades no tiene sentido: el
  // porcentaje es el promedio de los porcentajes por línea.
  const n = lineas.length;
  return {
    unidad,
    solicitada,
    preparada,
    entregada,
    pctPreparado: unidad ? pct(preparada, solicitada) : n ? Math.round(sumaPctPrep / n) : 0,
    pctEntregado: unidad ? pct(entregada, solicitada) : n ? Math.round(sumaPctEnt / n) : 0,
    lineasConFaltante,
  };
}

const ETIQUETAS_ACCION: Record<string, string> = {
  PEDIDO_RECIBIDO: "Despacho creado",
  NOVEDAD_REGISTRADA: "Novedad registrada",
  NOVEDAD_RESUELTA: "Novedad resuelta",
  LINEA_ACTUALIZADA: "Cantidades actualizadas",
  LINEA_CORREGIDA: "Cantidades corregidas",
  ENCABEZADO_ACTUALIZADO: "Datos del despacho actualizados",
};

/** Texto legible de un evento de auditoría de Despacho. */
export function etiquetaEventoDespacho(accion: string): string {
  if (ETIQUETAS_ACCION[accion]) return ETIQUETAS_ACCION[accion];
  if (accion.startsWith("ESTADO_")) {
    const estado = accion.slice("ESTADO_".length);
    const etapa = ETAPAS_DESPACHO.find((e) => e.estado === estado);
    const extra: Record<string, string> = {
      ENTREGA_PARCIAL: "Entrega parcial",
      DEVUELTO: "Devuelto",
      CANCELADO: "Cancelado",
    };
    return `Estado: ${etapa?.label ?? extra[estado] ?? estado.replaceAll("_", " ").toLowerCase()}`;
  }
  return accion.replaceAll("_", " ").toLowerCase();
}

/** Momento en que el despacho entró a una etapa (primer evento de ese estado), o null. */
export function fechaDeEtapa(eventos: EventoDespacho[], estado: EstadoDespacho): string | null {
  const ev = eventos.find(
    (e) =>
      e.accion === `ESTADO_${estado}` || (estado === "RECIBIDO" && e.accion === "PEDIDO_RECIBIDO"),
  );
  return ev?.createdAt ?? null;
}
