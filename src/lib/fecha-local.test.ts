import { describe, expect, it } from "vitest";
import {
  formatearFechaDia,
  formatearFechaDocumento,
  formatearHoraDocumento,
  hoyLocalISO,
} from "./fecha-local";

describe("formatearFechaDia", () => {
  it("una fecha guardada como medianoche UTC se muestra con el mismo día (sin retroceder)", () => {
    expect(formatearFechaDia("2026-10-06T00:00:00.000Z")).toBe("6/10/2026");
  });
});

describe("formatearFechaDocumento", () => {
  it("la fecha 'solo día' de Siesa (medianoche UTC) no retrocede un día", () => {
    expect(formatearFechaDocumento("2026-12-03T00:00:00.000Z")).toBe("3/12/2026");
  });
  it("un documento con hora real se formatea en zona local", () => {
    expect(formatearFechaDocumento(new Date(2026, 11, 3, 22, 0))).toBe("3/12/2026");
  });
});

describe("formatearHoraDocumento", () => {
  it("la hora de Siesa se muestra tal cual, sin desplazarla a otra zona", () => {
    expect(formatearHoraDocumento("2026-12-03T09:51:55.303Z")).toBe("09:51");
  });
});

describe("hoyLocalISO", () => {
  it("usa los componentes locales de la fecha", () => {
    expect(hoyLocalISO(new Date(2026, 9, 6, 23, 30))).toBe("2026-10-06");
    expect(hoyLocalISO(new Date(2026, 0, 5, 0, 5))).toBe("2026-01-05");
  });
});
