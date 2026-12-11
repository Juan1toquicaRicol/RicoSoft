/**
 * Convierte el `enlace` de una notificación o de un ítem de la bandeja
 * ("/facturas?estado=Pendiente") en el destino que entiende el router:
 * ruta + filtros por separado. Con el texto completo en `to`, el router
 * trataría "?estado=..." como parte de la ruta y no aplicaría el filtro.
 */
export function destinoDeEnlace(enlace: string): { to: string; search?: Record<string, string> } {
  const corte = enlace.indexOf("?");
  if (corte === -1) return { to: enlace };
  const to = enlace.slice(0, corte);
  const search = Object.fromEntries(new URLSearchParams(enlace.slice(corte + 1)));
  return Object.keys(search).length > 0 ? { to, search } : { to };
}
