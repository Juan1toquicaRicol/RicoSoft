import { describe, expect, it } from "vitest";
import { enumeraVariosPedidos } from "./importaciones-documentacion-gmail";

describe("enumeraVariosPedidos", () => {
  it.each([
    "ANTICIPO IMP P452 P451-4 P451-3",
    "Solicitud de anticipo IMP 1637 1638",
    "anticipo IMP P452 / P451-4",
    "pago IMP 1637 y 1638",
  ])("reconoce la lista en «%s»", (texto) => {
    expect(enumeraVariosPedidos(texto)).toBe(true);
  });

  it.each([
    "RECIBO DE PAGO // IMP P452 // RICOL",
    "IMP 1632 // RICOL - TRICON // 561649",
    "IMP P451-4 documentos",
    "IMP 1632 2026",
    "Sin referencia de pedido 1637 1638",
  ])("un solo pedido en «%s»", (texto) => {
    expect(enumeraVariosPedidos(texto)).toBe(false);
  });
});
