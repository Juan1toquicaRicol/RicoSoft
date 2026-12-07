import { describe, expect, it } from "vitest";
import { fechaCorta, porcentajeVencido } from "./use-cobranza";

describe("use-cobranza helpers", () => {
  it("fechaCorta recorta el ISO sin convertir zona horaria", () => {
    expect(fechaCorta("2026-12-07T00:00:00.000Z")).toBe("2026-12-07");
    expect(fechaCorta(null)).toBe("—");
  });
  it("porcentajeVencido con un decimal y sin dividir por cero", () => {
    expect(porcentajeVencido(200, 50)).toBe(25);
    expect(porcentajeVencido(300, 100)).toBe(33.3);
    expect(porcentajeVencido(0, 0)).toBe(0);
  });
});
