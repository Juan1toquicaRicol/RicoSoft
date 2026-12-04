import { describe, it, expect } from "vitest";
import {
  aprobadoDesdeSiesa,
  determinarEstadoPedidoVentaSiesa,
  motivosRetencionSiesa,
  type FlagsPedidoVentaSiesa,
} from "./pedidos-venta-siesa";

const base: FlagsPedidoVentaSiesa = {
  indUltEstadoAprobado: true,
  indBackorderDocto: false,
  indBackorderLinea: false,
  indRetenidoMargen: false,
  indRetenidoCupo: false,
  indRetenidoMora: false,
  indRetenidoBloqueo: false,
  indRetenidoAnticipo: false,
  indRemisionado: false,
  indFacturado: false,
  cantPedida: 100,
  cantRemisionada: 0,
  cantFacturada: 0,
};

describe("determinarEstadoPedidoVentaSiesa", () => {
  it("Pendiente de aprobación: indUltEstadoAprobado === false, sin importar los demás flags", () => {
    expect(
      determinarEstadoPedidoVentaSiesa({
        ...base,
        indUltEstadoAprobado: false,
        indFacturado: true,
      }),
    ).toBe("Pendiente de aprobación");
  });

  it("Backorder: indBackorderDocto true", () => {
    expect(determinarEstadoPedidoVentaSiesa({ ...base, indBackorderDocto: true })).toBe(
      "Backorder",
    );
  });

  it("Backorder: indBackorderLinea true", () => {
    expect(determinarEstadoPedidoVentaSiesa({ ...base, indBackorderLinea: true })).toBe(
      "Backorder",
    );
  });

  it("Retenido: cualquiera de los 5 flags de retención en true", () => {
    expect(determinarEstadoPedidoVentaSiesa({ ...base, indRetenidoMargen: true })).toBe("Retenido");
    expect(determinarEstadoPedidoVentaSiesa({ ...base, indRetenidoCupo: true })).toBe("Retenido");
    expect(determinarEstadoPedidoVentaSiesa({ ...base, indRetenidoMora: true })).toBe("Retenido");
    expect(determinarEstadoPedidoVentaSiesa({ ...base, indRetenidoBloqueo: true })).toBe(
      "Retenido",
    );
    expect(determinarEstadoPedidoVentaSiesa({ ...base, indRetenidoAnticipo: true })).toBe(
      "Retenido",
    );
  });

  it("Remisionado/Facturado completo: indFacturado true", () => {
    expect(determinarEstadoPedidoVentaSiesa({ ...base, indFacturado: true })).toBe(
      "Remisionado/Facturado completo",
    );
  });

  it("Parcialmente facturado: cantFacturada > 0 y < cantPedida, sin indFacturado", () => {
    expect(
      determinarEstadoPedidoVentaSiesa({ ...base, cantFacturada: 40, cantRemisionada: 60 }),
    ).toBe("Parcialmente facturado");
  });

  it("Parcialmente remisionado: indRemisionado true, sin facturación", () => {
    expect(determinarEstadoPedidoVentaSiesa({ ...base, indRemisionado: true })).toBe(
      "Parcialmente remisionado",
    );
  });

  it("Parcialmente remisionado: cantRemisionada > 0 y < cantPedida, sin indRemisionado", () => {
    expect(determinarEstadoPedidoVentaSiesa({ ...base, cantRemisionada: 50 })).toBe(
      "Parcialmente remisionado",
    );
  });

  it("Aprobado: indUltEstadoAprobado true y ninguna otra condición aplica", () => {
    expect(determinarEstadoPedidoVentaSiesa(base)).toBe("Aprobado");
  });

  it("En proceso: fallback neutral cuando indUltEstadoAprobado es null", () => {
    expect(determinarEstadoPedidoVentaSiesa({ ...base, indUltEstadoAprobado: null })).toBe(
      "En proceso",
    );
  });

  it("precedencia: backorder gana sobre retenido y facturado", () => {
    expect(
      determinarEstadoPedidoVentaSiesa({
        ...base,
        indBackorderDocto: true,
        indRetenidoMargen: true,
        indFacturado: true,
      }),
    ).toBe("Backorder");
  });

  it("la retención NO bloquea: un pedido retenido ya facturado o remisionado muestra ese avance", () => {
    expect(
      determinarEstadoPedidoVentaSiesa({ ...base, indRetenidoCupo: true, indFacturado: true }),
    ).toBe("Remisionado/Facturado completo");
    expect(
      determinarEstadoPedidoVentaSiesa({
        ...base,
        indRetenidoMora: true,
        indRemisionado: true,
        cantRemisionada: 40,
      }),
    ).toBe("Parcialmente remisionado");
    expect(
      determinarEstadoPedidoVentaSiesa({
        ...base,
        indRetenidoMora: true,
        cantFacturada: 10,
      }),
    ).toBe("Parcialmente facturado");
  });

  it("motivosRetencionSiesa: nombra cada bandera activa y nada si no hay", () => {
    expect(motivosRetencionSiesa({ ...base })).toEqual([]);
    expect(
      motivosRetencionSiesa({ ...base, indRetenidoCupo: true, indRetenidoMora: true }),
    ).toEqual(["Cupo de crédito", "Mora"]);
    expect(motivosRetencionSiesa({ ...base, indRetenidoAnticipo: true })).toEqual(["Anticipo"]);
  });
});

describe("aprobadoDesdeSiesa (f430_ind_ult_estado_aprobado no es booleana)", () => {
  it("2 = aprobado (el valor de los PDV con fecha y usuario de aprobación)", () => {
    expect(aprobadoDesdeSiesa(2)).toBe(true);
  });
  it("0 y 1 = no aprobado; booleanos se aceptan tal cual", () => {
    expect(aprobadoDesdeSiesa(0)).toBe(false);
    expect(aprobadoDesdeSiesa(1)).toBe(false);
    expect(aprobadoDesdeSiesa(true)).toBe(true);
    expect(aprobadoDesdeSiesa(false)).toBe(false);
  });
  it("null u otro valor es desconocido, no se inventa", () => {
    expect(aprobadoDesdeSiesa(null)).toBeNull();
    expect(aprobadoDesdeSiesa(undefined)).toBeNull();
    expect(aprobadoDesdeSiesa(7)).toBeNull();
  });
  it("un PDV con valor 2 y remisionado deja de salir 'Pendiente de aprobación'", () => {
    const estado = determinarEstadoPedidoVentaSiesa({
      ...base,
      indUltEstadoAprobado: aprobadoDesdeSiesa(2),
      indRemisionado: true,
      cantRemisionada: 40,
    });
    expect(estado).toBe("Parcialmente remisionado");
    expect(
      determinarEstadoPedidoVentaSiesa({ ...base, indUltEstadoAprobado: aprobadoDesdeSiesa(0) }),
    ).toBe("Pendiente de aprobación");
  });
});
