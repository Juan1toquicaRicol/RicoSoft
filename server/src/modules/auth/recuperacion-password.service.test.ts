import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const db = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  codigoCreate: vi.fn(),
  codigoFindFirst: vi.fn(),
  codigoUpdateMany: vi.fn(),
  auditoriaCreate: vi.fn(),
  txCodigoUpdateMany: vi.fn(),
}));

vi.mock("../../config/prisma", () => {
  const tx = {
    codigoRecuperacionPassword: { updateMany: db.txCodigoUpdateMany },
    user: { update: db.userUpdate },
    auditoria: { create: db.auditoriaCreate },
  };
  return {
    prisma: {
      user: { findUnique: db.userFindUnique },
      codigoRecuperacionPassword: {
        create: db.codigoCreate,
        findFirst: db.codigoFindFirst,
        updateMany: db.codigoUpdateMany,
      },
      auditoria: { create: db.auditoriaCreate },
      $transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    },
  };
});

import { configurarProveedorCorreoSaliente, type CorreoSaliente } from "../../lib/correo-saliente";
import {
  loginBloqueado,
  registrarFalloLogin,
  reiniciarBloqueoLogin,
} from "../../lib/login-bloqueo";
import { AuthError } from "./auth.errors";
import {
  ESPERA_REENVIO_RECUPERACION_MS,
  MAX_INTENTOS_CODIGO_RECUPERACION,
  MENSAJE_CODIGO_RECUPERACION_INCORRECTO,
  MENSAJE_CODIGO_RECUPERACION_INVALIDO,
  MENSAJE_DEMASIADOS_INTENTOS_RECUPERACION,
  MENSAJE_RECUPERACION_NO_DISPONIBLE,
  VIGENCIA_CODIGO_RECUPERACION_MS,
  hashCodigoRecuperacion,
  restablecerPasswordService,
  solicitarRecuperacionPasswordService,
} from "./recuperacion-password.service";
import { hashCodigo } from "./verificacion-correo.service";

const USUARIO = {
  id: "u1",
  email: "ana@ricol.com.co",
  tenantId: "t1",
  activo: true,
  isSuperadmin: false,
  emailVerificacionPendiente: false,
};
const PASSWORD_NUEVA = ["Tr3n", "Azul", "Rapido"].join("-");

const enviados: CorreoSaliente[] = [];
const proveedorOk = { enviar: vi.fn(async (c: CorreoSaliente) => void enviados.push(c)) };

function codigoGuardado(codigo: string, extra: Record<string, unknown> = {}) {
  return {
    id: "c1",
    userId: "u1",
    codigoHash: hashCodigoRecuperacion(codigo),
    expiraEn: new Date(Date.now() + VIGENCIA_CODIGO_RECUPERACION_MS),
    intentos: 0,
    usadoEn: null,
    createdAt: new Date(Date.now() - 2 * ESPERA_REENVIO_RECUPERACION_MS),
    ...extra,
  };
}

async function esperarAuthError(promesa: Promise<unknown>, mensaje: string, status?: number) {
  const error = await promesa.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AuthError);
  expect((error as AuthError).message).toBe(mensaje);
  expect((error as AuthError).status).toBe(status);
}

beforeEach(() => {
  vi.clearAllMocks();
  enviados.length = 0;
  reiniciarBloqueoLogin();
  process.env.JWT_SECRET = "x".repeat(40);
  configurarProveedorCorreoSaliente(proveedorOk);
  db.userFindUnique.mockResolvedValue(USUARIO);
  db.codigoFindFirst.mockResolvedValue(null);
  db.codigoCreate.mockResolvedValue({});
  db.codigoUpdateMany.mockResolvedValue({ count: 1 });
  db.txCodigoUpdateMany.mockResolvedValue({ count: 1 });
  db.userUpdate.mockResolvedValue({});
  db.auditoriaCreate.mockResolvedValue({});
});

afterEach(() => {
  configurarProveedorCorreoSaliente(null);
});

describe("solicitarRecuperacionPasswordService", () => {
  it("envía un código de 6 dígitos y guarda solo su hash", async () => {
    await solicitarRecuperacionPasswordService({ email: "Ana@Ricol.com.co" });
    expect(db.userFindUnique.mock.calls[0][0].where.email).toBe("ana@ricol.com.co");
    expect(enviados).toHaveLength(1);
    const codigo = /: (\d{6})\n/.exec(enviados[0].texto)?.[1];
    expect(codigo).toBeDefined();
    const guardado = db.codigoCreate.mock.calls[0][0].data;
    expect(guardado.codigoHash).toBe(hashCodigoRecuperacion(codigo!));
    expect(JSON.stringify(guardado)).not.toContain(codigo!);
    expect(db.auditoriaCreate.mock.calls[0][0].data.accion).toBe(
      "PASSWORD_RECUPERACION_SOLICITADA",
    );
  });

  it("no hace nada (sin error) si la cuenta no existe, está inactiva, es superadmin o pendiente", async () => {
    for (const cuenta of [
      null,
      { ...USUARIO, activo: false },
      { ...USUARIO, isSuperadmin: true },
      { ...USUARIO, emailVerificacionPendiente: true },
    ]) {
      db.userFindUnique.mockResolvedValue(cuenta);
      await expect(
        solicitarRecuperacionPasswordService({ email: "x@y.com" }),
      ).resolves.toBeUndefined();
    }
    expect(enviados).toHaveLength(0);
    expect(db.codigoCreate).not.toHaveBeenCalled();
  });

  it("falla cerrado (503) si no hay proveedor de correo", async () => {
    configurarProveedorCorreoSaliente(null);
    await esperarAuthError(
      solicitarRecuperacionPasswordService({ email: "ana@ricol.com.co" }),
      MENSAJE_RECUPERACION_NO_DISPONIBLE,
      503,
    );
  });

  it("dentro del tiempo de espera no envía otro código y responde igual", async () => {
    db.codigoFindFirst.mockResolvedValue({ createdAt: new Date() });
    await expect(
      solicitarRecuperacionPasswordService({ email: "ana@ricol.com.co" }),
    ).resolves.toBeUndefined();
    expect(enviados).toHaveLength(0);
  });

  it("un fallo del proveedor no se expone al cliente", async () => {
    configurarProveedorCorreoSaliente({
      enviar: vi.fn(async () => {
        throw new Error("smtp caído");
      }),
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(
      solicitarRecuperacionPasswordService({ email: "ana@ricol.com.co" }),
    ).resolves.toBeUndefined();
  });
});

describe("restablecerPasswordService", () => {
  it("con el código correcto cambia la contraseña, sube tokenVersion, audita y limpia el bloqueo", async () => {
    db.codigoFindFirst.mockResolvedValue(codigoGuardado("123456"));
    for (let i = 0; i < 5; i++) registrarFalloLogin(USUARIO.email);
    expect(loginBloqueado(USUARIO.email)).toBe(true);

    await restablecerPasswordService({
      email: "ana@ricol.com.co",
      codigo: "123456",
      password: PASSWORD_NUEVA,
    });

    const data = db.userUpdate.mock.calls[0][0].data;
    expect(data.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    expect(data.passwordHash).not.toContain(PASSWORD_NUEVA);
    expect(data.tokenVersion).toEqual({ increment: 1 });
    expect(db.auditoriaCreate.mock.calls[0][0].data.accion).toBe("PASSWORD_RECUPERADA");
    expect(db.txCodigoUpdateMany).toHaveBeenCalled();
    expect(loginBloqueado(USUARIO.email)).toBe(false);
  }, 20000);

  it("rechaza una contraseña que no cumple la política sin gastar el código", async () => {
    await expect(
      restablecerPasswordService({
        email: "ana@ricol.com.co",
        codigo: "123456",
        password: ["Pass", "word123"].join(""),
      }),
    ).rejects.toBeInstanceOf(AuthError);
    expect(db.codigoUpdateMany).not.toHaveBeenCalled();
    expect(db.userUpdate).not.toHaveBeenCalled();
  });

  it("código incorrecto: error, auditoría y no cambia la contraseña", async () => {
    db.codigoFindFirst.mockResolvedValue(codigoGuardado("123456"));
    await esperarAuthError(
      restablecerPasswordService({
        email: "ana@ricol.com.co",
        codigo: "000000",
        password: PASSWORD_NUEVA,
      }),
      MENSAJE_CODIGO_RECUPERACION_INCORRECTO,
      undefined,
    );
    expect(db.userUpdate).not.toHaveBeenCalled();
    expect(db.auditoriaCreate.mock.calls[0][0].data.accion).toBe("PASSWORD_RECUPERACION_FALLIDA");
  });

  it("un código de verificación de correo NO sirve como código de recuperación", async () => {
    db.codigoFindFirst.mockResolvedValue(
      codigoGuardado("123456", { codigoHash: hashCodigo("123456") }),
    );
    await esperarAuthError(
      restablecerPasswordService({
        email: "ana@ricol.com.co",
        codigo: "123456",
        password: PASSWORD_NUEVA,
      }),
      MENSAJE_CODIGO_RECUPERACION_INCORRECTO,
      undefined,
    );
    expect(db.userUpdate).not.toHaveBeenCalled();
  });

  it("código vencido, usado o inexistente: mismo mensaje genérico", async () => {
    for (const fila of [
      codigoGuardado("123456", { expiraEn: new Date(Date.now() - 1000) }),
      codigoGuardado("123456", { usadoEn: new Date() }),
      null,
    ]) {
      db.codigoFindFirst.mockResolvedValue(fila);
      await esperarAuthError(
        restablecerPasswordService({
          email: "ana@ricol.com.co",
          codigo: "123456",
          password: PASSWORD_NUEVA,
        }),
        MENSAJE_CODIGO_RECUPERACION_INVALIDO,
        undefined,
      );
    }
  });

  it("cuenta inexistente o superadmin: mismo mensaje genérico", async () => {
    for (const cuenta of [null, { ...USUARIO, isSuperadmin: true }]) {
      db.userFindUnique.mockResolvedValue(cuenta);
      await esperarAuthError(
        restablecerPasswordService({
          email: "ana@ricol.com.co",
          codigo: "123456",
          password: PASSWORD_NUEVA,
        }),
        MENSAJE_CODIGO_RECUPERACION_INVALIDO,
        undefined,
      );
    }
  });

  it("agotados los intentos responde 429 aunque el código sea el correcto", async () => {
    db.codigoFindFirst.mockResolvedValue(
      codigoGuardado("123456", { intentos: MAX_INTENTOS_CODIGO_RECUPERACION }),
    );
    db.codigoUpdateMany.mockResolvedValue({ count: 0 });
    await esperarAuthError(
      restablecerPasswordService({
        email: "ana@ricol.com.co",
        codigo: "123456",
        password: PASSWORD_NUEVA,
      }),
      MENSAJE_DEMASIADOS_INTENTOS_RECUPERACION,
      429,
    );
    expect(db.userUpdate).not.toHaveBeenCalled();
  });

  it("si otra petición ya consumió el código (carrera), no cambia la contraseña", async () => {
    db.codigoFindFirst.mockResolvedValue(codigoGuardado("123456"));
    db.txCodigoUpdateMany.mockResolvedValue({ count: 0 });
    await expect(
      restablecerPasswordService({
        email: "ana@ricol.com.co",
        codigo: "123456",
        password: PASSWORD_NUEVA,
      }),
    ).rejects.toBeInstanceOf(AuthError);
    expect(db.userUpdate).not.toHaveBeenCalled();
  }, 20000);
});
