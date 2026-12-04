import { describe, expect, it } from "vitest";
import {
  FILTROS_FACTURAS_VACIOS,
  contarFiltrosFacturas,
  parametrosFiltrosFacturas,
} from "./filtros-facturas";

describe("filtros de la bandeja de facturas", () => {
  it("sin filtros: cero activos y ningún parámetro", () => {
    expect(contarFiltrosFacturas(FILTROS_FACTURAS_VACIOS)).toBe(0);
    expect(parametrosFiltrosFacturas(FILTROS_FACTURAS_VACIOS)).toEqual({});
  });

  it("cuenta y envía solo los filtros con valor, recortados; los espacios no cuentan", () => {
    const f = { ...FILTROS_FACTURAS_VACIOS, cliente: " colplast ", vendedor: "   ", valorMin: "0" };
    expect(contarFiltrosFacturas(f)).toBe(2);
    expect(parametrosFiltrosFacturas(f)).toEqual({ cliente: "colplast", valorMin: "0" });
  });
});
