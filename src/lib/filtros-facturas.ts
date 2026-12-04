/** Filtros avanzados de la bandeja de Facturas de venta (Gestión Comercial). */
export interface FiltrosFacturas {
  cliente: string;
  vendedor: string;
  /** YYYY-MM-DD */
  desde: string;
  /** YYYY-MM-DD */
  hasta: string;
  /** Valor neto (sin IVA). */
  valorMin: string;
  valorMax: string;
}

export const FILTROS_FACTURAS_VACIOS: FiltrosFacturas = {
  cliente: "",
  vendedor: "",
  desde: "",
  hasta: "",
  valorMin: "",
  valorMax: "",
};

/** Cuántos filtros avanzados hay puestos (los espacios solos no cuentan). */
export function contarFiltrosFacturas(f: FiltrosFacturas): number {
  return Object.values(f).filter((v) => v.trim() !== "").length;
}

/** Parámetros de query: solo los filtros con valor, recortados. */
export function parametrosFiltrosFacturas(f: FiltrosFacturas): Record<string, string> {
  const params: Record<string, string> = {};
  for (const [clave, valor] of Object.entries(f)) {
    const limpio = valor.trim();
    if (limpio !== "") params[clave] = limpio;
  }
  return params;
}
