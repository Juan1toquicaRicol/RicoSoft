import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  lotesFind: vi.fn(),
  expUpdate: vi.fn(async (a: unknown) => a),
  hitoDelete: vi.fn(async (_a: unknown) => ({ count: 1 })),
  histCreate: vi.fn(async (a: unknown) => a),
}));

vi.mock("../../config/prisma", () => {
  const prisma = {
    loteImportacion: { findMany: m.lotesFind, findFirst: async () => null },
    expedienteAduanero: { updateMany: m.expUpdate },
    loteImportacionHito: { deleteMany: m.hitoDelete },
    importacionHistorial: { create: m.histCreate },
    $transaction: async (arg: unknown) =>
      typeof arg === "function" ? arg(prisma) : Promise.all(arg as unknown[]),
  };
  return { prisma };
});
vi.mock("./importaciones-adjuntos-correo", () => ({ ORIGEN_CORREO: "correo" }));

import { conciliarAduana } from "./importaciones-conciliacion-aduana";
import { ORIGEN_HITO_IA } from "./importaciones-hito-transito-ia";

const hito = (fecha: string, origen: string = ORIGEN_HITO_IA) => ({
  id: "h-1",
  tipo: "TRANSITO_HACIA_PLANTA",
  fecha: new Date(fecha),
  origen,
});
const lote = (estado: string, hitos: ReturnType<typeof hito>[] = []) => ({
  id: "l-1",
  blAwb: "BL1",
  expediente: { id: "e-1", estado, fechaLevante: new Date("2026-12-09") },
  hitos,
});

beforeEach(() => {
  for (const f of Object.values(m)) f.mockClear();
});

describe("conciliarAduana", () => {
  it("marca Levantado y retira el tránsito leído por IA anterior al levante, solo del tenant", async () => {
    m.lotesFind.mockResolvedValue([lote("En trámite", [hito("2026-12-07")])]);
    expect(await conciliarAduana("t-1", "o-1")).toBe(2);
    expect(m.lotesFind.mock.calls[0][0].where).toMatchObject({
      tenantId: "t-1",
      ordenCompraId: "o-1",
    });
    expect(m.expUpdate.mock.calls[0][0]).toMatchObject({
      where: { id: "e-1", tenantId: "t-1" },
      data: { estado: "Levantado" },
    });
    expect(m.hitoDelete.mock.calls[0][0]).toMatchObject({
      where: { id: "h-1", tenantId: "t-1", origen: ORIGEN_HITO_IA },
    });
    expect(m.histCreate).toHaveBeenCalledTimes(2);
  });

  it("nunca retira un hito registrado por una persona", async () => {
    m.lotesFind.mockResolvedValue([lote("Levantado", [hito("2026-12-07", "Manual")])]);
    expect(await conciliarAduana("t-1", "o-1")).toBe(0);
    expect(m.hitoDelete).not.toHaveBeenCalled();
  });

  it("con datos coherentes no escribe nada", async () => {
    m.lotesFind.mockResolvedValue([lote("Levantado", [hito("2026-12-09")])]);
    expect(await conciliarAduana("t-1", "o-1")).toBe(0);
    expect(m.expUpdate).not.toHaveBeenCalled();
    expect(m.histCreate).not.toHaveBeenCalled();
  });
});
