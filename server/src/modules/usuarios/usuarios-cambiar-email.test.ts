import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Anti-escalación en cambiarEmailUsuario: "usuarios.editar" por sí solo no permite cambiar el
 * correo de un superadministrador, y cambiar el de otra persona cierra sus sesiones.
 */
const db = vi.hoisted(() => ({
  userFindFirst: vi.fn(),
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  membresiaFindFirst: vi.fn(),
  auditoriaCreate: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
  prisma: {
    user: { findFirst: db.userFindFirst, findUnique: db.userFindUnique, update: db.userUpdate },
    membresia: { findFirst: db.membresiaFindFirst },
    auditoria: { create: db.auditoriaCreate },
  },
}));

import { cambiarEmailUsuario } from "./usuarios.controller";
import type { AuthenticatedRequest } from "../../middleware/auth.middleware";

function crearRes() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.body = payload;
      return res;
    },
  };
  return res;
}

const crearReq = (actorEsSuperadmin: boolean, idObjetivo = "objetivo-1"): AuthenticatedRequest =>
  ({
    params: { id: idObjetivo },
    body: { email: "nuevo@ricol.com.co" },
    user: {
      id: "actor-1",
      tenantId: "t1",
      nombre: "Actor",
      isSuperadmin: actorEsSuperadmin,
      permisos: [],
    },
  }) as unknown as AuthenticatedRequest;

const objetivo = (isSuperadmin: boolean, id = "objetivo-1") => ({
  id,
  tenantId: "t1",
  nombre: "Objetivo",
  isSuperadmin,
  email: "objetivo@ricol.com.co",
});

describe("cambiarEmailUsuario — anti-escalación y revocación de sesiones", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.membresiaFindFirst.mockResolvedValue(null);
    db.userFindUnique.mockResolvedValue(null);
    db.userUpdate.mockResolvedValue({
      id: "objetivo-1",
      nombre: "Objetivo",
      email: "nuevo@ricol.com.co",
    });
    db.auditoriaCreate.mockResolvedValue({});
  });

  it("un actor sin superadmin NO puede cambiar el correo de un superadmin del tenant", async () => {
    db.userFindFirst.mockResolvedValue(objetivo(true));
    const res = crearRes();
    await cambiarEmailUsuario(crearReq(false), res as never);
    expect(res.statusCode).toBe(403);
    expect(db.userUpdate).not.toHaveBeenCalled();
  });

  it("tampoco si el objetivo es superadmin por membresía en otra empresa", async () => {
    db.userFindFirst.mockResolvedValue(objetivo(false));
    db.membresiaFindFirst.mockResolvedValue({ id: "m1" });
    const res = crearRes();
    await cambiarEmailUsuario(crearReq(false), res as never);
    expect(res.statusCode).toBe(403);
    expect(db.userUpdate).not.toHaveBeenCalled();
  });

  it("un superadmin sí puede cambiar el correo de otro superadmin", async () => {
    db.userFindFirst.mockResolvedValue(objetivo(true));
    const res = crearRes();
    await cambiarEmailUsuario(crearReq(true), res as never);
    expect(res.statusCode).toBe(200);
    expect(db.userUpdate).toHaveBeenCalledTimes(1);
  });

  it("cambiar el correo de OTRA persona cierra sus sesiones (tokenVersion)", async () => {
    db.userFindFirst.mockResolvedValue(objetivo(false));
    const res = crearRes();
    await cambiarEmailUsuario(crearReq(false), res as never);
    expect(res.statusCode).toBe(200);
    expect(db.userUpdate.mock.calls[0][0].data).toEqual({
      email: "nuevo@ricol.com.co",
      tokenVersion: { increment: 1 },
    });
  });

  it("cambiar el PROPIO correo no corta la sesión actual", async () => {
    db.userFindFirst.mockResolvedValue(objetivo(false, "actor-1"));
    const res = crearRes();
    await cambiarEmailUsuario(crearReq(false, "actor-1"), res as never);
    expect(res.statusCode).toBe(200);
    expect(db.userUpdate.mock.calls[0][0].data).toEqual({ email: "nuevo@ricol.com.co" });
  });

  it("sigue acotado al tenant del actor (404 si el objetivo es de otro tenant)", async () => {
    db.userFindFirst.mockResolvedValue(null);
    const res = crearRes();
    await cambiarEmailUsuario(crearReq(false), res as never);
    expect(res.statusCode).toBe(404);
    expect(db.userFindFirst).toHaveBeenCalledWith({ where: { id: "objetivo-1", tenantId: "t1" } });
  });
});
