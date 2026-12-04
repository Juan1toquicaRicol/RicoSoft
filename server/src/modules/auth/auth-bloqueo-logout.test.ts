import { describe, it, expect, vi, beforeEach } from "vitest";
import bcrypt from "bcryptjs";

/**
 * Bloqueo temporal por cuenta (5 fallos / 15 min) y cierre de sesión real (tokenVersion).
 */
const db = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  auditoriaCreate: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
  prisma: {
    user: { findUnique: db.userFindUnique, update: db.userUpdate },
    auditoria: { create: db.auditoriaCreate },
  },
}));

import { AuthError, loginUserService, logoutService } from "./auth.service";
import { MAX_FALLOS_LOGIN, reiniciarBloqueoLogin } from "../../lib/login-bloqueo";

const MENSAJE_BLOQUEO =
  "Demasiados intentos fallidos para esta cuenta. Intenta de nuevo en unos minutos.";

async function usuarioConClave(clave: string) {
  return {
    id: "u1",
    email: "ana@ricol.com.co",
    tenantId: "t1",
    passwordHash: await bcrypt.hash(clave, 4),
    activo: true,
    tokenVersion: 0,
  };
}

const intentar = (email: string, password: string) =>
  loginUserService({ email, password }).catch((e) => e as AuthError);

describe("loginUserService — bloqueo por cuenta", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    reiniciarBloqueoLogin();
    db.auditoriaCreate.mockResolvedValue({});
  });

  it("tras el máximo de fallos responde 429 sin consultar la base ni ejecutar bcrypt", async () => {
    db.userFindUnique.mockResolvedValue(await usuarioConClave("Correcta123"));
    for (let i = 0; i < MAX_FALLOS_LOGIN; i++) await intentar("ana@ricol.com.co", "Mala1234");

    db.userFindUnique.mockClear();
    const compare = vi.spyOn(bcrypt, "compare");
    // Aunque ahora llegue la contraseña CORRECTA, la cuenta sigue bloqueada.
    const r = await intentar("ana@ricol.com.co", "Correcta123");

    expect(r).toBeInstanceOf(AuthError);
    expect((r as AuthError).status).toBe(429);
    expect((r as AuthError).message).toBe(MENSAJE_BLOQUEO);
    expect(db.userFindUnique).not.toHaveBeenCalled();
    expect(compare).not.toHaveBeenCalled();
  });

  it("audita LOGIN_BLOQUEADO una sola vez, en el fallo que dispara el bloqueo", async () => {
    db.userFindUnique.mockResolvedValue(await usuarioConClave("Correcta123"));
    for (let i = 0; i < MAX_FALLOS_LOGIN + 2; i++) await intentar("ana@ricol.com.co", "Mala1234");
    const acciones = db.auditoriaCreate.mock.calls.map((c) => c[0].data.accion);
    expect(acciones.filter((a: string) => a === "LOGIN_BLOQUEADO")).toHaveLength(1);
    expect(acciones.filter((a: string) => a === "LOGIN_FALLIDO")).toHaveLength(MAX_FALLOS_LOGIN);
  });

  it("un correo inexistente se bloquea igual (misma respuesta: no permite enumerar cuentas)", async () => {
    db.userFindUnique.mockResolvedValue(null);
    for (let i = 0; i < MAX_FALLOS_LOGIN; i++) await intentar("nadie@ricol.com.co", "Mala1234");
    const r = await intentar("nadie@ricol.com.co", "Mala1234");
    expect((r as AuthError).status).toBe(429);
    expect((r as AuthError).message).toBe(MENSAJE_BLOQUEO);
    expect(db.auditoriaCreate).not.toHaveBeenCalled();
  });

  it("el bloqueo no afecta a otros correos", async () => {
    db.userFindUnique.mockResolvedValue(await usuarioConClave("Correcta123"));
    for (let i = 0; i < MAX_FALLOS_LOGIN; i++) await intentar("ana@ricol.com.co", "Mala1234");
    db.userFindUnique.mockResolvedValue(null);
    const r = await intentar("otra@ricol.com.co", "Mala1234");
    expect((r as AuthError).status).toBeUndefined();
  });

  it("un login correcto antes del límite reinicia el contador", async () => {
    const usuario = await usuarioConClave("Correcta123");
    db.userFindUnique.mockResolvedValue(usuario);
    for (let i = 0; i < MAX_FALLOS_LOGIN - 1; i++) await intentar("ana@ricol.com.co", "Mala1234");
    db.userUpdate.mockResolvedValue({});
    // Ingreso correcto: falla más adelante por mocks incompletos, pero la contraseña ya validó.
    await intentar("ana@ricol.com.co", "Correcta123");
    for (let i = 0; i < MAX_FALLOS_LOGIN - 1; i++) await intentar("ana@ricol.com.co", "Mala1234");
    const r = await intentar("ana@ricol.com.co", "Mala1234");
    expect((r as AuthError).message).toBe(
      "Credenciales inválidas. Correo o contraseña incorrectos.",
    );
  });
});

describe("loginUserService — actualización del costo del hash", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    reiniciarBloqueoLogin();
    db.auditoriaCreate.mockResolvedValue({});
    db.userUpdate.mockResolvedValue({});
  });

  it("un hash con costo menor al vigente se vuelve a guardar con el costo actual tras un login correcto", async () => {
    db.userFindUnique.mockResolvedValue(await usuarioConClave("Correcta123")); // costo 4
    await intentar("ana@ricol.com.co", "Correcta123"); // sigue después (membresías sin mockear)
    const actualizaciones = db.userUpdate.mock.calls.map((c) => c[0].data);
    const conHash = actualizaciones.find((d) => d.passwordHash);
    expect(conHash).toBeDefined();
    expect(conHash.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    // No toca tokenVersion: no cierra sesiones.
    expect(conHash.tokenVersion).toBeUndefined();
  }, 20000);

  it("si falla la actualización del hash, el login no se interrumpe por eso", async () => {
    db.userFindUnique.mockResolvedValue(await usuarioConClave("Correcta123"));
    db.userUpdate.mockImplementation(async (args: { data: Record<string, unknown> }) => {
      if (args.data.passwordHash) throw new Error("boom");
      return {};
    });
    const r = await intentar("ana@ricol.com.co", "Correcta123");
    // No es el error genérico de credenciales: la contraseña se aceptó.
    expect((r as Error).message ?? "").not.toBe(
      "Credenciales inválidas. Correo o contraseña incorrectos.",
    );
  }, 20000);
});

describe("logoutService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.auditoriaCreate.mockResolvedValue({});
  });

  it("incrementa tokenVersion del propio usuario (invalida el token) y audita LOGOUT", async () => {
    db.userUpdate.mockResolvedValue({ email: "ana@ricol.com.co" });
    await logoutService({ userId: "u1", tenantId: "t1" });
    expect(db.userUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "u1" },
        data: { tokenVersion: { increment: 1 } },
      }),
    );
    expect(db.auditoriaCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ tenantId: "t1", usuarioId: "u1", accion: "LOGOUT" }),
    });
  });
});
