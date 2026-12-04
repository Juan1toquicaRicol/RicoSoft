import crypto from "crypto";
import bcrypt from "bcryptjs";
import { prisma } from "../../config/prisma";
import { obtenerProveedorCorreoSaliente } from "../../lib/correo-saliente";
import { BCRYPT_COST, validarPasswordSegura } from "../../lib/password";
import { limpiarFallosLogin } from "../../lib/login-bloqueo";
import { AuthError } from "./auth.errors";

/**
 * "Olvidé mi contraseña": se envía al correo un código de 6 dígitos de un solo uso (vigencia
 * 30 min). Solo se guarda su HMAC. Al restablecer, la contraseña cambia, tokenVersion se
 * incrementa (cierra todas las sesiones abiertas) y se limpia el bloqueo por intentos.
 *
 * - La respuesta de "solicitar" es siempre la misma exista o no la cuenta (no revela cuentas).
 * - Solo cuentas activas, con el correo verificado/no pendiente y que NO sean superadmin: la
 *   cuenta de superadmin se recupera con un superadmin o por consola (no por correo).
 * - Un código nuevo invalida los anteriores (solo vale el más reciente).
 * - Los intentos de código incorrecto se cuentan de forma atómica ANTES de comparar.
 */

export const VIGENCIA_CODIGO_RECUPERACION_MS = 30 * 60_000;
export const MAX_INTENTOS_CODIGO_RECUPERACION = 5;
export const ESPERA_REENVIO_RECUPERACION_MS = 60_000;

export const MENSAJE_RECUPERACION_SOLICITADA =
  "Si existe una cuenta con ese correo, te enviamos un código para restablecer la contraseña.";
export const MENSAJE_RECUPERACION_NO_DISPONIBLE =
  "La recuperación de contraseña no está disponible en este momento. Contacta a un administrador.";
export const MENSAJE_CODIGO_RECUPERACION_INVALIDO =
  "El código no es válido o ya venció. Pide uno nuevo.";
export const MENSAJE_CODIGO_RECUPERACION_INCORRECTO = "El código es incorrecto.";
export const MENSAJE_DEMASIADOS_INTENTOS_RECUPERACION =
  "Demasiados intentos con este código. Pide uno nuevo.";

function secreto(): string {
  const valor = process.env.JWT_SECRET;
  if (!valor) throw new Error("JWT_SECRET no está configurado.");
  return valor;
}

/** HMAC con el secreto del servidor, con un prefijo propio para que un código de verificación de
 * correo nunca valga como código de recuperación (ni al revés). */
export function hashCodigoRecuperacion(codigo: string): string {
  return crypto.createHmac("sha256", secreto()).update(`recuperacion:${codigo}`).digest("hex");
}

function codigoCoincide(codigo: string, hashGuardado: string): boolean {
  const a = Buffer.from(hashCodigoRecuperacion(codigo), "hex");
  const b = Buffer.from(hashGuardado, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function generarCodigo(): string {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
}

async function buscarCuentaRecuperable(email: string) {
  const usuario = await prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() },
    select: {
      id: true,
      email: true,
      tenantId: true,
      activo: true,
      isSuperadmin: true,
      emailVerificacionPendiente: true,
    },
  });
  if (!usuario || !usuario.activo || usuario.isSuperadmin || usuario.emailVerificacionPendiente) {
    return null;
  }
  return usuario;
}

/**
 * Solicita el código. Falla cerrado (503) si no hay forma de enviar correos, ANTES de mirar si
 * la cuenta existe (así el 503 no filtra cuentas). Para cuentas inexistentes/no elegibles no hace
 * nada y responde igual.
 */
export async function solicitarRecuperacionPasswordService(data: { email: string }): Promise<void> {
  const proveedor = obtenerProveedorCorreoSaliente();
  if (!proveedor) throw new AuthError(MENSAJE_RECUPERACION_NO_DISPONIBLE, 503);

  const usuario = await buscarCuentaRecuperable(data.email);
  if (!usuario) return;

  const ultimo = await prisma.codigoRecuperacionPassword.findFirst({
    where: { userId: usuario.id },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  // Pedir antes de tiempo no revela nada: se responde igual que si se hubiera enviado.
  if (ultimo && Date.now() - ultimo.createdAt.getTime() < ESPERA_REENVIO_RECUPERACION_MS) return;

  const codigo = generarCodigo();
  const ahora = new Date();
  await prisma.codigoRecuperacionPassword.create({
    data: {
      userId: usuario.id,
      codigoHash: hashCodigoRecuperacion(codigo),
      expiraEn: new Date(ahora.getTime() + VIGENCIA_CODIGO_RECUPERACION_MS),
      createdAt: ahora,
    },
  });

  try {
    await proveedor.enviar({
      para: usuario.email,
      asunto: "Restablecer tu contraseña de RicoSoft",
      texto:
        `Tu código para restablecer la contraseña de RicoSoft es: ${codigo}\n\n` +
        `Vence en ${VIGENCIA_CODIGO_RECUPERACION_MS / 60_000} minutos y solo se puede usar una vez.\n\n` +
        "Si no lo pediste tú, ignora este correo: tu contraseña no cambia.",
    });
  } catch (error) {
    // No se informa al cliente: un fallo de envío distinguible filtraría que la cuenta existe.
    console.error(
      "[recuperacion-password] No se pudo enviar el código:",
      error instanceof Error ? error.message : error,
    );
  }

  await prisma.auditoria.create({
    data: {
      tenantId: usuario.tenantId,
      usuarioId: usuario.id,
      usuarioAfectado: usuario.email,
      accion: "PASSWORD_RECUPERACION_SOLICITADA",
      detalle: `Se solicitó un código de recuperación de contraseña para ${usuario.email}.`,
      entidadTipo: "User",
      entidadId: usuario.id,
    },
  });
}

/** Valida el código y fija la nueva contraseña. Mensajes genéricos (no revelan si hay cuenta). */
export async function restablecerPasswordService(data: {
  email: string;
  codigo: string;
  password: string;
}): Promise<void> {
  const errorPolitica = validarPasswordSegura(data.password);
  if (errorPolitica) throw new AuthError(errorPolitica);

  const usuario = await buscarCuentaRecuperable(data.email);
  if (!usuario) throw new AuthError(MENSAJE_CODIGO_RECUPERACION_INVALIDO);

  const ultimo = await prisma.codigoRecuperacionPassword.findFirst({
    where: { userId: usuario.id },
    orderBy: { createdAt: "desc" },
  });
  if (!ultimo || ultimo.usadoEn || ultimo.expiraEn.getTime() <= Date.now()) {
    throw new AuthError(MENSAJE_CODIGO_RECUPERACION_INVALIDO);
  }

  const { count: intentoContado } = await prisma.codigoRecuperacionPassword.updateMany({
    where: { id: ultimo.id, usadoEn: null, intentos: { lt: MAX_INTENTOS_CODIGO_RECUPERACION } },
    data: { intentos: { increment: 1 } },
  });
  if (intentoContado === 0) throw new AuthError(MENSAJE_DEMASIADOS_INTENTOS_RECUPERACION, 429);

  if (!codigoCoincide(data.codigo, ultimo.codigoHash)) {
    await prisma.auditoria.create({
      data: {
        tenantId: usuario.tenantId,
        usuarioId: usuario.id,
        usuarioAfectado: usuario.email,
        accion: "PASSWORD_RECUPERACION_FALLIDA",
        detalle: `Código de recuperación incorrecto para ${usuario.email}.`,
        entidadTipo: "User",
        entidadId: usuario.id,
      },
    });
    throw new AuthError(MENSAJE_CODIGO_RECUPERACION_INCORRECTO);
  }

  const passwordHash = await bcrypt.hash(data.password, BCRYPT_COST);

  // Todo o nada: consumir el código, cambiar la contraseña, cerrar sesiones y auditar.
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.codigoRecuperacionPassword.updateMany({
      where: { id: ultimo.id, usadoEn: null },
      data: { usadoEn: new Date() },
    });
    if (count === 0) throw new AuthError(MENSAJE_CODIGO_RECUPERACION_INVALIDO);

    await tx.user.update({
      where: { id: usuario.id },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });
    await tx.auditoria.create({
      data: {
        tenantId: usuario.tenantId,
        usuarioId: usuario.id,
        usuarioAfectado: usuario.email,
        accion: "PASSWORD_RECUPERADA",
        detalle: `${usuario.email} restableció su contraseña con un código enviado a su correo.`,
        entidadTipo: "User",
        entidadId: usuario.id,
      },
    });
  });

  // Quien recuperó la cuenta no debe seguir bloqueado por intentos fallidos previos.
  limpiarFallosLogin(usuario.email);
}
