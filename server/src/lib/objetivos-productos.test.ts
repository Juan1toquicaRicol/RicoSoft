import { describe, expect, it } from "vitest";
import { resumirProductosVendidos } from "./objetivos-productos";

const fila = (over: Partial<Parameters<typeof resumirProductosVendidos>[0][number]>) => ({
  itemRowId: 1,
  referencia: "R1",
  descripcion: "Producto",
  unidadMedida: "KG",
  cantidad: 100,
  neto: 1000,
  costo: 700,
  utilidad: 300,
  documentos: 2,
  clientes: 1,
  ...over,
});

describe("resumirProductosVendidos", () => {
  const filas = [
    fila({ itemRowId: 1, neto: 1000, costo: 700, utilidad: 300 }),
    fila({ itemRowId: 2, neto: 3000, costo: 2400, utilidad: 600 }),
    fila({ itemRowId: 3, neto: 1000, costo: 900, utilidad: 100 }),
  ];

  it("ordena por venta neta, calcula participación y margen contra el total del rango", () => {
    const { productos, totales } = resumirProductosVendidos(filas, 10, true);
    expect(productos.map((p) => p.itemRowId)).toEqual([2, 1, 3]);
    expect(productos[0]).toMatchObject({ participacionPct: 60, margenPct: 20 });
    expect(totales).toMatchObject({
      productos: 3,
      neto: 5000,
      costo: 4000,
      utilidad: 1000,
      margenPct: 20,
    });
  });

  it("recorta a `limite` pero los totales siguen siendo del rango completo", () => {
    const { productos, totales } = resumirProductosVendidos(filas, 1, true);
    expect(productos).toHaveLength(1);
    expect(totales.productos).toBe(3);
    expect(totales.cantidadProductosMostrados).toBe(1);
    expect(totales.neto).toBe(5000);
  });

  it("sin permiso de costos, costo/utilidad/margen salen en null (también en totales)", () => {
    const { productos, totales } = resumirProductosVendidos(filas, 10, false);
    expect(productos[0]).toMatchObject({ costo: null, utilidad: null, margenPct: null });
    expect(productos[0].participacionPct).toBe(60);
    expect(totales).toMatchObject({ costo: null, utilidad: null, margenPct: null, neto: 5000 });
  });

  it("sin ventas no divide por cero", () => {
    const r = resumirProductosVendidos([fila({ neto: 0, costo: 0, utilidad: 0 })], 10, true);
    expect(r.productos[0]).toMatchObject({ participacionPct: null, margenPct: null });
    expect(r.totales.margenPct).toBeNull();
    expect(resumirProductosVendidos([], 10, true).productos).toEqual([]);
  });

  it("margen negativo cuando se vendió por debajo del costo", () => {
    const r = resumirProductosVendidos(
      [fila({ neto: 1000, costo: 1200, utilidad: -200 })],
      10,
      true,
    );
    expect(r.productos[0].margenPct).toBe(-20);
  });
});
