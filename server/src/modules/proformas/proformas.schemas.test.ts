import { describe, it, expect } from "vitest";
import {
  actualizarProformaSchema,
  actualizarConfiguracionComercialSchema,
  crearProformaSchema,
  LIMITE_CONSECUTIVO,
} from "./proformas.schemas";

const base = {
  clienteRowId: 450,
  clienteNombre: "Cliente Uno",
  items: [{ descripcion: "Producto", cantidad: 1, precioUnitario: 100 }],
};

describe("actualizarProformaSchema", () => {
  it("descarta cotizacionId y cotizacionIdExterno: la cotización de origen solo se fija al crear", () => {
    const r = actualizarProformaSchema.safeParse({
      ...base,
      cotizacionId: "11111111-1111-4111-8111-111111111111",
      cotizacionIdExterno: "COT-1",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data).not.toHaveProperty("cotizacionId");
      expect(r.data).not.toHaveProperty("cotizacionIdExterno");
    }
  });

  it("crear SÍ conserva la cotización de origen", () => {
    const r = crearProformaSchema.safeParse({
      ...base,
      cotizacionId: "11111111-1111-4111-8111-111111111111",
    });
    expect(r.success && r.data.cotizacionId).toBe("11111111-1111-4111-8111-111111111111");
  });
});

describe("tope del consecutivo", () => {
  it("rechaza un número manual por encima del límite", () => {
    expect(crearProformaSchema.safeParse({ ...base, numero: LIMITE_CONSECUTIVO + 1 }).success).toBe(
      false,
    );
    expect(crearProformaSchema.safeParse({ ...base, numero: LIMITE_CONSECUTIVO }).success).toBe(
      true,
    );
  });

  it("rechaza un siguiente consecutivo por encima del límite", () => {
    const cfg = {
      retencionFuentePct: 2.5,
      retencionIvaPct: 15,
      retencionIcaPct: 0.7,
    };
    expect(
      actualizarConfiguracionComercialSchema.safeParse({
        ...cfg,
        siguienteConsecutivoProforma: 2_147_483_647,
      }).success,
    ).toBe(false);
  });
});
