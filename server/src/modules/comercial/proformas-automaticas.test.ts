import { describe, expect, it } from "vitest";

import {
  decidirProformaAutomatica,
  type PedidoParaProformaAutomatica,
} from "./proformas-automaticas";

const base: PedidoParaProformaAutomatica = {
  condicionPagoCodigo: "CON",
  estado: "LISTO_PARA_ERP",
  proformaId: null,
};

describe("decidirProformaAutomatica", () => {
  it("genera cuando la condición coincide con la disparadora del tenant", () => {
    expect(decidirProformaAutomatica(base, "CON")).toEqual({ generar: true });
  });

  it("no genera si el tenant no tiene condición disparadora configurada", () => {
    expect(decidirProformaAutomatica(base, null)).toEqual({
      generar: false,
      motivo: "SIN_CONDICION_DISPARADORA",
    });
  });

  it("no genera si la condición del pedido es otra (p. ej. 60D)", () => {
    expect(decidirProformaAutomatica({ ...base, condicionPagoCodigo: "60D" }, "CON")).toEqual({
      generar: false,
      motivo: "CONDICION_NO_COINCIDE",
    });
  });

  it("no genera si el pedido no tiene condición de pago", () => {
    expect(decidirProformaAutomatica({ ...base, condicionPagoCodigo: null }, "CON")).toEqual({
      generar: false,
      motivo: "CONDICION_NO_COINCIDE",
    });
  });

  it("no genera si el pedido ya tiene proforma (evita duplicados)", () => {
    expect(decidirProformaAutomatica({ ...base, proformaId: "p1" }, "CON")).toEqual({
      generar: false,
      motivo: "YA_TIENE_PROFORMA",
    });
  });

  it("no genera para pedidos anulados aunque coincida la condición", () => {
    expect(decidirProformaAutomatica({ ...base, estado: "ANULADO" }, "CON")).toEqual({
      generar: false,
      motivo: "PEDIDO_ANULADO",
    });
  });

  it("tolera espacios de relleno de Siesa (CHAR)", () => {
    expect(decidirProformaAutomatica({ ...base, condicionPagoCodigo: "CON " }, "CON")).toEqual({
      generar: true,
    });
  });
});
