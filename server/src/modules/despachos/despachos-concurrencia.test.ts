import { describe, it, expect, vi, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  despacho: { updateMany: vi.fn(), findFirst: vi.fn() },
  despachoLinea: { findMany: vi.fn() },
  despachoNovedad: { findFirst: vi.fn(), updateMany: vi.fn(), create: vi.fn() },
  auditoria: { create: vi.fn() },
  transaction: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({ prisma: { ...db, $transaction: db.transaction } }));
vi.mock("../../lib/notificaciones", () => ({
  notificarPorPermiso: vi.fn(),
  resolverPlantillaNotificacion: vi.fn().mockResolvedValue({ titulo: "t", mensaje: "m" }),
}));
vi.mock("../../lib/siesa-tenant", () => ({ resolverCiaSiesa: vi.fn() }));
vi.mock("../integraciones-siesa/siesa-ventas.service", () => ({}));

import { actualizarEstadoDespacho, resolverNovedad } from "./despachos.controller";

function res() {
  const r: {
    statusCode: number;
    body: unknown;
    status: (c: number) => typeof r;
    json: (b: unknown) => typeof r;
  } = {
    statusCode: 200,
    body: undefined,
    status(c) {
      r.statusCode = c;
      return r;
    },
    json(b) {
      r.body = b;
      return r;
    },
  };
  return r;
}

const despachoBase = {
  id: "d1",
  tenantId: "t1",
  estado: "PENDIENTE_CARGUE",
  clienteNombre: "Cliente",
  siesaDocRowId: 10,
  siesaDocReferencia: "FV-1",
};
const reqDe = (body: unknown, params: Record<string, string> = { id: "d1" }) =>
  ({
    user: { tenantId: "t1", id: "u1", nombre: "Ana" },
    params,
    body,
    tenantPrisma: { despacho: { findUnique: vi.fn().mockResolvedValue(despachoBase) } },
  }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  db.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  db.auditoria.create.mockResolvedValue({});
});

describe("actualizarEstadoDespacho: carrera de estado", () => {
  it("la escritura es condicional al estado leído y la auditoría va en la misma transacción", async () => {
    db.despacho.updateMany.mockResolvedValue({ count: 1 });
    db.despacho.findFirst.mockResolvedValue({ ...despachoBase, estado: "CANCELADO" });
    const r = res();
    await actualizarEstadoDespacho(reqDe({ estado: "CANCELADO" }), r as never);
    expect(r.statusCode).toBe(200);
    expect(db.despacho.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "d1", tenantId: "t1", estado: "PENDIENTE_CARGUE" },
      }),
    );
    expect(db.auditoria.create).toHaveBeenCalledTimes(1);
  });

  it("si otro usuario ya cambió el estado (count 0) -> 409 y sin auditoría", async () => {
    db.despacho.updateMany.mockResolvedValue({ count: 0 });
    const r = res();
    await actualizarEstadoDespacho(reqDe({ estado: "CANCELADO" }), r as never);
    expect(r.statusCode).toBe(409);
    expect(db.auditoria.create).not.toHaveBeenCalled();
  });
});

describe("resolverNovedad: carrera", () => {
  const params = { id: "d1", novedadId: "n1" };
  it("dos resoluciones simultáneas: la segunda (count 0) recibe 409 y no audita", async () => {
    db.despachoNovedad.findFirst.mockResolvedValue({
      id: "n1",
      estado: "ABIERTA",
      tipo: "FALTANTE",
    });
    db.despachoNovedad.updateMany.mockResolvedValue({ count: 0 });
    const r = res();
    await resolverNovedad(reqDe({}, params), r as never);
    expect(r.statusCode).toBe(409);
    expect(db.auditoria.create).not.toHaveBeenCalled();
  });

  it("resuelve y audita en la misma transacción", async () => {
    db.despachoNovedad.findFirst
      .mockResolvedValueOnce({ id: "n1", estado: "ABIERTA", tipo: "FALTANTE" })
      .mockResolvedValueOnce({ id: "n1", estado: "RESUELTA" });
    db.despachoNovedad.updateMany.mockResolvedValue({ count: 1 });
    const r = res();
    await resolverNovedad(reqDe({}, params), r as never);
    expect(r.statusCode).toBe(200);
    expect(db.auditoria.create).toHaveBeenCalledTimes(1);
  });
});
