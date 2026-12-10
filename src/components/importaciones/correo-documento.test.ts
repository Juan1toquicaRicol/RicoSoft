import { describe, expect, it } from "vitest";
import { fechaHoraCorreo, formatoTamano } from "./correo-documento";

describe("formatoTamano", () => {
  it("formatea bytes, KB y MB", () => {
    expect(formatoTamano(512)).toBe("512 B");
    expect(formatoTamano(17040)).toMatch(/^16,6 KB$/);
    expect(formatoTamano(1209563)).toMatch(/^1,2 MB$/);
  });
  it("un valor inválido no rompe", () => {
    expect(formatoTamano(-1)).toBe("—");
    expect(formatoTamano(Number.NaN)).toBe("—");
  });
});

describe("fechaHoraCorreo", () => {
  it("una fecha inválida muestra —", () => {
    expect(fechaHoraCorreo("no es fecha")).toBe("—");
    expect(fechaHoraCorreo("2026-12-09T19:48:24.000Z")).not.toBe("—");
  });
});
