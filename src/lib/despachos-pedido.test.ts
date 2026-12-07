import { describe, expect, it } from "vitest";

import { etiquetaPorRemision, remisionesSinDespacho } from "./despachos-pedido";

describe("remisionesSinDespacho", () => {
  const remisiones = [
    { remisionRowId: 1, anulada: false },
    { remisionRowId: 2, anulada: false },
    { remisionRowId: 3, anulada: true },
  ];
  it("excluye las anuladas y las que ya tienen despacho de origen REMISION", () => {
    expect(
      remisionesSinDespacho(remisiones, [{ origenTipo: "REMISION", siesaDocRowId: 1 }]),
    ).toEqual([2]);
  });
  it("un despacho de FACTURA con el mismo id no cuenta como remisión registrada", () => {
    expect(
      remisionesSinDespacho(remisiones, [{ origenTipo: "FACTURA", siesaDocRowId: 1 }]),
    ).toEqual([1, 2]);
  });
});

describe("etiquetaPorRemision", () => {
  it("remisionado = en despacho o despachado; sin remisión no afirma nada", () => {
    expect(etiquetaPorRemision("Remisionado completo")).toMatch(/despachado/);
    expect(etiquetaPorRemision("Parcialmente remisionado")).toMatch(/en despacho/);
    expect(etiquetaPorRemision("Sin remisionar")).toBeNull();
    expect(etiquetaPorRemision(undefined)).toBeNull();
  });
});
