import type { ProductoVendidoRangoSiesa } from "../modules/integraciones-siesa/siesa-ventas.service";

export interface ProductoVendidoObjetivo extends Omit<
  ProductoVendidoRangoSiesa,
  "costo" | "utilidad"
> {
  /** null cuando el usuario no puede ver costos. */
  costo: number | null;
  utilidad: number | null;
  /** % de la venta neta total del rango (1 decimal); null si no hubo venta. */
  participacionPct: number | null;
  /** utilidad / neto (1 decimal); null si no hay venta neta que dividir. */
  margenPct: number | null;
}

export interface ResumenProductosVendidos {
  productos: ProductoVendidoObjetivo[];
  totales: {
    productos: number;
    cantidadProductosMostrados: number;
    neto: number;
    costo: number | null;
    utilidad: number | null;
    margenPct: number | null;
  };
}

const redondear1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Ordena por venta neta (los más vendidos primero), recorta a `limite` y calcula participación y
 * margen. Los totales son del RANGO COMPLETO (todos los productos), no solo de los mostrados, para
 * que la participación sea contra lo realmente vendido. Si `incluirCostos` es false (el usuario no
 * puede ver costos), costo/utilidad/margen salen en null y los totales también. Función pura.
 */
export function resumirProductosVendidos(
  filas: ProductoVendidoRangoSiesa[],
  limite: number,
  incluirCostos: boolean,
): ResumenProductosVendidos {
  const neto = filas.reduce((a, f) => a + f.neto, 0);
  const costo = filas.reduce((a, f) => a + f.costo, 0);
  const utilidad = filas.reduce((a, f) => a + f.utilidad, 0);
  const productos = [...filas]
    .sort((a, b) => b.neto - a.neto || a.itemRowId - b.itemRowId)
    .slice(0, limite)
    .map((f) => ({
      ...f,
      costo: incluirCostos ? f.costo : null,
      utilidad: incluirCostos ? f.utilidad : null,
      participacionPct: neto > 0 ? redondear1((f.neto / neto) * 100) : null,
      margenPct: incluirCostos && f.neto > 0 ? redondear1((f.utilidad / f.neto) * 100) : null,
    }));
  return {
    productos,
    totales: {
      productos: filas.length,
      cantidadProductosMostrados: productos.length,
      neto,
      costo: incluirCostos ? costo : null,
      utilidad: incluirCostos ? utilidad : null,
      margenPct: incluirCostos && neto > 0 ? redondear1((utilidad / neto) * 100) : null,
    },
  };
}
