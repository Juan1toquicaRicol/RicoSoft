import { describe, expect, it } from "vitest";
import {
  diasCalendario,
  fechaValida,
  hoyColombiaComoDia,
  textoObligatorio,
  textoOpcional,
} from "./validacion";

describe("validación de Gestión Humana", () => {
  it("textoObligatorio recorta, exige contenido y respeta el máximo", () => {
    expect(textoObligatorio("  Ana ", 10)).toBe("Ana");
    expect(textoObligatorio("   ", 10)).toBeNull();
    expect(textoObligatorio(123, 10)).toBeNull();
    expect(textoObligatorio("x".repeat(11), 10)).toBeNull();
  });

  it("textoOpcional distingue vacío de inválido", () => {
    expect(textoOpcional(undefined, 5)).toBeNull();
    expect(textoOpcional("", 5)).toBeNull();
    expect(textoOpcional(" ok ", 5)).toBe("ok");
    expect(textoOpcional({}, 5)).toBeUndefined();
    expect(textoOpcional("demasiado", 5)).toBeUndefined();
  });

  it("fechaValida rechaza textos que no son fecha", () => {
    expect(fechaValida("abc")).toBeNull();
    expect(fechaValida(42)).toBeNull();
    expect(fechaValida("2026-12-10")?.toISOString()).toBe("2026-12-10T00:00:00.000Z");
  });

  it("hoyColombiaComoDia usa el día de Colombia (UTC-5)", () => {
    // 10 dic 22:00 en Colombia = 11 dic 03:00 UTC: sigue siendo 10 dic.
    expect(hoyColombiaComoDia(new Date("2026-12-11T03:00:00Z")).toISOString()).toBe(
      "2026-12-10T00:00:00.000Z",
    );
    expect(hoyColombiaComoDia(new Date("2026-12-11T05:00:00Z")).toISOString()).toBe(
      "2026-12-11T00:00:00.000Z",
    );
  });

  it("diasCalendario incluye ambos extremos", () => {
    const d = (s: string) => new Date(s);
    expect(diasCalendario(d("2026-12-10"), d("2026-12-10"))).toBe(1);
    expect(diasCalendario(d("2026-12-01"), d("2026-12-10"))).toBe(10);
    expect(diasCalendario(d("2026-12-31"), d("2027-01-01"))).toBe(2);
  });
});
