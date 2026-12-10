import { describe, expect, it } from "vitest";
import {
  clasificarHitoIa,
  fechaDeDetalleAuditoria,
  resumirHitosIa,
  type EntradaHitoIa,
} from "./importaciones-hito-ia-informe";

const hito = (origen: string, fecha: string) => ({ origen, fecha: new Date(`${fecha}T00:00:00Z`) });

describe("informe de hitos creados por IA", () => {
  it("clasifica conservado, corregido (otra fecha u otro origen) y eliminado", () => {
    const base = { fechaAuditada: "2026-12-07" };
    expect(clasificarHitoIa({ ...base, hito: hito("Lectura IA", "2026-12-07") })).toBe(
      "conservado",
    );
    expect(clasificarHitoIa({ ...base, hito: hito("Lectura IA", "2026-12-08") })).toBe("corregido");
    expect(clasificarHitoIa({ ...base, hito: hito("Manual", "2026-12-07") })).toBe("corregido");
    expect(clasificarHitoIa({ ...base, hito: null })).toBe("eliminado");
  });
  it("sin fecha auditada, solo el origen decide", () => {
    expect(clasificarHitoIa({ fechaAuditada: null, hito: hito("Lectura IA", "2026-12-07") })).toBe(
      "conservado",
    );
  });
  it("resume y calcula la tasa de intervención humana", () => {
    const e: EntradaHitoIa[] = [
      { fechaAuditada: "2026-12-07", hito: hito("Lectura IA", "2026-12-07") },
      { fechaAuditada: "2026-12-07", hito: null },
      { fechaAuditada: "2026-12-07", hito: hito("Manual", "2026-12-09") },
      { fechaAuditada: "2026-12-07", hito: hito("Lectura IA", "2026-12-07") },
    ];
    expect(resumirHitosIa(e)).toEqual({
      total: 4,
      conservados: 2,
      corregidos: 1,
      eliminados: 1,
      tasaIntervencion: 0.5,
    });
    expect(resumirHitosIa([]).tasaIntervencion).toBeNull();
  });
  it("lee la fecha del detalle de la auditoría", () => {
    expect(
      fechaDeDetalleAuditoria("En tránsito hacia Ricol 2026-12-07 leído por IA de COMODATO.pdf."),
    ).toBe("2026-12-07");
    expect(fechaDeDetalleAuditoria(null)).toBeNull();
  });
});
