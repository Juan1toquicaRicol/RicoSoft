import { describe, expect, it } from "vitest";

import { agruparEnOtros, resumenSerie } from "./graficas";
import { ordenarPorGravedad } from "./indicadores-gerencial";

describe("agruparEnOtros", () => {
  it("con 5 o menos valores solo ordena de mayor a menor y quita los ceros", () => {
    expect(
      agruparEnOtros([
        { etiqueta: "A", valor: 10 },
        { etiqueta: "B", valor: 30 },
        { etiqueta: "C", valor: 0 },
      ]),
    ).toEqual([
      { etiqueta: "B", valor: 30 },
      { etiqueta: "A", valor: 10 },
    ]);
  });

  it("con más de 5 deja las 4 mayores y suma el resto en Otros", () => {
    const datos = [50, 40, 30, 20, 10, 5].map((valor, i) => ({ etiqueta: `C${i}`, valor }));
    const r = agruparEnOtros(datos);
    expect(r).toHaveLength(5);
    expect(r.slice(0, 4).map((d) => d.etiqueta)).toEqual(["C0", "C1", "C2", "C3"]);
    expect(r[4]).toEqual({ etiqueta: "Otros", valor: 15 });
    expect(r.reduce((s, d) => s + d.valor, 0)).toBe(155);
  });
});

describe("resumenSerie", () => {
  it("describe el mayor y el menor para lectores de pantalla", () => {
    const texto = resumenSerie(
      "Ventas",
      [
        { etiqueta: "Ene", valor: 5 },
        { etiqueta: "Feb", valor: 9 },
        { etiqueta: "Mar", valor: 2 },
      ],
      (v) => `$${v}`,
    );
    expect(texto).toBe("Ventas: 3 valores. Mayor Feb con $9; menor Mar con $2.");
  });

  it("sin datos lo dice en vez de inventar", () => {
    expect(resumenSerie("Ventas", [], String)).toBe("Ventas: sin datos.");
  });
});

describe("ordenarPorGravedad", () => {
  it("pone crítico y alto primero y respeta el orden entre iguales", () => {
    const r = ordenarPorGravedad([
      { id: "a", nivel: "bajo" as const },
      { id: "b", nivel: "critico" as const },
      { id: "c", nivel: "informativo" as const },
      { id: "d", nivel: "alto" as const },
      { id: "e", nivel: "critico" as const },
    ]);
    expect(r.map((x) => x.id)).toEqual(["b", "e", "d", "a", "c"]);
  });
});
