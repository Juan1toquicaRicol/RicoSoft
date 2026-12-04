import bcrypt from "bcryptjs";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { prisma } from "../../config/prisma";
import {
  loadSessionUser,
  listarTenantsAccesibles,
  TenantAccesible,
  SessionUser,
} from "../../lib/permissions";
import { esDominioCorporativoValido, obtenerTenantPorCorreo } from "../../lib/dominios";
import { BCRYPT_COST, costoDeHashBcrypt, validarPasswordSegura } from "../../lib/password";
import { resolverNombreUsuario } from "../../lib/nombre-persona";
import { whereAlcance } from "../../lib/alcance";
import { AuthError } from "./auth.errors";
import { limpiarFallosLogin, loginBloqueado, registrarFalloLogin } from "../../lib/login-bloqueo";
import { ALGORITMO_JWT } from "../../lib/jwt-config";
import {
  asegurarEnvioCorreoDisponible,
  crearYEnviarCodigo,
  verificacionCorreoHabilitada,
} from "./verificacion-correo.service";

const JWT_SECRET = process.env.JWT_SECRET as string;

type LoginResult =
  | { requiresTenantSelection: false; token: string; user: SessionUser }
  | { requiresTenantSelection: true; selectionToken: string; tenants: TenantAccesible[] };

/** Resultado del paso 1 del login: además de LoginResult, puede pedir el segundo factor. */
export type LoginPaso1Result = LoginResult | { requiresMfa: true; mfaToken: string };

export interface MfaTokenPayload {
  sub: string;
  purpose: "mfa";
}

interface SelectionTokenPayload {
  sub: string;
  purpose: "select-tenant";
}

// AuthError vive en auth.errors.ts (lo comparten este servicio y el de
// verificación de correo); se re-exporta aquí para no cambiar los imports existentes.
export { AuthError };

// --- 1. REGISTRO DE USUARIO ---
export const registerUserService = async (data: {
  nombre?: string;
  nombres?: string;
  apellidos?: string;
  email: string;
  password: string;
  departamentoId: string;
}) => {
  const { email, password, departamentoId } = data;

  // nombres + apellidos (o solo `nombre`): `nombre` se deriva de los dos; ver lib/nombre-persona.ts.
  const datosNombre = resolverNombreUsuario(data);
  if (!datosNombre) {
    throw new AuthError("El nombre es obligatorio.");
  }

  // Validar el dominio del correo. esDominioCorporativoValido es solo un
  // filtro rápido de formato ("¿es un dominio corporativo reconocido en
  // general?"); a qué EMPRESA pertenece ese dominio se resuelve después,
  // contra Tenant.dominioCorporativo en la base de datos — nunca con
  // tenant.findFirst() ni ningún otro criterio arbitrario.
  const emailLimpio = email.trim().toLowerCase();

  if (!esDominioCorporativoValido(emailLimpio)) {
    throw new AuthError(
      "Solo se permiten registros con correos autorizados (@ricol.com.co, @flexipackdecolombia.com, @greensolutions.com.co).",
    );
  }

  if (!departamentoId || typeof departamentoId !== "string") {
    throw new AuthError("Debes indicar a qué departamento perteneces.");
  }

  const errorPassword = validarPasswordSegura(password);
  if (errorPassword) {
    throw new AuthError(errorPassword);
  }

  // Verificar si el usuario ya existe
  const usuarioExistente = await prisma.user.findUnique({
    where: { email: emailLimpio },
  });

  const verificarCorreo = verificacionCorreoHabilitada();

  if (usuarioExistente) {
    // Registro anterior que nunca verificó su correo: se le ofrece pedir otro
    // código (409) en vez de dejarlo sin salida. No se sobrescribe la cuenta.
    if (
      verificarCorreo &&
      usuarioExistente.emailVerificacionPendiente &&
      !usuarioExistente.activo
    ) {
      throw new AuthError(
        "Ya hay un registro pendiente de verificar con este correo. Escribe el código que te enviamos o pide uno nuevo.",
        409,
      );
    }
    throw new AuthError("El correo electrónico ya se encuentra registrado.");
  }

  // Con la verificación activa, sin proveedor de correo no se crea la cuenta:
  // quedaría un registro que nadie puede verificar.
  if (verificarCorreo) asegurarEnvioCorreoDisponible();

  // Encriptar la contraseña
  const hashedPassword = await bcrypt.hash(password, BCRYPT_COST);

  // El tenant SIEMPRE sale del dominio del correo, resuelto en la base de
  // datos (Tenant.dominioCorporativo). Si el dominio pasó el filtro de
  // formato de arriba pero ningún tenant lo tiene configurado todavía (o el
  // tenant está desactivado), se rechaza el registro explícitamente — nunca
  // se cae a "el primer tenant que exista" ni a un tenant por defecto.
  const tenant = await obtenerTenantPorCorreo(emailLimpio);
  if (!tenant) {
    throw new AuthError(
      "Tu dominio de correo no tiene una empresa asociada en el sistema todavía. Contacta al administrador.",
    );
  }
  if (!tenant.activo) {
    throw new AuthError(
      "La empresa asociada a tu correo no está activa actualmente. Contacta al administrador.",
    );
  }

  // El departamento debe existir, ser accesible para ese tenant (propio o
  // GENERAL — mismo criterio que GET /departamentos/publico, que es lo que
  // llena el select del formulario) y estar activo. esSistemas=true se
  // excluye explícitamente: calcularPermisosEfectivos (lib/permissions.ts)
  // le da a cualquier usuario de un departamento así TODOS los permisos del
  // sistema, igual que un superadmin — un autoregistro público jamás puede
  // aterrizar ahí, sin importar qué tan "correcto" luzca el dominio de correo.
  const departamento = await prisma.departamento.findFirst({
    where: { id: departamentoId, ...whereAlcance(tenant.id), activo: true, esSistemas: false },
  });
  if (!departamento) {
    throw new AuthError("El departamento seleccionado no es válido.");
  }

  // Crear el usuario en SQL Server. rol/isSuperadmin/rolId NUNCA se toman del
  // body de la petición (ni siquiera están en la firma de esta función): un
  // autoregistro siempre entra como colaborador sin rol asignado, con cero
  // permisos.
  const nuevoUsuario = await prisma.user.create({
    data: {
      ...datosNombre,
      email: emailLimpio,
      passwordHash: hashedPassword,
      tenantId: tenant.id,
      departamentoId: departamento.id,
      rol: "USER",
      // La cuenta nace INACTIVA: queda pendiente de aprobación explícita de un
      // administrador. Alineado con el mensaje del registro y con
      // loginUserService, que rechaza cuentas inactivas. Con la verificación de
      // correo activa, además no se puede activar hasta verificar el correo.
      activo: false,
      emailVerificacionPendiente: verificarCorreo,
    },
    select: {
      id: true,
      nombre: true,
      email: true,
      tenantId: true,
      createdAt: true,
    },
  });

  await prisma.auditoria.create({
    data: {
      tenantId: tenant.id,
      usuarioId: nuevoUsuario.id,
      usuarioAfectado: nuevoUsuario.email,
      accion: "USUARIO_AUTOREGISTRADO",
      detalle: `${nuevoUsuario.nombre} se autoregistró en ${tenant.nombre} (dominio de correo).`,
      entidadTipo: "User",
      entidadId: nuevoUsuario.id,
    },
  });

  // Si el envío falla, la cuenta ya quedó creada y pendiente: la persona puede
  // pedir otro código con "Reenviar código".
  const correoEnviado = verificarCorreo ? await crearYEnviarCodigo(nuevoUsuario) : false;

  return { usuario: nuevoUsuario, requiereVerificacion: verificarCorreo, correoEnviado };
};

/**
 * Emite el JWT final de sesión y registra en auditoría. `accion`/`detalle`
 * distinguen un login normal de un cambio de empresa dentro de la app (mismo
 * mecanismo de emisión de token, pero es un evento distinto a efectos de
 * trazabilidad — ver switchTenantService).
 */
async function emitirSesion(
  userId: string,
  tokenVersion: number,
  tenantId: string,
  accion: string = "LOGIN",
  detalle?: string,
): Promise<LoginResult> {
  const sessionUser = await loadSessionUser(userId, tenantId);
  if (!sessionUser) {
    throw new AuthError("No se pudo cargar la sesión para el tenant seleccionado.");
  }

  await prisma.auditoria.create({
    data: {
      tenantId,
      usuarioId: userId,
      accion,
      detalle: detalle ?? `Inicio de sesión de ${sessionUser.email}`,
    },
  });

  const token = jwt.sign({ sub: userId, tv: tokenVersion, tenantId }, JWT_SECRET, {
    algorithm: ALGORITMO_JWT,
    expiresIn: "8h",
  });
  return { requiresTenantSelection: false, token, user: sessionUser };
}

// Hash bcrypt (mismo costo que los reales) de un valor aleatorio descartado,
// solo para igualar el tiempo de respuesta cuando el correo no existe.
let hashFalso: Promise<string> | undefined;
function obtenerHashFalso(): Promise<string> {
  hashFalso ??= bcrypt.hash(crypto.randomUUID(), BCRYPT_COST);
  return hashFalso;
}

// --- 2. LOGIN DE USUARIO (paso 1: identidad) ---
export const loginUserService = async (data: {
  email: string;
  password: string;
}): Promise<LoginPaso1Result> => {
  const { email, password } = data;
  const emailLimpio = email.trim().toLowerCase();

  // Bloqueo temporal por cuenta tras varios fallos seguidos. Se decide ANTES de consultar la
  // base de datos o de ejecutar bcrypt, y es idéntico para correos reales e inexistentes (se
  // cuenta por el correo escrito), así que tampoco permite enumerar cuentas.
  if (loginBloqueado(emailLimpio)) {
    throw new AuthError(
      "Demasiados intentos fallidos para esta cuenta. Intenta de nuevo en unos minutos.",
      429,
    );
  }

  // Buscar al usuario por correo
  const usuario = await prisma.user.findUnique({
    where: { email: emailLimpio },
  });

  const MENSAJE_CREDENCIALES_INVALIDAS = "Credenciales inválidas. Correo o contraseña incorrectos.";

  if (!usuario) {
    registrarFalloLogin(emailLimpio);
    // Mismo costo de bcrypt que un correo existente: sin esto, la respuesta
    // inmediata de un correo inexistente (vs. ~decenas de ms de un existente)
    // permitiría enumerar cuentas midiendo el tiempo de respuesta.
    await bcrypt.compare(password, await obtenerHashFalso());
    throw new AuthError(MENSAJE_CREDENCIALES_INVALIDAS);
  }

  // Comparar contraseñas ANTES de revelar el estado de la cuenta: si el
  // estado (activa/inactiva) se comprobara primero, un correo existente pero
  // desactivado respondería distinto a uno inexistente, permitiendo
  // enumerar qué cuentas existen (y cuáles fueron desactivadas) sin conocer
  // ninguna contraseña. Solo después de confirmar la contraseña correcta se
  // revela el motivo específico (cuenta inactiva) — en ese punto quien
  // pregunta ya demostró conocer la credencial real.
  const esPasswordValida = await bcrypt.compare(password, usuario.passwordHash);

  if (!esPasswordValida) {
    const reciénBloqueada = registrarFalloLogin(emailLimpio);
    // Solo se audita el intento fallido cuando ya sabemos a qué usuario/
    // tenant reales corresponde (Auditoria exige usuarioId y tenantId no
    // nulos) — un intento contra un correo que no existe no puede auditarse
    // en esta tabla; ver nota en el reporte de seguridad sobre esa limitación.
    await prisma.auditoria.create({
      data: {
        tenantId: usuario.tenantId,
        usuarioId: usuario.id,
        usuarioAfectado: usuario.email,
        accion: "LOGIN_FALLIDO",
        detalle: `Intento de inicio de sesión con contraseña incorrecta para ${usuario.email}.`,
      },
    });
    if (reciénBloqueada) {
      await prisma.auditoria.create({
        data: {
          tenantId: usuario.tenantId,
          usuarioId: usuario.id,
          usuarioAfectado: usuario.email,
          accion: "LOGIN_BLOQUEADO",
          detalle: `Cuenta ${usuario.email} bloqueada temporalmente por intentos fallidos repetidos.`,
        },
      });
    }
    throw new AuthError(MENSAJE_CREDENCIALES_INVALIDAS);
  }

  limpiarFallosLogin(emailLimpio);

  // Recién aquí, con la contraseña ya confirmada, es seguro revelar el
  // estado de la cuenta.
  if (!usuario.activo) {
    throw new AuthError("La cuenta se encuentra inactiva.");
  }

  await prisma.user.update({
    where: { id: usuario.id },
    data: { lastLoginAt: new Date() },
  });

  // Hash guardado con un costo de bcrypt menor al vigente: se actualiza ahora que se conoce la
  // contraseña en claro. Es "mejor esfuerzo": un fallo aquí no debe impedir el ingreso.
  const costoActual = costoDeHashBcrypt(usuario.passwordHash);
  if (costoActual !== null && costoActual < BCRYPT_COST) {
    try {
      await prisma.user.update({
        where: { id: usuario.id },
        data: { passwordHash: await bcrypt.hash(password, BCRYPT_COST) },
      });
    } catch (error) {
      console.error("No se pudo actualizar el costo del hash de contraseña:", error);
    }
  }

  // Segundo factor activo: la contraseña sola NO abre sesión ni da el token de selección de
  // empresa. Se emite un token corto que solo sirve para /auth/mfa/verificar.
  if (usuario.totpActivadoAt) {
    const mfaToken = jwt.sign(
      { sub: usuario.id, purpose: "mfa" } satisfies MfaTokenPayload,
      JWT_SECRET,
      {
        algorithm: ALGORITMO_JWT,
        expiresIn: "5m",
      },
    );
    return { requiresMfa: true, mfaToken };
  }

  return continuarLoginTrasIdentidad(usuario);
};

/**
 * Tramo final del login, una vez comprobada la identidad (contraseña y, si aplica, segundo
 * factor): varias empresas -> token de selección; una sola -> sesión directa.
 */
export async function continuarLoginTrasIdentidad(usuario: {
  id: string;
  tokenVersion: number;
  tenantId: string;
}): Promise<LoginResult> {
  const tenants = await listarTenantsAccesibles(usuario.id);

  // Varias empresas accesibles (tenant hogar + membresías activas): no se
  // emite el JWT final todavía, se pide elegir primero con un token corto de
  // solo-identidad (no sirve para llamar a ningún endpoint protegido).
  if (tenants.length > 1) {
    const selectionToken = jwt.sign(
      { sub: usuario.id, purpose: "select-tenant" } satisfies SelectionTokenPayload,
      JWT_SECRET,
      { algorithm: ALGORITMO_JWT, expiresIn: "5m" },
    );
    return { requiresTenantSelection: true, selectionToken, tenants };
  }

  // Un solo tenant accesible: se entra directo, como antes.
  return emitirSesion(usuario.id, usuario.tokenVersion, usuario.tenantId);
}

// --- 2b. LOGIN DE USUARIO (paso 2: elegir empresa, solo si hay más de una) ---
export const selectTenantService = async (data: {
  selectionToken: string;
  tenantId: string;
}): Promise<LoginResult> => {
  const { selectionToken, tenantId } = data;

  let payload: SelectionTokenPayload;
  try {
    payload = jwt.verify(selectionToken, JWT_SECRET, {
      algorithms: [ALGORITMO_JWT],
    }) as SelectionTokenPayload;
  } catch {
    throw new AuthError("La selección de empresa expiró. Vuelve a iniciar sesión.");
  }
  if (payload.purpose !== "select-tenant") {
    throw new AuthError("Token de selección inválido.");
  }

  const usuario = await prisma.user.findUnique({ where: { id: payload.sub } });
  if (!usuario || !usuario.activo) {
    throw new AuthError("Cuenta inválida o inactiva.");
  }

  // Nunca confiar en la lista de tenants que mandó el cliente: se recalcula
  // server-side cuáles son realmente accesibles para este usuario, para que
  // nadie pueda "elegir" un tenant al que no tiene membresía.
  const tenantsAccesibles = await listarTenantsAccesibles(usuario.id);
  if (!tenantsAccesibles.some((t) => t.id === tenantId)) {
    throw new AuthError("No tienes acceso a esa empresa.");
  }

  return emitirSesion(usuario.id, usuario.tokenVersion, tenantId);
};

/**
 * Cambio de empresa DENTRO de la app, ya con sesión activa (a diferencia de
 * selectTenantService, que es el paso 2 del login antes de tener un JWT
 * completo). El usuario debe llegar autenticado (requireAuth en la ruta); el
 * único dato que manda es a qué tenant quiere cambiar, y el backend siempre
 * recalcula server-side si ese tenant es realmente accesible — nunca se
 * confía en localStorage/estado del frontend para decidir el tenant.
 */
export const switchTenantService = async (data: {
  userId: string;
  tenantId: string;
}): Promise<LoginResult> => {
  const { userId, tenantId } = data;

  const usuario = await prisma.user.findUnique({ where: { id: userId } });
  if (!usuario || !usuario.activo) {
    throw new AuthError("Cuenta inválida o inactiva.");
  }

  const tenantsAccesibles = await listarTenantsAccesibles(userId);
  const tenantDestino = tenantsAccesibles.find((t) => t.id === tenantId);
  if (!tenantDestino) {
    throw new AuthError("No tienes acceso a esa empresa.");
  }

  return emitirSesion(
    usuario.id,
    usuario.tokenVersion,
    tenantId,
    "CAMBIO_EMPRESA",
    `${usuario.email} cambió de empresa activa a "${tenantDestino.nombre}".`,
  );
};

// --- 4. CIERRE DE SESIÓN ---
/**
 * Cierra la sesión de verdad: incrementa tokenVersion, con lo que el JWT actual (y cualquier
 * otro emitido antes para este usuario) deja de ser válido en el servidor aunque no haya
 * vencido. Es el mismo mecanismo que ya usa el cambio de contraseña. Contrapartida: cerrar
 * sesión en un equipo cierra también las sesiones del usuario en sus otros equipos.
 */
export const logoutService = async (data: { userId: string; tenantId: string }): Promise<void> => {
  const { userId, tenantId } = data;
  const usuario = await prisma.user.update({
    where: { id: userId },
    data: { tokenVersion: { increment: 1 } },
    select: { email: true },
  });
  await prisma.auditoria.create({
    data: {
      tenantId,
      usuarioId: userId,
      accion: "LOGOUT",
      detalle: `Cierre de sesión de ${usuario.email}`,
    },
  });
};
