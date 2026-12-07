import { describe, expect, it } from "vitest";
import { filtrarPorClasificacion, ordenarPorSublinea } from "./inventario-clasificacion";

const it_ = (descripcion: string, sublinea: string | null, linea: string | null = "RESINA") => ({
  descripcion,
  referencia: "R-" + descripcion.slice(0, 2),
  linea,
  sublinea,
});

describe("ordenarPorSublinea", () => {
  it("ordena alfabético por sublínea, luego producto, y deja sin sublínea al final", () => {
    const r = ordenarPorSublinea([
      it_("Zeta", "PP HOMO"),
      it_("Sin", null),
      it_("Beta", "ALTA PELICULA"),
      it_("Alfa", "PP HOMO"),
      it_("Ñandú", "ÁRBOL"),
    ]);
    expect(r.map((x) => x.descripcion)).toEqual(["Beta", "Ñandú", "Alfa", "Zeta", "Sin"]);
  });

  it("no muta la lista original", () => {
    const lista = [it_("B", "B"), it_("A", "A")];
    ordenarPorSublinea(lista);
    expect(lista[0].descripcion).toBe("B");
  });
});

describe("filtrarPorClasificacion", () => {
  const lista = [
    it_("PEBDL LOTRENE Q1018H", "LINEAL BUTENO"),
    it_("MB verde", "COLORES PERSONALIZADOS", "MASTERBATCH"),
  ];

  it("texto vacío devuelve todo", () => {
    expect(filtrarPorClasificacion(lista, "  ")).toHaveLength(2);
  });

  it("busca por sublínea, línea o producto, sin tildes ni mayúsculas", () => {
    expect(filtrarPorClasificacion(lista, "lineal")).toHaveLength(1);
    expect(filtrarPorClasificacion(lista, "masterbatch")).toHaveLength(1);
    expect(filtrarPorClasificacion(lista, "LOTRENE")).toHaveLength(1);
  });

  it("todas las palabras deben coincidir", () => {
    expect(filtrarPorClasificacion(lista, "resina buteno")).toHaveLength(1);
    expect(filtrarPorClasificacion(lista, "resina colores")).toHaveLength(0);
  });
});
