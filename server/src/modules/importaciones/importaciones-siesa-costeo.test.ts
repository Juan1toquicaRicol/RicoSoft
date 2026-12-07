import { describe, expect, it } from "vitest";
import {
  clasificarConceptoSiesa,
  compararCosteo,
  esDiferenciaRelevante,
  resumirCostosSiesa,
} from "./importaciones-siesa-costeo";

const c = (cptoId: string, costoLocal: number, moneda = "COP", costoDocumento = costoLocal) => ({
  cptoId,
  descripcion: null,
  moneda,
  costoDocumento,
  costoLocal,
});

describe("clasificarConceptoSiesa", () => {
  it("mapea los conceptos conocidos", () => {
    expect(clasificarConceptoSiesa("O-FP")).toBe("cif");
    expect(clasificarConceptoSiesa("O-FI")).toBe("cif");
    expect(clasificarConceptoSiesa("N-AR")).toBe("arancel");
    expect(clasificarConceptoSiesa("D-FN")).toBe("fletesNacionales");
    expect(clasificarConceptoSiesa("D-AG")).toBe("agenciamiento");
    expect(clasificarConceptoSiesa("D-NV")).toBe("otros");
    expect(clasificarConceptoSiesa("d-bg")).toBe("otros");
  });
});

describe("resumirCostosSiesa", () => {
  it("agrupa por columna y suma el CIF en USD (datos reales del IMP-413)", () => {
    const r = resumirCostosSiesa([
      c("O-FP", 90003375, "USD", 25715.25),
      c("O-FI", 2685375, "USD", 767.25),
      c("D-NV", 1428105),
    ]);
    expect(r.cifUsd).toBeCloseTo(26482.5);
    expect(r.porClave.cif).toBe(92688750);
    expect(r.porClave.otros).toBe(1428105);
    expect(r.totalCop).toBe(94116855);
  });
  it("sin conceptos USD el CIF en USD es null", () => {
    expect(resumirCostosSiesa([c("D-FN", 100)]).cifUsd).toBeNull();
  });
});

const rs = {
  valorCifCop: 92688750,
  arancelCop: 0,
  fletesNacionalesCop: 0,
  agenciamientoCop: 0,
  otrosCostosCop: 1428105,
  esProvisional: true,
};

describe("compararCosteo", () => {
  const siesa = resumirCostosSiesa([
    c("O-FP", 90003375, "USD", 25715.25),
    c("O-FI", 2685375, "USD", 767.25),
    c("D-NV", 1428105),
  ]);
  it("iguales: sin alertas y total comparable", () => {
    const r = compararCosteo(siesa, rs);
    expect(r.estado).toBe("COMPARADO");
    expect(r.provisional).toBe(true);
    expect(r.filas.some((f) => f.alerta)).toBe(false);
    expect(r.filas.at(-1)?.clave).toBe("total");
  });
  it("marca alerta cuando RicoSoft difiere de Siesa", () => {
    const r = compararCosteo(siesa, { ...rs, valorCifCop: 80000000 });
    const cif = r.filas.find((f) => f.clave === "cif")!;
    expect(cif.alerta).toBe(true);
    expect(cif.diferencia).toBe(80000000 - 92688750);
  });
  it("sin costeo en RicoSoft o sin costos en Siesa no inventa filas", () => {
    expect(compararCosteo(siesa, null).estado).toBe("SIN_COSTEO_RICOSOFT");
    expect(compararCosteo(resumirCostosSiesa([]), rs).estado).toBe("SIN_COSTOS_SIESA");
  });
  it("porcentaje null cuando Siesa es 0", () => {
    const r = compararCosteo(siesa, { ...rs, arancelCop: 5000 });
    expect(r.filas.find((f) => f.clave === "arancel")?.porcentaje).toBeNull();
  });
});

describe("esDiferenciaRelevante", () => {
  it("ignora diferencias pequeñas y de redondeo", () => {
    expect(esDiferenciaRelevante(1000000, 1000500)).toBe(false);
    expect(esDiferenciaRelevante(1000000, 1020000)).toBe(true);
    expect(esDiferenciaRelevante(0, 500)).toBe(false);
    expect(esDiferenciaRelevante(0, 5000)).toBe(true);
  });
});
