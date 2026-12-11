import { describe, expect, it } from "vitest";

import { construirSerieAnual, resolverAnioSerie } from "./ventas-siesa";

const AHORA = new Date(Date.UTC(2026, 11, 10)); // 10-dic-2026
const mes = (anio: number, m: number, neto: number) => ({
  anio,
  mes: m,
  bruto: neto,
  dscto: 0,
  neto,
  documentos: 1,
});

describe("resolverAnioSerie", () => {
  it("sin año o con un valor inválido usa el año actual", () => {
    for (const valor of [undefined, "", "abc", "26", ["2025"], "2026; DROP"]) {
      expect(resolverAnioSerie(valor, AHORA).anio).toBe(2026);
    }
  });

  it("acepta solo los últimos 5 años", () => {
    const { anio, aniosDisponibles } = resolverAnioSerie("2023", AHORA);
    expect(anio).toBe(2023);
    expect(aniosDisponibles).toEqual([2026, 2025, 2024, 2023, 2022]);
    expect(resolverAnioSerie("2021", AHORA).anio).toBe(2026);
    expect(resolverAnioSerie("2027", AHORA).anio).toBe(2026);
  });
});

describe("construirSerieAnual", () => {
  it("devuelve siempre enero a diciembre; meses sin facturas en 0", () => {
    const r = construirSerieAnual([mes(2025, 3, 100), mes(2025, 12, 50)], 2025, AHORA);
    expect(r.map((m) => m.mes)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(r[2].neto).toBe(100);
    expect(r[11].neto).toBe(50);
    expect(r[0]).toEqual({ mes: 1, neto: 0, bruto: 0, documentos: 0 });
  });

  it("no mezcla datos de otro año", () => {
    const r = construirSerieAnual([mes(2024, 5, 999)], 2025, AHORA);
    expect(r[4].neto).toBe(0);
  });

  it("en el año en curso los meses que no han llegado quedan en null, no en 0", () => {
    const enJulio = new Date(Date.UTC(2026, 6, 15));
    const r = construirSerieAnual([mes(2026, 7, 10)], 2026, enJulio);
    expect(r[6].neto).toBe(10);
    expect(r[7]).toEqual({ mes: 8, neto: null, bruto: null, documentos: null });
    expect(r[11].neto).toBeNull();
  });
});
