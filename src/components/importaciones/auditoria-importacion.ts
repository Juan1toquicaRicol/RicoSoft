import type { OrdenCompraIntl } from "@/hooks/use-importaciones";

export type EventoHistorial = OrdenCompraIntl["historial"][number];

/** Acción que el servidor registra cada vez que alguien abre o descarga un documento. */
export const ACCION_DOCUMENTO_DESCARGADO = "Documento descargado";

export type CategoriaAuditoria =
  | "Orden"
  | "Documentos"
  | "Embarque"
  | "Tránsito"
  | "Pagos"
  | "Cierre"
  | "Recepción"
  | "Otros";

export type TonoAuditoria = "normal" | "ok" | "alerta" | "problema";

export interface EventoAuditoria {
  evento: EventoHistorial;
  categoria: CategoriaAuditoria;
  tono: TonoAuditoria;
  /** Marca de tiempo en ms para ordenar; 0 si la fecha no es válida. */
  tiempo: number;
}

export const esDescarga = (h: EventoHistorial) => h.accion === ACCION_DOCUMENTO_DESCARGADO;

const CATEGORIA_POR_ETAPA: Record<string, CategoriaAuditoria> = {
  Orden: "Orden",
  Documentación: "Documentos",
  Embarque: "Embarque",
  Tránsito: "Tránsito",
  Pagos: "Pagos",
  Cierre: "Cierre",
  Recepción: "Recepción",
};

function tonoDe(accion: string): TonoAuditoria {
  if (/anulad|error|fall/i.test(accion)) return "problema";
  if (/resuelt/i.test(accion)) return "ok";
  if (/retras|novedad|diferenc|revisi[oó]n/i.test(accion)) return "alerta";
  if (/liquidad|recibido|aprobad|levantad|vinculado|creada|creado|registrado/i.test(accion)) return "ok";
  return "normal";
}

export function clasificarEvento(h: EventoHistorial): EventoAuditoria {
  const t = Date.parse(h.fecha);
  return {
    evento: h,
    categoria: (h.etapa && CATEGORIA_POR_ETAPA[h.etapa]) || "Otros",
    tono: tonoDe(h.accion),
    tiempo: Number.isNaN(t) ? 0 : t,
  };
}

export interface GrupoDia {
  /** AAAA-MM-DD (hora local de Colombia no se asume: se usa el día del navegador). */
  dia: string;
  eventos: EventoAuditoria[];
}

const claveDia = (ms: number) => {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export interface VistaAuditoria {
  grupos: GrupoDia[];
  /** Eventos visibles tras filtrar. */
  visibles: number;
  /** Descargas de documentos que existen pero están ocultas. */
  descargasOcultas: number;
  total: number;
  porCategoria: Partial<Record<CategoriaAuditoria, number>>;
  manuales: number;
  automaticos: number;
}

/**
 * Construye la vista de la pestaña Auditoría: más reciente primero, agrupada por día.
 * Las descargas de documentos se ocultan salvo que se pidan; nunca se borran.
 */
export function construirVistaAuditoria(
  historial: EventoHistorial[],
  opciones: { mostrarDescargas?: boolean; categoria?: CategoriaAuditoria | "todas" } = {},
): VistaAuditoria {
  const todos = historial.map(clasificarEvento);
  const sinDescargas = todos.filter((e) => !esDescarga(e.evento));
  const descargas = todos.length - sinDescargas.length;
  const base = opciones.mostrarDescargas ? todos : sinDescargas;

  const porCategoria: VistaAuditoria["porCategoria"] = {};
  for (const e of base) porCategoria[e.categoria] = (porCategoria[e.categoria] ?? 0) + 1;

  const filtrados =
    !opciones.categoria || opciones.categoria === "todas"
      ? base
      : base.filter((e) => e.categoria === opciones.categoria);
  const ordenados = [...filtrados].sort((a, b) => b.tiempo - a.tiempo);

  const grupos: GrupoDia[] = [];
  for (const e of ordenados) {
    const dia = claveDia(e.tiempo);
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.dia === dia) ultimo.eventos.push(e);
    else grupos.push({ dia, eventos: [e] });
  }

  return {
    grupos,
    visibles: ordenados.length,
    descargasOcultas: opciones.mostrarDescargas ? 0 : descargas,
    total: base.length,
    porCategoria,
    manuales: base.filter((e) => e.evento.origen === "Manual").length,
    automaticos: base.filter((e) => e.evento.origen === "Sistema").length,
  };
}
