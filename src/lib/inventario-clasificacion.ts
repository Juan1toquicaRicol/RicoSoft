export interface ConClasificacion {
  descripcion: string | null;
  referencia: string | null;
  linea?: string | null;
  sublinea?: string | null;
}

const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/**
 * Filtra por similitud mientras se escribe: cada palabra del texto debe aparecer (sin distinguir
 * mayúsculas ni tildes) en la sublínea, el producto, la línea o la referencia. Texto vacío = todo.
 */
export function filtrarPorClasificacion<T extends ConClasificacion>(
  items: T[],
  texto: string,
): T[] {
  const palabras = normalizar(texto).split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return items;
  return items.filter((it) => {
    const pajar = normalizar(
      [it.sublinea, it.descripcion, it.linea, it.referencia].filter(Boolean).join(" "),
    );
    return palabras.every((p) => pajar.includes(p));
  });
}

/** Orden alfabético por sublínea (los sin sublínea al final), luego por producto. No muta. */
export function ordenarPorSublinea<T extends ConClasificacion>(items: T[]): T[] {
  const clave = (s: string | null | undefined) => (s ? normalizar(s) : null);
  return [...items].sort((a, b) => {
    const sa = clave(a.sublinea);
    const sb = clave(b.sublinea);
    if (sa !== sb) {
      if (sa === null) return 1;
      if (sb === null) return -1;
      const c = sa.localeCompare(sb, "es");
      if (c !== 0) return c;
    }
    return (clave(a.descripcion) ?? "").localeCompare(clave(b.descripcion) ?? "", "es");
  });
}
