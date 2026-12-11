import { describe, expect, it } from "vitest";
import { destinoDeEnlace } from "./enlaces";

describe("destinoDeEnlace", () => {
  it("deja igual un enlace sin filtros", () => {
    expect(destinoDeEnlace("/despachos/abc")).toEqual({ to: "/despachos/abc" });
  });

  it("separa la ruta de los filtros", () => {
    expect(destinoDeEnlace("/facturas?estado=Pendiente")).toEqual({
      to: "/facturas",
      search: { estado: "Pendiente" },
    });
  });

  it("decodifica valores con espacios y acentos", () => {
    expect(destinoDeEnlace("/comercial/gestion?estado=Cantidad%20Comprometida")).toEqual({
      to: "/comercial/gestion",
      search: { estado: "Cantidad Comprometida" },
    });
  });

  it("ignora un signo ? sin filtros", () => {
    expect(destinoDeEnlace("/facturas?")).toEqual({ to: "/facturas" });
  });
});
