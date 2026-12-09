/**
 * Preferencia de columnas visibles de una tabla, guardada por navegador (localStorage). El orden
 * de las columnas lo define siempre la tabla, no el usuario: aquí solo se decide cuáles se ven.
 */

/** Deja solo claves válidas (en el orden canónico). Sin ninguna válida, devuelve el defecto. */
export function normalizarColumnasVisibles(
  guardado: unknown,
  validas: readonly string[],
  defecto: readonly string[],
): string[] {
  if (!Array.isArray(guardado)) return [...defecto];
  const elegidas = new Set(guardado.filter((c): c is string => typeof c === "string"));
  const resultado = validas.filter((c) => elegidas.has(c));
  return resultado.length > 0 ? resultado : [...defecto];
}

export function leerColumnasVisibles(
  clave: string,
  validas: readonly string[],
  defecto: readonly string[],
): string[] {
  if (typeof window === "undefined") return [...defecto];
  try {
    const crudo = window.localStorage.getItem(clave);
    return normalizarColumnasVisibles(crudo ? JSON.parse(crudo) : null, validas, defecto);
  } catch {
    return [...defecto];
  }
}

export function guardarColumnasVisibles(clave: string, visibles: readonly string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(clave, JSON.stringify(visibles));
  } catch {
    // Almacenamiento no disponible (modo privado, cuota): la preferencia solo dura la sesión.
  }
}
