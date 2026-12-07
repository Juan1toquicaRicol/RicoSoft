import { describe, expect, it } from "vitest";
import type { SaldoAbiertoSiesa } from "../modules/integraciones-siesa/siesa-financiero.service";
import {
  agruparTendencia,
  construirSnapshotsCartera,
  diaDeCorte,
  promesaVencida,
} from "./cobranza";

const ahora = new Date("2026-12-07T15:00:00Z");
const dia = 86_400_000;
const saldo = (o: Partial<SaldoAbiertoSiesa>): SaldoAbiertoSiesa => ({
  terceroRowId: 1,
  terceroNombre: "ACME",
  terceroNit: "900",
  vence: new Date(ahora.getTime() + 10 * dia),
  saldo: 100,
  ...o,
});

describe("construirSnapshotsCartera", () => {
  it("agrupa por cliente y reparte por antigüedad", () => {
    const r = construirSnapshotsCartera(
      [
        saldo({ saldo: 100, vence: new Date(ahora.getTime() - 5 * dia) }),
        saldo({ saldo: 50.555, vence: new Date(ahora.getTime() + 10 * dia) }),
        saldo({ saldo: 20, vence: new Date(ahora.getTime() + 100 * dia) }),
        saldo({ terceroRowId: 2, terceroNombre: "OTRO", saldo: 30 }),
      ],
      ahora,
    );
    const a = r.find((x) => x.clienteRowId === 1)!;
    expect(a).toMatchObject({ vencido: 100, dias0a30: 50.56, mas90: 20, documentos: 3 });
    expect(a.saldoTotal).toBe(170.56);
    expect(r).toHaveLength(2);
  });
  it("ignora saldos sin tercero y saldos a favor", () => {
    const r = construirSnapshotsCartera(
      [saldo({ terceroRowId: null }), saldo({ saldo: -40 }), saldo({ saldo: 0 })],
      ahora,
    );
    expect(r).toEqual([]);
  });
  it("usa un nombre por defecto si falta", () => {
    expect(
      construirSnapshotsCartera([saldo({ terceroNombre: null })], ahora)[0].clienteNombre,
    ).toBe("Cliente sin nombre");
  });
});

describe("diaDeCorte", () => {
  it("trunca a 00:00 UTC", () => {
    expect(diaDeCorte(ahora).toISOString()).toBe("2026-12-07T00:00:00.000Z");
  });
});

describe("agruparTendencia", () => {
  it("suma por día y ordena ascendente", () => {
    const t = agruparTendencia([
      { fecha: new Date("2026-12-02"), saldoTotal: 10, vencido: 1 },
      { fecha: new Date("2026-12-01"), saldoTotal: 5, vencido: 2 },
      { fecha: new Date("2026-12-02"), saldoTotal: 7.5, vencido: 0 },
    ]);
    expect(t.map((p) => p.fecha)).toEqual(["2026-12-01", "2026-12-02"]);
    expect(t[1]).toMatchObject({ saldoTotal: 17.5, vencido: 1, clientes: 2 });
  });
});

describe("promesaVencida", () => {
  it("solo PENDIENTE con fecha anterior al día de hoy", () => {
    expect(
      promesaVencida({ promesaEstado: "PENDIENTE", fechaPromesa: new Date("2026-12-06") }, ahora),
    ).toBe(true);
    expect(
      promesaVencida({ promesaEstado: "PENDIENTE", fechaPromesa: new Date("2026-12-07") }, ahora),
    ).toBe(false);
    expect(
      promesaVencida({ promesaEstado: "CUMPLIDA", fechaPromesa: new Date("2026-12-01") }, ahora),
    ).toBe(false);
    expect(promesaVencida({ promesaEstado: null, fechaPromesa: null }, ahora)).toBe(false);
  });
});
