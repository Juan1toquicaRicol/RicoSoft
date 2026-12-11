/**
 * Validaciones de entrada compartidas por los controladores de Gestión Humana.
 * Las fechas "solo día" se guardan como medianoche UTC (misma convención que el
 * resto del módulo y CrossChex).
 */

const MS_DIA = 24 * 60 * 60 * 1000;
/** Colombia no tiene horario de verano: siempre UTC-5. */
const DESFASE_COLOMBIA_MS = 5 * 60 * 60 * 1000;

/** Texto obligatorio, recortado y con longitud máxima; null si no es válido. */
export function textoObligatorio(valor: unknown, maximo: number): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim();
  return limpio && limpio.length <= maximo ? limpio : null;
}

/** Texto opcional: undefined/null/"" -> null; otro tipo o demasiado largo -> undefined (inválido). */
export function textoOpcional(valor: unknown, maximo: number): string | null | undefined {
  if (valor === undefined || valor === null || valor === "") return null;
  if (typeof valor !== "string") return undefined;
  const limpio = valor.trim();
  if (limpio.length > maximo) return undefined;
  return limpio || null;
}

/** Fecha recibida (YYYY-MM-DD o ISO); null si no es una fecha real. */
export function fechaValida(valor: unknown): Date | null {
  if (typeof valor !== "string" && !(valor instanceof Date)) return null;
  const fecha = new Date(valor);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

/** Fecha opcional de un filtro (query): vacía o inválida -> undefined (se ignora el filtro). */
export function fechaFiltro(valor: unknown): Date | undefined {
  if (typeof valor !== "string" || !valor) return undefined;
  return fechaValida(valor) ?? undefined;
}

/** Paginación de los listados biométricos: página ≥ 1 y 1 a 100 filas (20 por defecto). */
export function leerPaginacion(query: Record<string, unknown>): { page: number; limit: number } {
  const page = Math.max(1, Math.floor(Number(query.page)) || 1);
  const limit = Math.min(100, Math.max(1, Math.floor(Number(query.limit)) || 20));
  return { page, limit };
}

/** Hoy en Colombia, como medianoche UTC (fecha "solo día"). */
export function hoyColombiaComoDia(ahora: Date = new Date()): Date {
  const local = new Date(ahora.getTime() - DESFASE_COLOMBIA_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
}

/** Días calendario de un rango, ambos extremos incluidos (por fecha UTC). */
export function diasCalendario(inicio: Date, fin: Date): number {
  const a = Date.UTC(inicio.getUTCFullYear(), inicio.getUTCMonth(), inicio.getUTCDate());
  const b = Date.UTC(fin.getUTCFullYear(), fin.getUTCMonth(), fin.getUTCDate());
  return Math.round((b - a) / MS_DIA) + 1;
}
