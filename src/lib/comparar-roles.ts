export interface DiferenciaRoles {
  soloA: string[];
  soloB: string[];
  comunes: string[];
}

/** Compara los permisos de dos roles (códigos), ordenados alfabéticamente. */
export function compararPermisos(a: string[], b: string[]): DiferenciaRoles {
  const A = new Set(a);
  const B = new Set(b);
  const ordenar = (xs: string[]) => [...xs].sort((x, y) => x.localeCompare(y));
  return {
    soloA: ordenar([...A].filter((c) => !B.has(c))),
    soloB: ordenar([...B].filter((c) => !A.has(c))),
    comunes: ordenar([...A].filter((c) => B.has(c))),
  };
}
