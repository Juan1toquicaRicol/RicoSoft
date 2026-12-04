import { Request, Response } from "express";
import {
  registerUserService,
  loginUserService,
  logoutService,
  selectTenantService,
  switchTenantService,
  AuthError,
} from "./auth.service";
import {
  reenviarCodigoCorreoService,
  verificarCodigoCorreoService,
} from "./verificacion-correo.service";
import {
  MENSAJE_RECUPERACION_SOLICITADA,
  restablecerPasswordService,
  solicitarRecuperacionPasswordService,
} from "./recuperacion-password.service";
import {
  activarMfaService,
  desactivarMfaPropioService,
  estadoMfaService,
  iniciarConfiguracionMfaService,
  verificarMfaLoginService,
} from "./mfa.service";
import { listarTenantsAccesibles } from "../../lib/permissions";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";

/** Mensaje genérico para errores inesperados en rutas de autenticación. */
export const MENSAJE_AUTH_INESPERADO =
  "No fue posible procesar la autenticación. Por favor, intente más tarde.";

/**
 * Respuesta de error de las rutas de autenticación. Un AuthError (controlado)
 * conserva su mensaje y el `status` propio del endpoint; cualquier otra
 * excepción (Prisma, infraestructura, bug) se registra SOLO en el log interno y
 * el cliente recibe un 500 genérico — nunca error.message crudo.
 */
function responderErrorAuth(
  res: Response,
  error: unknown,
  statusControlado: number,
  contexto: string,
) {
  if (error instanceof AuthError) {
    return res.status(error.status ?? statusControlado).json({ message: error.message });
  }
  console.error(`Error inesperado en ${contexto}:`, error);
  return res.status(500).json({ message: MENSAJE_AUTH_INESPERADO });
}

export const registerController = async (req: Request, res: Response) => {
  try {
    // La forma del body (campos presentes, tipo string) ya la valida el
    // middleware validarBody(registerSchema) en la ruta.
    const { nombre, nombres, apellidos, email, password, departamentoId } = req.body;

    const { usuario, requiereVerificacion, correoEnviado } = await registerUserService({
      nombre,
      nombres,
      apellidos,
      email,
      password,
      departamentoId,
    });

    let message =
      "Registro recibido. Tu cuenta queda pendiente de aprobación por un administrador antes de poder iniciar sesión.";
    if (requiereVerificacion) {
      message = correoEnviado
        ? "Te enviamos un código de 6 dígitos a tu correo. Escríbelo para verificarlo; al hacerlo tu cuenta quedará activa."
        : 'Tu cuenta se creó, pero no pudimos enviar el código de verificación. Usa "Reenviar código" en unos minutos.';
    }

    return res.status(201).json({ message, requiereVerificacion, user: usuario });
  } catch (error) {
    return responderErrorAuth(res, error, 400, "el registro");
  }
};

// --- VERIFICACIÓN DEL CORREO DEL AUTOREGISTRO (código de 6 dígitos) ---
export const verificarCorreoController = async (req: Request, res: Response) => {
  try {
    const { email, codigo } = req.body;
    await verificarCodigoCorreoService({ email, codigo });
    return res.status(200).json({
      message:
        "Correo verificado. Tu cuenta ya está activa: inicia sesión con tu correo y contraseña.",
    });
  } catch (error) {
    return responderErrorAuth(res, error, 400, "la verificación del correo");
  }
};

export const reenviarCodigoController = async (req: Request, res: Response) => {
  try {
    const { email } = req.body;
    await reenviarCodigoCorreoService({ email });
    // Misma respuesta exista o no un registro pendiente con ese correo.
    return res.status(200).json({
      message: "Si hay un registro pendiente con ese correo, te enviamos un código nuevo.",
    });
  } catch (error) {
    return responderErrorAuth(res, error, 400, "el reenvío del código");
  }
};

export const solicitarRecuperacionController = async (req: Request, res: Response) => {
  try {
    await solicitarRecuperacionPasswordService({ email: req.body.email });
    // Misma respuesta exista o no la cuenta.
    return res.status(200).json({ message: MENSAJE_RECUPERACION_SOLICITADA });
  } catch (error) {
    return responderErrorAuth(res, error, 400, "la solicitud de recuperación de contraseña");
  }
};

export const restablecerPasswordController = async (req: Request, res: Response) => {
  try {
    const { email, codigo, password } = req.body;
    await restablecerPasswordService({ email, codigo, password });
    return res.status(200).json({
      message: "Contraseña restablecida. Ya puedes iniciar sesión con la nueva contraseña.",
    });
  } catch (error) {
    return responderErrorAuth(res, error, 400, "el restablecimiento de contraseña");
  }
};

// --- NUEVO CONTROLADOR DE LOGIN ---
export const loginController = async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    const resultado = await loginUserService({ email, password });

    if ("requiresMfa" in resultado) {
      return res.status(200).json({ requiresMfa: true, mfaToken: resultado.mfaToken });
    }

    if (resultado.requiresTenantSelection) {
      return res.status(200).json({
        requiresTenantSelection: true,
        selectionToken: resultado.selectionToken,
        tenants: resultado.tenants,
      });
    }

    return res.status(200).json({
      message: "Inicio de sesión exitoso.",
      token: resultado.token,
      user: resultado.user,
    });
  } catch (error) {
    return responderErrorAuth(res, error, 401, "el inicio de sesión");
  }
};

// --- SEGUNDO FACTOR (TOTP) ---
export const verificarMfaController = async (req: Request, res: Response) => {
  try {
    const resultado = await verificarMfaLoginService({
      mfaToken: req.body.mfaToken,
      codigo: req.body.codigo,
    });
    if (resultado.requiresTenantSelection) {
      return res.status(200).json({
        requiresTenantSelection: true,
        selectionToken: resultado.selectionToken,
        tenants: resultado.tenants,
      });
    }
    return res.status(200).json({
      message: "Inicio de sesión exitoso.",
      token: resultado.token,
      user: resultado.user,
    });
  } catch (error) {
    return responderErrorAuth(res, error, 401, "la verificación del segundo factor");
  }
};

export const estadoMfaController = async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.status(200).json(await estadoMfaService(req.user!.id));
  } catch (error) {
    return responderErrorAuth(res, error, 500, "la consulta del segundo factor");
  }
};

export const configurarMfaController = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { secreto, uri } = await iniciarConfiguracionMfaService(req.user!.id, req.user!.tenantId);
    return res.status(200).json({ secreto, uri });
  } catch (error) {
    return responderErrorAuth(res, error, 400, "la configuración del segundo factor");
  }
};

export const activarMfaController = async (req: AuthenticatedRequest, res: Response) => {
  try {
    await activarMfaService(req.user!.id, req.user!.tenantId, req.body.codigo);
    return res.status(200).json({ message: "Segundo factor activado." });
  } catch (error) {
    return responderErrorAuth(res, error, 400, "la activación del segundo factor");
  }
};

export const desactivarMfaController = async (req: AuthenticatedRequest, res: Response) => {
  try {
    await desactivarMfaPropioService({
      userId: req.user!.id,
      tenantId: req.user!.tenantId,
      password: req.body.password,
      codigo: req.body.codigo,
    });
    return res
      .status(200)
      .json({ message: "Segundo factor desactivado. Vuelve a iniciar sesión." });
  } catch (error) {
    return responderErrorAuth(res, error, 400, "la desactivación del segundo factor");
  }
};

// --- CIERRE DE SESIÓN: invalida el token en el servidor (tokenVersion) ---
export const logoutController = async (req: AuthenticatedRequest, res: Response) => {
  try {
    await logoutService({ userId: req.user!.id, tenantId: req.user!.tenantId });
    return res.status(200).json({ message: "Sesión cerrada." });
  } catch (error) {
    return responderErrorAuth(res, error, 500, "el cierre de sesión");
  }
};

// --- SELECCIÓN DE EMPRESA (paso 2, solo cuando el login pide elegir) ---
export const selectTenantController = async (req: Request, res: Response) => {
  try {
    const { selectionToken, tenantId } = req.body;

    const resultado = await selectTenantService({ selectionToken, tenantId });
    if (resultado.requiresTenantSelection) {
      // No debería pasar (selectTenantService siempre emite sesión final),
      // pero se cubre por completitud del tipo.
      return res.status(500).json({ message: "No se pudo completar el inicio de sesión." });
    }

    return res.status(200).json({
      message: "Inicio de sesión exitoso.",
      token: resultado.token,
      user: resultado.user,
    });
  } catch (error) {
    return responderErrorAuth(res, error, 401, "la selección de empresa");
  }
};

// --- 3. SESIÓN ACTUAL (usada por el frontend para hidratar la sesión) ---
export const meController = async (req: AuthenticatedRequest, res: Response) => {
  return res.status(200).json({ user: req.user });
};

/**
 * Empresas a las que el usuario autenticado puede cambiarse (tenant hogar +
 * membresías activas), para poblar el selector de empresa del menú principal.
 * Recalculado siempre server-side; nunca se sirve desde algo que mandó el
 * cliente.
 */
export const tenantsAccesiblesController = async (req: AuthenticatedRequest, res: Response) => {
  const tenants = await listarTenantsAccesibles(req.user!.id);
  return res.status(200).json({ tenantActualId: req.user!.tenantId, tenants });
};

// --- CAMBIO DE EMPRESA DENTRO DE LA APP (ya con sesión activa) ---
export const switchTenantController = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { tenantId } = req.body;

    const resultado = await switchTenantService({ userId: req.user!.id, tenantId });
    if (resultado.requiresTenantSelection) {
      return res.status(500).json({ message: "No se pudo completar el cambio de empresa." });
    }

    return res.status(200).json({
      message: "Empresa cambiada correctamente.",
      token: resultado.token,
      user: resultado.user,
    });
  } catch (error) {
    return responderErrorAuth(res, error, 403, "el cambio de empresa");
  }
};
