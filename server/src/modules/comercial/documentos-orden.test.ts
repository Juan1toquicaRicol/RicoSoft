import { describe, expect, it } from "vitest";
import { compararPorConsecutivoErpDesc, consecutivoDelNumeroErp } from "./documentos-orden";

const doc = (erp: string | null, fecha = "2026-12-01") => ({ erp, fecha: new Date(fecha) });

describe("consecutivoDelNumeroErp", () => {
  it("toma la parte numérica", () => {
    expect(consecutivoDelNumeroErp("PDV-56685")).toBe(56685);
    expect(consecutivoDelNumeroErp("PDV-9")).toBe(9);
  });
  it("sin número del CRM -> null", () => {
    expect(consecutivoDelNumeroErp(null)).toBeNull();
    expect(consecutivoDelNumeroErp("")).toBeNull();
    expect(consecutivoDelNumeroErp("sin número")).toBeNull();
  });
});

describe("compararPorConsecutivoErpDesc", () => {
  it("ordena de mayor a menor como número (PDV-10 por encima de PDV-9)", () => {
    const orden = [doc("PDV-9"), doc("PDV-56685"), doc("PDV-10"), doc("PDV-56684")]
      .sort(compararPorConsecutivoErpDesc)
      .map((d) => d.erp);
    expect(orden).toEqual(["PDV-56685", "PDV-56684", "PDV-10", "PDV-9"]);
  });

  it("los pedidos sin número del CRM van al final, del más reciente al más antiguo", () => {
    const orden = [
      doc(null, "2026-11-01"),
      doc("PDV-5", "2026-01-01"),
      doc(null, "2026-12-01"),
      doc("PDV-7", "2026-01-02"),
    ]
      .sort(compararPorConsecutivoErpDesc)
      .map((d) => [d.erp, d.fecha.toISOString().slice(0, 10)]);
    expect(orden).toEqual([
      ["PDV-7", "2026-01-02"],
      ["PDV-5", "2026-01-01"],
      [null, "2026-12-01"],
      [null, "2026-11-01"],
    ]);
  });
});
