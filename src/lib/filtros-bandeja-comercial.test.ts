import { describe, it, expect } from "vitest";
import {
  ESTADOS_FILTRO_PEDIDO,
  FILTROS_VACIOS,
  contarFiltrosActivos,
  filtrosActivosVisibles,
  parametrosDeFiltros,
  periodoDe,
  rangoPeriodo,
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

  it("en Pedidos pide el día en UTC: Siesa guarda la fecha como medianoche UTC", () => {
    const p = parametrosDeFiltros("pedido", con({ desde: "2026-12-11", hasta: "2026-12-11" }));
    expect(p).toEqual({ desde: "2026-12-11T00:00:00Z", hasta: "2026-12-11T23:59:59.999Z" });
    // El pedido de «hoy» queda dentro del rango, sea cual sea la zona del servidor.
    const pedidoDeHoy = Date.parse("2026-12-11T00:00:00.000Z");
    expect(Date.parse(p.desde!)).toBeLessThanOrEqual(pedidoDeHoy);
    expect(Date.parse(p.hasta!)).toBeGreaterThanOrEqual(pedidoDeHoy);
  });

  it("en Proformas (fecha con hora real) usa el día local, incluido todo el 'hasta'", () => {
    expect(
      parametrosDeFiltros("proforma", con({ desde: "2026-11-01", hasta: "2026-11-30" })),
    ).toEqual({ desde: "2026-11-01T00:00:00", hasta: "2026-11-30T23:59:59.999" });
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

describe("periodos de un clic", () => {
  const hoy = new Date(2026, 0, 3); // 3 de enero: obliga a cruzar de mes y de año

  it("calcula cada rango con la fecha local", () => {
    expect(rangoPeriodo("todo", hoy)).toEqual({ desde: "", hasta: "" });
    expect(rangoPeriodo("hoy", hoy)).toEqual({ desde: "2026-01-03", hasta: "2026-01-03" });
    expect(rangoPeriodo("7dias", hoy)).toEqual({ desde: "2025-12-28", hasta: "2026-01-03" });
    expect(rangoPeriodo("mes", hoy)).toEqual({ desde: "2026-01-01", hasta: "2026-01-03" });
    expect(rangoPeriodo("mesPasado", hoy)).toEqual({ desde: "2025-12-01", hasta: "2025-12-31" });
  });

  it("reconoce el periodo elegido, y null si el rango se escribió a mano", () => {
    expect(periodoDe(FILTROS_VACIOS, hoy)).toBe("todo");
    expect(periodoDe(con({ ...rangoPeriodo("mesPasado", hoy) }), hoy)).toBe("mesPasado");
    expect(periodoDe(con({ desde: "2025-11-05" }), hoy)).toBeNull();
  });
});
