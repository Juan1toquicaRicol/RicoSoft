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
