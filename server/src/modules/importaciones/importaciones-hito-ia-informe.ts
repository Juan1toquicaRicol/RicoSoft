/**
 * Métrica de falsos positivos del hito "En tránsito hacia Ricol" creado por IA:
 * de los hitos que la IA registró (auditoría), cuántos siguen tal cual, cuántos una persona
 * corrigió y cuántos eliminó. Funciones puras; la lectura de datos la hace el script de informe.
 */
export type EstadoHitoIa = "conservado" | "corregido" | "eliminado";

export interface EntradaHitoIa {
  /** Fecha (AAAA-MM-DD) que registró la IA, tomada del detalle de la auditoría. */
  fechaAuditada: string | null;
  /** Hito actual del lote; null si ya no existe. */
  hito: { origen: string; fecha: Date } | null;
}

export const ORIGEN_IA = "Lectura IA";

const fechaCorta = (d: Date) => d.toISOString().slice(0, 10);

export function clasificarHitoIa(e: EntradaHitoIa): EstadoHitoIa {
  if (!e.hito) return "eliminado";
  if (e.hito.origen !== ORIGEN_IA) return "corregido";
  if (e.fechaAuditada && fechaCorta(e.hito.fecha) !== e.fechaAuditada) return "corregido";
  return "conservado";
}

/** Extrae la fecha AAAA-MM-DD del detalle de auditoría que escribe registrarHitoTransitoDesdeIa. */
export function fechaDeDetalleAuditoria(detalle: string | null): string | null {
  return detalle?.match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1] ?? null;
}

export interface InformeHitosIa {
  total: number;
  conservados: number;
  corregidos: number;
  eliminados: number;
  /** (corregidos + eliminados) / total. null si no hay hitos creados por IA. */
  tasaIntervencion: number | null;
}

export function resumirHitosIa(entradas: readonly EntradaHitoIa[]): InformeHitosIa {
  const c = { conservado: 0, corregido: 0, eliminado: 0 };
  for (const e of entradas) c[clasificarHitoIa(e)] += 1;
  const total = entradas.length;
  return {
    total,
    conservados: c.conservado,
    corregidos: c.corregido,
    eliminados: c.eliminado,
    tasaIntervencion: total > 0 ? (c.corregido + c.eliminado) / total : null,
  };
}
