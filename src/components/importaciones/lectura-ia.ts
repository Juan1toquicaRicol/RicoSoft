import type { DatosExtraidosDocumento } from "@/hooks/use-importaciones";

/** Propuesta del extractor IA tal como la guarda el backend en `datosExtraidos.extraccion_ia`. */
export type ExtraccionIaDocumento = NonNullable<DatosExtraidosDocumento["extraccion_ia"]>;

export type TonoLecturaIa = "ok" | "revision" | "error";

export interface LecturaIaVista {
  etiqueta: string;
  tono: TonoLecturaIa;
  /** Texto corto para el tooltip (modelo, fecha, intentos). */
  detalle: string;
  /** Datos que propuso la IA (solo los que no son null). */
  filas: { campo: string; valor: string }[];
  discrepancias: { campo: string; reglas: string; ia: string }[];
  motivoRevision: string | null;
}

const ETIQUETAS: Record<string, string> = {
  bl: "BL",
  contenedores: "Contenedores",
  naviera: "Naviera",
  fletes: "Fletes",
  dim: "DIM",
  pagos: "Pagos",
  ubicacion_o_etapa: "Ubicación / etapa",
  fecha_hito_real: "Fecha de hito real",
  fecha_comprometida: "Fecha comprometida",
  quien_tenia_el_turno: "Quién tenía el turno",
  insumo_nuestro_a_tiempo: "Insumo nuestro a tiempo",
  fecha_entrega_insumo_interno: "Entrega de insumo interno",
  pendientes: "Pendientes",
  costos: "Costos",
};

function valorEnTexto(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "boolean") return v ? "Sí" : "No";
  if (typeof v === "string") return v.trim() === "" ? null : v;
  if (typeof v === "number") return String(v);
  if (Array.isArray(v)) {
    const partes = v.map(valorEnTexto).filter((x): x is string => x !== null);
    return partes.length > 0 ? partes.join(", ") : null;
  }
  if (typeof v === "object") {
    const partes = Object.entries(v as Record<string, unknown>)
      .map(([k, x]) => {
        const t = valorEnTexto(x);
        return t === null ? null : `${k.replace(/_/g, " ")}: ${t}`;
      })
      .filter((x): x is string => x !== null);
    return partes.length > 0 ? partes.join(" · ") : null;
  }
  return null;
}

/** Convierte la propuesta de IA en lo que se muestra en pantalla. Devuelve null si no hay propuesta. */
export function lecturaIaVista(ia: ExtraccionIaDocumento | null | undefined): LecturaIaVista | null {
  if (!ia) return null;
  const fecha = ia.fecha ? new Date(ia.fecha).toLocaleDateString("es-CO") : null;
  const detalleBase = [ia.modelo, fecha, ia.intentos ? `${ia.intentos} intento(s)` : null]
    .filter(Boolean)
    .join(" · ");

  if (ia.estado !== "ok") {
    return {
      etiqueta: "IA · error",
      tono: "error",
      detalle: `${detalleBase}${ia.codigo ? ` · código ${ia.codigo}` : ""}`,
      filas: [],
      discrepancias: [],
      motivoRevision: null,
    };
  }

  const ev = ia.resultado?.evidencia_y_confianza;
  const confianza = typeof ev?.confianza === "number" ? Math.round(ev.confianza * 100) : null;
  const discrepancias = ia.discrepancias ?? [];
  const filas = Object.entries(ia.resultado?.datos_extraidos ?? {})
    .map(([k, v]) => ({ campo: ETIQUETAS[k] ?? k, valor: valorEnTexto(v) }))
    .filter((f): f is { campo: string; valor: string } => f.valor !== null);

  return {
    etiqueta: confianza === null ? "IA" : `IA · ${confianza}%`,
    tono: ev?.requiere_revision_humana || discrepancias.length > 0 ? "revision" : "ok",
    detalle: detalleBase,
    filas,
    discrepancias,
    motivoRevision: ev?.motivo_revision ?? null,
  };
}
