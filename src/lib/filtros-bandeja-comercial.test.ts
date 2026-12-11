import { describe, it, expect } from "vitest";
import {
  ESTADOS_FILTRO_PEDIDO,
  FILTROS_VACIOS,
  contarFiltrosActivos,
  filtrosActivosVisibles,
  parametrosDeFiltros,
  type FiltrosBandeja,
} from "./filtros-bandeja-comercial";

const con = (over: Partial<FiltrosBandeja>): FiltrosBandeja => ({ ...FILTROS_VACIOS, ...over });

describe("filtrosActivosVisibles", () => {
  const fmt = (n: number) => `$${n}`;
  it("sin filtros no muestra nada", () => {
    expect(filtrosActivosVisibles(FILTROS_VACIOS, fmt)).toEqual([]);
  });
  it("lista solo los filtros con valor, con su etiqueta", () => {
    const r = filtrosActivosVisibles(
      con({ cliente: " Colplast ", estado: "Retenido", desde: "2026-12-01", valorMin: "500" }),
      fmt,
    );
    expect(r).toEqual([
      { campo: "cliente", etiqueta: "Cliente: Colplast" },
      { campo: "estado", etiqueta: "Estado: Retenido" },
      { campo: "desde", etiqueta: "Desde 01/12/2026" },
      { campo: "valorMin", etiqueta: "Valor ≥ $500" },
    ]);
  });
});

describe("filtros de la bandeja comercial", () => {
  it("el filtro de estado de Pedidos ofrece las etapas del pedido, en orden", () => {
    expect(ESTADOS_FILTRO_PEDIDO.slice(0, 6)).toEqual([
      "Pedido Creado",
      "Cantidad Comprometida",
      "Remisionado Parcialmente",
      "Remisionado",
      "Facturado Parcialmente",
      "Facturado",
    ]);
  });

  it("sin filtros no envía nada", () => {
    expect(parametrosDeFiltros("pedido", FILTROS_VACIOS)).toEqual({});
    expect(contarFiltrosActivos(FILTROS_VACIOS)).toBe(0);
  });

  it("cuenta solo los filtros con valor", () => {
    expect(
      contarFiltrosActivos(con({ cliente: "Acme", estado: "Facturado", vendedor: "  " })),
    ).toBe(2);
  });

  it("el estado de Pedidos va como estadoPedido (el visible); el de Proformas como estado", () => {
    expect(parametrosDeFiltros("pedido", con({ estado: "Facturado" }))).toEqual({
      estadoPedido: "Facturado",
    });
    expect(parametrosDeFiltros("proforma", con({ estado: "ACEPTADA" }))).toEqual({
      estado: "ACEPTADA",
    });
  });

  it("la fecha 'hasta' incluye todo ese día", () => {
    expect(
      parametrosDeFiltros("pedido", con({ desde: "2026-11-01", hasta: "2026-11-30" })),
    ).toEqual({
      desde: "2026-11-01T00:00:00",
      hasta: "2026-11-30T23:59:59.999",
    });
  });

  it("valores numéricos inválidos o negativos se ignoran", () => {
    expect(parametrosDeFiltros("pedido", con({ valorMin: "1000", valorMax: "abc" }))).toEqual({
      valorMin: 1000,
    });
    expect(parametrosDeFiltros("pedido", con({ valorMin: "-5" }))).toEqual({});
  });

  it("la proforma de origen solo aplica a Pedidos y debe ser un entero positivo", () => {
    expect(parametrosDeFiltros("pedido", con({ proforma: "77" }))).toEqual({ proformaNumero: 77 });
    expect(parametrosDeFiltros("proforma", con({ proforma: "77" }))).toEqual({});
    expect(parametrosDeFiltros("pedido", con({ proforma: "7.5" }))).toEqual({});
  });

  it("recorta espacios de cliente y vendedor", () => {
    expect(parametrosDeFiltros("pedido", con({ cliente: " Acme ", vendedor: " Luz " }))).toEqual({
      cliente: "Acme",
      vendedorNombre: "Luz",
    });
  });
});
