import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  resolverCia: vi.fn(),
  leerSaldos: vi.fn(),
  deleteMany: vi.fn(),
  createMany: vi.fn(),
  tenants: vi.fn(),
}));

vi.mock("../../lib/siesa-tenant", () => ({ resolverCiaSiesa: m.resolverCia }));
vi.mock("../integraciones-siesa/siesa-financiero.service", () => ({
  leerSaldosAbiertosSiesa: m.leerSaldos,
}));
vi.mock("../../config/prisma", () => {
  const tx = { carteraSnapshot: { deleteMany: m.deleteMany, createMany: m.createMany } };
  return {
    prisma: {
      $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
      tenant: { findMany: m.tenants },
    },
  };
});

import { ejecutarCicloSnapshotCartera, tomarSnapshotCarteraTenant } from "./cobranza.service";

const ahora = new Date("2026-12-07T20:00:00Z");

beforeEach(() => vi.clearAllMocks());

describe("tomarSnapshotCarteraTenant", () => {
  it("devuelve null sin tocar Siesa si el tenant no tiene compañía", async () => {
    m.resolverCia.mockResolvedValue(null);
    expect(await tomarSnapshotCarteraTenant("t1", ahora)).toBeNull();
    expect(m.leerSaldos).not.toHaveBeenCalled();
  });

  it("reemplaza la foto del día solo de ese tenant", async () => {
    m.resolverCia.mockResolvedValue(1);
    m.leerSaldos.mockResolvedValue([
      {
        terceroRowId: 7,
        terceroNombre: "ACME",
        terceroNit: "1",
        vence: new Date("2026-12-20"),
        saldo: 500,
      },
    ]);
    const r = await tomarSnapshotCarteraTenant("t1", ahora);
    expect(r?.clientes).toBe(1);
    expect(m.leerSaldos).toHaveBeenCalledWith(1);
    expect(m.deleteMany).toHaveBeenCalledWith({
      where: { tenantId: "t1", fecha: new Date("2026-12-07T00:00:00Z") },
    });
    expect(m.createMany.mock.calls[0][0].data[0]).toMatchObject({
      tenantId: "t1",
      clienteRowId: 7,
      saldoTotal: 500,
    });
  });
});

describe("ejecutarCicloSnapshotCartera", () => {
  it("un tenant que falla no frena a los demás", async () => {
    m.tenants.mockResolvedValue([{ id: "a" }, { id: "b" }]);
    m.resolverCia.mockResolvedValue(1);
    m.leerSaldos.mockRejectedValueOnce(new Error("siesa caída")).mockResolvedValueOnce([]);
    const r = await ejecutarCicloSnapshotCartera();
    expect(r).toEqual({ tenants: 2, conError: 1 });
  });

  it("lanza si falla en todos", async () => {
    m.tenants.mockResolvedValue([{ id: "a" }]);
    m.resolverCia.mockResolvedValue(1);
    m.leerSaldos.mockRejectedValue(new Error("x"));
    await expect(ejecutarCicloSnapshotCartera()).rejects.toThrow();
  });
});
