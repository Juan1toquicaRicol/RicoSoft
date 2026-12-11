/**
 * Única regla para saber si dos BL/AWB son el mismo. La usan todas las asociaciones de
 * documentos y correos con embarques. El frontend tiene su copia en src/lib/bl-importacion.ts
 * (bl.test.ts comprueba que no diverjan).
 */

/** Con menos caracteres, una coincidencia por el final puede ser casualidad. */
const LARGO_MINIMO_PARCIAL = 8;

export const normalizarBl = (v: string): string => v.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Compara BL ignorando separadores y el prefijo de naviera ("MAEU200000046" = "200000046"). */
export function mismoBl(a: string, b: string): boolean {
  const [x, y] = [normalizarBl(a), normalizarBl(b)];
  if (!x || !y) return false;
  if (x === y) return true;
  return Math.min(x.length, y.length) >= LARGO_MINIMO_PARCIAL && (x.endsWith(y) || y.endsWith(x));
}

/**
 * Embarques a los que puede referirse un BL: los de BL idéntico y, solo si no hay ninguno,
 * los que coinciden sin el prefijo. Si devuelve más de uno, no se debe adivinar.
 */
export function embarquesDelBl<T extends { blAwb: string }>(lotes: readonly T[], bl: string): T[] {
  const buscado = normalizarBl(bl);
  const identicos = lotes.filter((l) => buscado !== "" && normalizarBl(l.blAwb) === buscado);
  return identicos.length > 0 ? identicos : lotes.filter((l) => mismoBl(l.blAwb, bl));
}
