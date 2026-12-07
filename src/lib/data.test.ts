import { describe, expect, it } from "vitest";

import { formatCantidadKgTon } from "./data";

describe("formatCantidadKgTon", () => {
  it("kilos y, a continuación, toneladas desde 1.000 kg", () => {
    expect(formatCantidadKgTon(37400, "KG")).toBe("37.400 kg · 37,4 t");
    expect(formatCantidadKgTon(1000, "kg")).toBe("1.000 kg · 1 t");
  });

  it("por debajo de 1.000 kg solo kilos", () => {
    expect(formatCantidadKgTon(950, "KG")).toBe("950 kg");
    expect(formatCantidadKgTon(0, "KG")).toBe("0 kg");
  });

  it("otras unidades o sin unidad: número completo sin toneladas", () => {
    expect(formatCantidadKgTon(5000, "UN")).toBe("5.000 UN");
    expect(formatCantidadKgTon(5000, null)).toBe("5.000");
  });
});

import { formatCantidadPeso } from "./data";

describe("formatCantidadPeso", () => {
  it("KG: kilos bajo 1.000 y toneladas con hasta 2 decimales desde 1.000", () => {
    expect(formatCantidadPeso(850, "KG")).toBe("850 kg");
    expect(formatCantidadPeso(999.5, "kg")).toBe("999,5 kg");
    expect(formatCantidadPeso(1000, "KG")).toBe("1 t");
    expect(formatCantidadPeso(1050, "KG")).toBe("1,05 t");
    expect(formatCantidadPeso(37400, "KG")).toBe("37,4 t");
  });
  it("otras unidades completas y sin unidad solo el número", () => {
    expect(formatCantidadPeso(1250, "UN")).toBe("1.250 UN");
    expect(formatCantidadPeso(12, null)).toBe("12");
  });
});
