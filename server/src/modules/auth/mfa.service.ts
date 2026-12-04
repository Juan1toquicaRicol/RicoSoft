import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { prisma } from "../../config/prisma";
import { ALGORITMO_JWT } from "../../lib/jwt-config";
import { limpiarFallosLogin, loginBloqueado, registrarFalloLogin } from "../../lib/login-bloqueo";
import {
  cifrarSecretoTotp,
  descifrarSecretoTotp,
  generarSecretoTotp,
  uriOtpauth,
  verificarCodigoTotp,
} from "../../lib/totp";
import { AuthError } from "./auth.errors";
import { continuarLoginTrasIdentidad, type MfaTokenPayload } from "./auth.service";

/**
 * Segundo factor (TOTP), opcional por usuario. Una vez activado, el login exige la contraseña Y
 * un código de la app autenticadora: la contraseña sola solo da un token de 5 minutos que
 * únicamente sirve para /auth/mfa/verificar. Detalles de seguridad:
 *  - el secreto se guarda cifrado (AES-256-GCM) y solo se devuelve una vez, al configurar;
 *  - un código no puede reutilizarse (totpUltimoPaso, actualizado de forma atómica);
 *  - los códigos incorrectos cuentan para el bloqueo temporal por cuenta (login-bloqueo).
 */

export const MENSAJE_MFA_CODIGO_INCORRECTO = "El código es incorrecto o ya se usó.";
export const MENSAJE_MFA_SESION_EXPIRADA = "La verificación expiró. Vuelve a iniciar sesión.";
const MENSAJE_BLOQUEO =
  "Demasiados intentos fallidos para esta cuenta. Intenta de nuevo en unos minutos.";

const JWT_SECRET = process.env.JWT_SECRET as string;

const llaveBloqueoMfa = (userId: string) => `mfa:${userId}`;

export async function estadoMfaService(
  userId: string,
): Promise<{ activo: boolean; pendiente: boolean }> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { totpActivadoAt: true, totpSecretoCifrado: true },
  });
  return {
    activo: Boolean(u?.totpActivadoAt),
    pendiente: Boolean(u && !u.totpActivadoAt && u.totpSecretoCifrado),
  };
}

/** Genera (o regenera, si seguía pendiente) el secreto y lo devuelve UNA vez para escanearlo. */
export async function iniciarConfiguracionMfaService(userId: string, tenantId: string) {
  const usuario = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, totpActivadoAt: true },
  });
  if (!usuario) throw new AuthError("Cuenta inválida.");
  if (usuario.totpActivadoAt) {
    throw new AuthError(
      "El segundo factor ya está activado. Desactívalo antes de volver a configurarlo.",
      409,
    );
  }

  const secreto = generarSecretoTotp();
  await prisma.user.update({
    where: { id: userId },
    data: { totpSecretoCifrado: cifrarSecretoTotp(secreto), totpUltimoPaso: null },
  });
  await prisma.auditoria.create({
    data: {
      tenantId,
      usuarioId: userId,
      usuarioAfectado: usuario.email,
      accion: "MFA_CONFIGURACION_INICIADA",
      detalle: `${usuario.email} inició la configuración del segundo factor.`,
    },
  });
  return { secreto, uri: uriOtpauth(secreto, usuario.email) };
}

/** Confirma la configuración con un primer código válido y activa el segundo factor. */
export async function activarMfaService(
  userId: string,
  tenantId: string,
  codigo: string,
): Promise<void> {
  const usuario = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, totpActivadoAt: true, totpSecretoCifrado: true },
  });
  if (!usuario) throw new AuthError("Cuenta inválida.");
  if (usuario.totpActivadoAt) throw new AuthError("El segundo factor ya está activado.", 409);
  if (!usuario.totpSecretoCifrado) {
    throw new AuthError("Primero genera el código QR de configuración.", 409);
  }

  const paso = verificarCodigoTotp(descifrarSecretoTotp(usuario.totpSecretoCifrado), codigo);
  if (paso === null) throw new AuthError(MENSAJE_MFA_CODIGO_INCORRECTO);

  await prisma.user.update({
    where: { id: userId },
    data: { totpActivadoAt: new Date(), totpUltimoPaso: paso },
  });
  await prisma.auditoria.create({
    data: {
      tenantId,
      usuarioId: userId,
      usuarioAfectado: usuario.email,
      accion: "MFA_ACTIVADO",
      detalle: `${usuario.email} activó el segundo factor de autenticación.`,
    },
  });
}

/** Desactivación por el propio usuario: exige contraseña Y un código vigente. */
export async function desactivarMfaPropioService(data: {
  userId: string;
  tenantId: string;
  password: string;
  codigo: string;
}): Promise<void> {
  const clave = llaveBloqueoMfa(data.userId);
  if (loginBloqueado(clave)) throw new AuthError(MENSAJE_BLOQUEO, 429);

  const usuario = await prisma.user.findUnique({
    where: { id: data.userId },
    select: { email: true, passwordHash: true, totpActivadoAt: true, totpSecretoCifrado: true },
  });
  if (!usuario || !usuario.totpActivadoAt || !usuario.totpSecretoCifrado) {
    throw new AuthError("El segundo factor no está activado.", 409);
  }

  const passwordOk = await bcrypt.compare(data.password, usuario.passwordHash);
  const paso = verificarCodigoTotp(descifrarSecretoTotp(usuario.totpSecretoCifrado), data.codigo);
  if (!passwordOk || paso === null) {
    registrarFalloLogin(clave);
    throw new AuthError("La contraseña o el código son incorrectos.");
  }
  limpiarFallosLogin(clave);

  await prisma.user.update({
    where: { id: data.userId },
    data: {
      totpSecretoCifrado: null,
      totpActivadoAt: null,
      totpUltimoPaso: null,
      tokenVersion: { increment: 1 },
    },
  });
  await prisma.auditoria.create({
    data: {
      tenantId: data.tenantId,
      usuarioId: data.userId,
      usuarioAfectado: usuario.email,
      accion: "MFA_DESACTIVADO",
      detalle: `${usuario.email} desactivó su segundo factor de autenticación.`,
    },
  });
}

/** Paso 2 del login con segundo factor: valida el código y continúa el login normal. */
export async function verificarMfaLoginService(data: { mfaToken: string; codigo: string }) {
  let payload: MfaTokenPayload;
  try {
    payload = jwt.verify(data.mfaToken, JWT_SECRET, {
      algorithms: [ALGORITMO_JWT],
    }) as MfaTokenPayload;
  } catch {
    throw new AuthError(MENSAJE_MFA_SESION_EXPIRADA);
  }
  if (payload.purpose !== "mfa") throw new AuthError(MENSAJE_MFA_SESION_EXPIRADA);

  const clave = llaveBloqueoMfa(payload.sub);
  if (loginBloqueado(clave)) throw new AuthError(MENSAJE_BLOQUEO, 429);

  const usuario = await prisma.user.findUnique({ where: { id: payload.sub } });
  if (!usuario || !usuario.activo || !usuario.totpActivadoAt || !usuario.totpSecretoCifrado) {
    throw new AuthError(MENSAJE_MFA_SESION_EXPIRADA);
  }

  const paso = verificarCodigoTotp(descifrarSecretoTotp(usuario.totpSecretoCifrado), data.codigo);

  // Un código solo vale una vez: el paso debe ser mayor al último aceptado. La actualización
  // condicional es atómica, así que dos peticiones con el mismo código no pasan ambas.
  let aceptado = false;
  if (paso !== null) {
    const { count } = await prisma.user.updateMany({
      where: {
        id: usuario.id,
        OR: [{ totpUltimoPaso: null }, { totpUltimoPaso: { lt: paso } }],
      },
      data: { totpUltimoPaso: paso },
    });
    aceptado = count === 1;
  }

  if (!aceptado) {
    const recienBloqueada = registrarFalloLogin(clave);
    await prisma.auditoria.create({
      data: {
        tenantId: usuario.tenantId,
        usuarioId: usuario.id,
        usuarioAfectado: usuario.email,
        accion: recienBloqueada ? "LOGIN_BLOQUEADO" : "MFA_FALLIDO",
        detalle: recienBloqueada
          ? `Cuenta ${usuario.email} bloqueada temporalmente por códigos de segundo factor incorrectos.`
          : `Código de segundo factor incorrecto para ${usuario.email}.`,
      },
    });
    throw new AuthError(MENSAJE_MFA_CODIGO_INCORRECTO);
  }

  limpiarFallosLogin(clave);
  return continuarLoginTrasIdentidad(usuario);
}
