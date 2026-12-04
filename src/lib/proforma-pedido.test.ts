import { describe, expect, it } from "vitest";
import {
  cuerpoEdicionProforma,
  validarEdicionProforma,
  type RetencionesEdicion,
} from "./proforma-pedido";

const ret: RetencionesEdicion = {
  aplicaRetencion: true,
  retencionPct: "2.5",
  aplicaRetencionIva: false,
  retencionIvaPct: "15",
  aplicaIca: false,
  icaPct: "0.7",
};
const lineas = [{ id: "i1", descripcion: "Producto", cantidad: "250" }];

describe("validarEdicionProforma", () => {
  it("datos válidos no dan errores", () => {
    expect(validarEdicionProforma(lineas, ret)).toEqual([]);
  });

  it("cantidad vacía, cero o negativa es un error", () => {
    for (const cantidad of ["", "0", "-3", "abc"]) {
      expect(validarEdicionProforma([{ ...lineas[0], cantidad }], ret)).toHaveLength(1);
    }
  });

  it("un porcentaje fuera de 0-100 o vacío es un error", () => {
    expect(validarEdicionProforma(lineas, { ...ret, retencionPct: "150" })).toHaveLength(1);
    expect(validarEdicionProforma(lineas, { ...ret, icaPct: "" })).toHaveLength(1);
  });
});

describe("cuerpoEdicionProforma", () => {
  it("convierte textos a números y arma retenciones e ítems", () => {
    expect(cuerpoEdicionProforma(lineas, ret)).toEqual({
      retenciones: {
        aplicaRetencion: true,
        retencionPct: 2.5,
        aplicaRetencionIva: false,
        retencionIvaPct: 15,
        aplicaIca: false,
        icaPct: 0.7,
      },
      items: [{ id: "i1", cantidad: 250 }],
    });
  });
});
