import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const m = vi.hoisted(() => ({ datos: {} as Record<string, unknown>, loading: false, error: "" }));
vi.mock("@/hooks/use-objetivos", () => ({
  useProductosVendidosObjetivo: () => ({ datos: m.datos, loading: m.loading, error: m.error }),
}));

import { ProductosVendidosObjetivo } from "./productos-vendidos-objetivo";

const producto = {
  itemRowId: 1,
  referencia: "0002365",
  descripcion: "PEBDL LOTRENE Q1018H",
  unidadMedida: "KG",
  linea: "RESINA",
  sublinea: "LINEAL BUTENO",
  cantidad: 2500,
  neto: 5_000_000,
  participacionPct: 62.5,
  documentos: 4,
  clientes: 3,
  costo: 4_000_000,
  utilidad: 1_000_000,
  margenPct: 20,
};
const totales = {
  productos: 30,
  cantidadProductosMostrados: 1,
  neto: 8_000_000,
  costo: 6_400_000,
  utilidad: 1_600_000,
  margenPct: 20,
};
const render = () => renderToStaticMarkup(<ProductosVendidosObjetivo id="o1" />);

describe("ProductosVendidosObjetivo", () => {
  it("con permiso de costos muestra sublínea, producto, línea, margen y utilidad", () => {
    m.datos = { disponible: true, incluyeCostos: true, productos: [producto], totales };
    const html = render();
    for (const t of [
      "LINEAL BUTENO",
      "PEBDL LOTRENE Q1018H",
      "RESINA",
      "Utilidad",
      "Margen",
      "20,0%",
      "62,5%",
    ]) {
      expect(html).toContain(t);
    }
    expect(html).toContain("se muestran 1");
    expect(html).not.toContain("Facturas");
  });

  it("sin permiso de costos no pinta las columnas de costo, utilidad ni margen", () => {
    m.datos = {
      disponible: true,
      incluyeCostos: false,
      productos: [{ ...producto, costo: null, utilidad: null, margenPct: null }],
      totales: { ...totales, costo: null, utilidad: null, margenPct: null },
    };
    const html = render();
    expect(html).toContain("Venta neta");
    expect(html).not.toContain("Utilidad");
    expect(html).not.toContain("Margen");
    expect(html).not.toContain("Costo");
  });

  it("sin ventas y no disponible muestran su mensaje", () => {
    m.datos = { disponible: true, incluyeCostos: true, productos: [], totales };
    expect(render()).toContain("Sin ventas registradas en este período.");
    m.datos = { disponible: false, motivo: "Sin compañía Siesa." };
    expect(render()).toContain("Sin compañía Siesa.");
  });
});
