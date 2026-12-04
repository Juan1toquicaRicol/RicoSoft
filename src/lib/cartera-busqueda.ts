/**
 * Término con el que se busca al cliente en la pantalla Cartera: su NIT sin dígito de
 * verificación (Siesa puede guardarlo con o sin "-DV") o, si no hay NIT, su nombre.
 */
export function terminoBusquedaCartera(
  nit?: string | null,
  nombre?: string | null,
): string | undefined {
  const base = nit?.split("-")[0]?.trim();
  return base || nombre?.trim() || undefined;
}
