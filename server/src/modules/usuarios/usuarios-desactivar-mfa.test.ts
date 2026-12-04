import { describe, it, expect, vi, beforeEach } from "vitest";

/** Desactivación administrativa del segundo factor: aislamiento por tenant y anti-escalación. */
const db = vi.hoisted(() => ({
  userFindFirst: vi.fn(),
  userUpdate: vi.fn(),
  membresiaFindFirst: vi.fn(),
  auditoriaCreate: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
  prisma: {
    user: { findFirst: db.userFindFirst, update: db.userUpdate },
    membresia: { findFirst: db.membresiaFindFirst },
    auditoria: { create: db.auditoriaCreate },
  },
}));

import { desactivarMfaUsuario } from "./usuarios.controller";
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

const crearReq = (actorEsSuperadmin: boolean): AuthenticatedRequest =>
  ({
    params: { id: "objetivo-1" },
    user: {
      id: "actor-1",
      tenantId: "t1",
      nombre: "Actor",
      isSuperadmin: actorEsSuperadmin,
      permisos: [],
    },
  }) as unknown as AuthenticatedRequest;

const objetivo = (extra: Record<string, unknown> = {}) => ({
  id: "objetivo-1",
  tenantId: "t1",
  email: "objetivo@ricol.com.co",
  isSuperadmin: false,
  totpActivadoAt: new Date(),
  totpSecretoCifrado: "v1:x:y:z",
  ...extra,
});

describe("desactivarMfaUsuario", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.membresiaFindFirst.mockResolvedValue(null);
    db.userUpdate.mockResolvedValue({});
    db.auditoriaCreate.mockResolvedValue({});
  });

  it("busca al usuario dentro del tenant de la sesión (IDOR) y responde 404 si no es de ahí", async () => {
    db.userFindFirst.mockResolvedValue(null);
    const res = crearRes();
    await desactivarMfaUsuario(crearReq(false), res as never);
    expect(db.userFindFirst).toHaveBeenCalledWith({ where: { id: "objetivo-1", tenantId: "t1" } });
    expect(res.statusCode).toBe(404);
    expect(db.userUpdate).not.toHaveBeenCalled();
  });

  it("limpia el segundo factor, cierra sus sesiones y audita", async () => {
    db.userFindFirst.mockResolvedValue(objetivo());
    const res = crearRes();
    await desactivarMfaUsuario(crearReq(false), res as never);
    expect(res.statusCode).toBe(200);
    expect(db.userUpdate.mock.calls[0][0].data).toMatchObject({
      totpSecretoCifrado: null,
      totpActivadoAt: null,
      totpUltimoPaso: null,
      tokenVersion: { increment: 1 },
    });
    expect(db.auditoriaCreate.mock.calls[0][0].data.accion).toBe("MFA_DESACTIVADO_ADMIN");
  });

  it("un no-superadmin no puede quitarle el segundo factor a un superadmin", async () => {
    db.userFindFirst.mockResolvedValue(objetivo({ isSuperadmin: true }));
    const res = crearRes();
    await desactivarMfaUsuario(crearReq(false), res as never);
    expect(res.statusCode).toBe(403);
    expect(db.userUpdate).not.toHaveBeenCalled();
  });

  it("un superadmin sí puede", async () => {
    db.userFindFirst.mockResolvedValue(objetivo({ isSuperadmin: true }));
    const res = crearRes();
    await desactivarMfaUsuario(crearReq(true), res as never);
    expect(res.statusCode).toBe(200);
    expect(db.userUpdate).toHaveBeenCalledOnce();
  });

  it("si el usuario no tenía segundo factor no cierra sesiones ni audita", async () => {
    db.userFindFirst.mockResolvedValue(
      objetivo({ totpActivadoAt: null, totpSecretoCifrado: null }),
    );
    const res = crearRes();
    await desactivarMfaUsuario(crearReq(false), res as never);
    expect(res.statusCode).toBe(200);
    expect(db.userUpdate).not.toHaveBeenCalled();
    expect(db.auditoriaCreate).not.toHaveBeenCalled();
  });
});
