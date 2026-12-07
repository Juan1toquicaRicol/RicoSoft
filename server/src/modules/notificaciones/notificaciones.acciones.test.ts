import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  updateMany: vi.fn(),
  deleteMany: vi.fn(),
  findMany: vi.fn(),
  count: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
  prisma: {
    notificacion: {
      updateMany: mocks.updateMany,
      deleteMany: mocks.deleteMany,
      findMany: mocks.findMany,
      count: mocks.count,
    },
  },
}));

import {
  archivarNotificacion,
  contarNoLeidas,
  desarchivarNotificacion,
  eliminarNotificacion,
  listarNotificaciones,
  marcarNoLeida,
} from "./notificaciones.controller";

function crearRes() {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.body = payload;
      return res;
    },
    send() {
      return res;
    },
  };
  return res;
}

const req = (query: Record<string, string> = {}) =>
  ({ params: { id: "n1" }, query, user: { id: "u1", tenantId: "t1" } }) as never;
const dueno = { id: "n1", usuarioId: "u1", tenantId: "t1" };

describe("acciones sobre notificaciones propias", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.deleteMany.mockResolvedValue({ count: 1 });
    mocks.findMany.mockResolvedValue([]);
    mocks.count.mockResolvedValue(0);
  });

  it("archivar: un solo updateMany por { id, usuarioId, tenantId } y marca leída", async () => {
    const res = crearRes();
    await archivarNotificacion(req(), res as never);
    expect(res.statusCode).toBe(204);
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: dueno,
      data: { archivada: true, leida: true },
    });
  });

  it("desarchivar y marcar como no leída acotan por dueño y tenant", async () => {
    await desarchivarNotificacion(req(), crearRes() as never);
    await marcarNoLeida(req(), crearRes() as never);
    expect(mocks.updateMany).toHaveBeenNthCalledWith(1, {
      where: dueno,
      data: { archivada: false },
    });
    expect(mocks.updateMany).toHaveBeenNthCalledWith(2, { where: dueno, data: { leida: false } });
  });

  it("eliminar: un solo deleteMany acotado por dueño y tenant", async () => {
    const res = crearRes();
    await eliminarNotificacion(req(), res as never);
    expect(res.statusCode).toBe(204);
    expect(mocks.deleteMany).toHaveBeenCalledWith({ where: dueno });
  });

  it("eliminar y archivar devuelven 404 si la notificación es ajena o no existe", async () => {
    mocks.deleteMany.mockResolvedValue({ count: 0 });
    mocks.updateMany.mockResolvedValue({ count: 0 });
    const r1 = crearRes();
    const r2 = crearRes();
    await eliminarNotificacion(req(), r1 as never);
    await archivarNotificacion(req(), r2 as never);
    expect(r1.statusCode).toBe(404);
    expect(r2.statusCode).toBe(404);
  });

  it("la lista oculta archivadas por defecto y las muestra con ?archivadas=true", async () => {
    await listarNotificaciones(req(), crearRes() as never);
    expect(mocks.findMany.mock.calls[0][0].where).toEqual({
      usuarioId: "u1",
      tenantId: "t1",
      archivada: false,
    });
    await listarNotificaciones(req({ archivadas: "true" }), crearRes() as never);
    expect(mocks.findMany.mock.calls[1][0].where.archivada).toBe(true);
  });

  it("el contador de no leídas excluye archivadas", async () => {
    await contarNoLeidas(req(), crearRes() as never);
    expect(mocks.count).toHaveBeenCalledWith({
      where: { usuarioId: "u1", tenantId: "t1", leida: false, archivada: false },
    });
  });
});
