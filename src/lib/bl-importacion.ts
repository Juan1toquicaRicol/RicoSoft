/**
 * Copia de la regla de BL/AWB del backend (server/src/domain/importaciones/bl.ts).
 * server/src/domain/importaciones/bl.test.ts comprueba que ambas coincidan.
 */
export const normalizarBl = (v: string): string => v.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Compara BL ignorando separadores y el prefijo de naviera ("MAEU200000046" = "200000046"). */
export function mismoBl(a: string, b: string): boolean {
  const [x, y] = [normalizarBl(a), normalizarBl(b)];
  if (!x || !y) return false;
  if (x === y) return true;
  return Math.min(x.length, y.length) >= 8 && (x.endsWith(y) || y.endsWith(x));
}
