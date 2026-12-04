import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  // Antes de los imports: mfa.service lee JWT_SECRET al cargarse.
  process.env.JWT_SECRET = "x".repeat(40);
  return {
    userFindUnique: vi.fn(),
    userUpdate: vi.fn(),
    userUpdateMany: vi.fn(),
    auditoriaCreate: vi.fn(),
    continuar: vi.fn(),
  };
});

vi.mock("../../config/prisma", () => ({
  prisma: {
    user: {
      findUnique: db.userFindUnique,
      update: db.userUpdate,
      updateMany: db.userUpdateMany,
    },
    auditoria: { create: db.auditoriaCreate },
  },
}));

vi.mock("./auth.service", () => ({ continuarLoginTrasIdentidad: db.continuar }));

import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { reiniciarBloqueoLogin } from "../../lib/login-bloqueo";
import { cifrarSecretoTotp, codigoTotp, generarSecretoTotp, pasoTotp } from "../../lib/totp";
import { AuthError } from "./auth.errors";
import {
  MENSAJE_MFA_CODIGO_INCORRECTO,
  MENSAJE_MFA_SESION_EXPIRADA,
  activarMfaService,
  desactivarMfaPropioService,
  iniciarConfiguracionMfaService,
  verificarMfaLoginService,
} from "./mfa.service";

const SECRETO = generarSecretoTotp();
const codigoActual = () => codigoTotp(SECRETO, pasoTotp());

function mfaToken(sub = "u1", purpose = "mfa") {
  return jwt.sign({ sub, purpose }, process.env.JWT_SECRET as string, {
    algorithm: "HS256",
    expiresIn: "5m",
  });
}

function usuarioConMfa(extra: Record<string, unknown> = {}) {
  return {
    id: "u1",
    email: "ana@ricol.com.co",
    tenantId: "t1",
    activo: true,
    tokenVersion: 3,
    passwordHash: "",
    totpSecretoCifrado: cifrarSecretoTotp(SECRETO),
    totpActivadoAt: new Date(),
    totpUltimoPaso: null,
    ...extra,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  reiniciarBloqueoLogin();
  db.userUpdate.mockResolvedValue({});
  db.userUpdateMany.mockResolvedValue({ count: 1 });
  db.auditoriaCreate.mockResolvedValue({});
  db.continuar.mockResolvedValue({ requiresTenantSelection: false, token: "jwt", user: {} });
});

describe("verificarMfaLoginService", () => {
  it("con un código válido continúa el login y registra el paso usado", async () => {
    db.userFindUnique.mockResolvedValue(usuarioConMfa());
    const r = await verificarMfaLoginService({ mfaToken: mfaToken(), codigo: codigoActual() });
    expect(r).toMatchObject({ token: "jwt" });
    expect(db.continuar).toHaveBeenCalledOnce();
    expect(db.userUpdateMany.mock.calls[0][0].data.totpUltimoPaso).toBeTypeOf("number");
  });

  it("código incorrecto: error, auditoría y NO continúa el login", async () => {
    db.userFindUnique.mockResolvedValue(usuarioConMfa());
    const malo = codigoActual() === "000000" ? "111111" : "000000";
    await expect(verificarMfaLoginService({ mfaToken: mfaToken(), codigo: malo })).rejects.toThrow(
      MENSAJE_MFA_CODIGO_INCORRECTO,
    );
    expect(db.continuar).not.toHaveBeenCalled();
    expect(db.auditoriaCreate.mock.calls[0][0].data.accion).toBe("MFA_FALLIDO");
  });

  it("un código ya usado (carrera/reutilización) se rechaza", async () => {
    db.userFindUnique.mockResolvedValue(usuarioConMfa());
    db.userUpdateMany.mockResolvedValue({ count: 0 });
    await expect(
      verificarMfaLoginService({ mfaToken: mfaToken(), codigo: codigoActual() }),
    ).rejects.toThrow(MENSAJE_MFA_CODIGO_INCORRECTO);
    expect(db.continuar).not.toHaveBeenCalled();
  });

  it("rechaza tokens con otro propósito (p. ej. el de selección de empresa) o inválidos", async () => {
    await expect(
      verificarMfaLoginService({ mfaToken: mfaToken("u1", "select-tenant"), codigo: "123456" }),
    ).rejects.toThrow(MENSAJE_MFA_SESION_EXPIRADA);
    await expect(
      verificarMfaLoginService({ mfaToken: "no-es-un-jwt", codigo: "123456" }),
    ).rejects.toThrow(MENSAJE_MFA_SESION_EXPIRADA);
    expect(db.continuar).not.toHaveBeenCalled();
  });

  it("cuenta inactiva o que ya no tiene segundo factor: sesión expirada", async () => {
    for (const u of [usuarioConMfa({ activo: false }), usuarioConMfa({ totpActivadoAt: null })]) {
      db.userFindUnique.mockResolvedValue(u);
      await expect(
        verificarMfaLoginService({ mfaToken: mfaToken(), codigo: codigoActual() }),
      ).rejects.toThrow(MENSAJE_MFA_SESION_EXPIRADA);
    }
  });

  it("tras 5 códigos incorrectos bloquea la cuenta (429) aunque el siguiente sea válido", async () => {
    db.userFindUnique.mockResolvedValue(usuarioConMfa());
    const malo = codigoActual() === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) {
      await expect(
        verificarMfaLoginService({ mfaToken: mfaToken(), codigo: malo }),
      ).rejects.toThrow();
    }
    const error = await verificarMfaLoginService({
      mfaToken: mfaToken(),
      codigo: codigoActual(),
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AuthError);
    expect((error as AuthError).status).toBe(429);
    expect(db.continuar).not.toHaveBeenCalled();
  });
});

describe("configuración y activación", () => {
  it("iniciar devuelve secreto y URI, y guarda solo el secreto cifrado", async () => {
    db.userFindUnique.mockResolvedValue({ email: "ana@ricol.com.co", totpActivadoAt: null });
    const r = await iniciarConfiguracionMfaService("u1", "t1");
    expect(r.uri).toContain(`secret=${r.secreto}`);
    const guardado = db.userUpdate.mock.calls[0][0].data.totpSecretoCifrado as string;
    expect(guardado).not.toContain(r.secreto);
    expect(db.userUpdate.mock.calls[0][0].data.totpActivadoAt).toBeUndefined();
  });

  it("no permite reconfigurar si ya está activado", async () => {
    db.userFindUnique.mockResolvedValue({ email: "a@b.com", totpActivadoAt: new Date() });
    await expect(iniciarConfiguracionMfaService("u1", "t1")).rejects.toMatchObject({ status: 409 });
  });

  it("activar con un código correcto fija totpActivadoAt; con uno malo no", async () => {
    db.userFindUnique.mockResolvedValue(usuarioConMfa({ totpActivadoAt: null }));
    await activarMfaService("u1", "t1", codigoActual());
    expect(db.userUpdate.mock.calls[0][0].data.totpActivadoAt).toBeInstanceOf(Date);
    expect(db.auditoriaCreate.mock.calls[0][0].data.accion).toBe("MFA_ACTIVADO");

    db.userUpdate.mockClear();
    const malo = codigoActual() === "000000" ? "111111" : "000000";
    await expect(activarMfaService("u1", "t1", malo)).rejects.toThrow(
      MENSAJE_MFA_CODIGO_INCORRECTO,
    );
    expect(db.userUpdate).not.toHaveBeenCalled();
  });
});

describe("desactivarMfaPropioService", () => {
  it("exige contraseña Y código: con ambos limpia todo y cierra sesiones", async () => {
    const passwordHash = await bcrypt.hash(["Tr3n", "Azul", "Rapido"].join("-"), 4);
    db.userFindUnique.mockResolvedValue(usuarioConMfa({ passwordHash }));
    await desactivarMfaPropioService({
      userId: "u1",
      tenantId: "t1",
      password: ["Tr3n", "Azul", "Rapido"].join("-"),
      codigo: codigoActual(),
    });
    const data = db.userUpdate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      totpSecretoCifrado: null,
      totpActivadoAt: null,
      totpUltimoPaso: null,
      tokenVersion: { increment: 1 },
    });
  });

  it("contraseña incorrecta con código correcto: no desactiva", async () => {
    const passwordHash = await bcrypt.hash(["Tr3n", "Azul", "Rapido"].join("-"), 4);
    db.userFindUnique.mockResolvedValue(usuarioConMfa({ passwordHash }));
    await expect(
      desactivarMfaPropioService({
        userId: "u1",
        tenantId: "t1",
        password: ["Otra", "Clave", "123"].join("-"),
        codigo: codigoActual(),
      }),
    ).rejects.toBeInstanceOf(AuthError);
    expect(db.userUpdate).not.toHaveBeenCalled();
  });
});
