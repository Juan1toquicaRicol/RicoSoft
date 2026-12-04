import { describe, it, expect } from "vitest";
import {
  cantidadesAFacturar,
  cantidadesRemisionadas,
  retencionesDeCliente,
} from "./pedidos-proforma";

describe("cantidadesAFacturar", () => {
  it("con remisiones factura lo remisionado (parcial)", () => {
    expect(cantidadesAFacturar([2000], [250])).toEqual([250]);
  });

  it("completamente remisionado factura lo remisionado", () => {
    expect(cantidadesAFacturar([2000], [2000])).toEqual([2000]);
  });

  it("sin remisiones factura lo pedido", () => {
    expect(cantidadesAFacturar([2000], [0])).toEqual([2000]);
  });

  it("sin vínculo con Siesa factura lo pedido", () => {
    expect(cantidadesAFacturar([2000], null)).toEqual([2000]);
  });
});

const porcentajes = { retencionFuentePct: 2.5, retencionIvaPct: 15, retencionIcaPct: 0.7 };

describe("cantidadesRemisionadas", () => {
  it("empareja por posición cuando el ítem coincide", () => {
    expect(
      cantidadesRemisionadas(
        [{ itemRowId: 7265 }, { itemRowId: 9001 }],
        [
          { itemRowId: 7265, cantidadRemisionada: 250 },
          { itemRowId: 9001, cantidadRemisionada: 0 },
        ],
      ),
    ).toEqual([250, 0]);
  });

  it("si el número de líneas no coincide devuelve null", () => {
    expect(
      cantidadesRemisionadas(
        [{ itemRowId: 1 }],
        [
          { itemRowId: 1, cantidadRemisionada: 1 },
          { itemRowId: 2, cantidadRemisionada: 1 },
        ],
      ),
    ).toBeNull();
  });

  it("si un ítem no coincide en su posición devuelve null", () => {
    expect(
      cantidadesRemisionadas([{ itemRowId: 1 }], [{ itemRowId: 2, cantidadRemisionada: 1 }]),
    ).toBeNull();
  });
});

describe("retencionesDeCliente", () => {
  it("aplica solo lo que Siesa tiene para el cliente, con los porcentajes de la empresa", () => {
    expect(retencionesDeCliente(new Map([[1, true]]), porcentajes)).toEqual({
      aplicaRetencion: true,
      retencionPct: 2.5,
      aplicaRetencionIva: false,
      retencionIvaPct: 15,
      aplicaIca: false,
      icaPct: 0.7,
    });
  });

  it("ICA de Yumbo cuenta como ICA", () => {
    expect(retencionesDeCliente(new Map([[34, true]]), porcentajes).aplicaIca).toBe(true);
  });

  it("CREE no tiene campo en la proforma y no activa nada", () => {
    const r = retencionesDeCliente(new Map([[80, true]]), porcentajes);
    expect(r.aplicaRetencion).toBe(false);
    expect(r.aplicaRetencionIva).toBe(false);
    expect(r.aplicaIca).toBe(false);
  });
});
