import { Router } from "express";
import rateLimit from "express-rate-limit";
import {
  registerController,
  loginController,
  selectTenantController,
  meController,
  tenantsAccesiblesController,
  switchTenantController,
  verificarCorreoController,
  reenviarCodigoController,
  logoutController,
  solicitarRecuperacionController,
  restablecerPasswordController,
  verificarMfaController,
  estadoMfaController,
  configurarMfaController,
  activarMfaController,
  desactivarMfaController,
} from "./auth.controller";
import { authenticateJWT } from "../../middleware/auth.middleware";
import { validarBody } from "../../middleware/validate.middleware";
import {
  registerSchema,
  loginSchema,
  selectTenantSchema,
  switchTenantSchema,
  verificarCorreoSchema,
  reenviarCodigoSchema,
  solicitarRecuperacionSchema,
  restablecerPasswordSchema,
  verificarMfaSchema,
  activarMfaSchema,
  desactivarMfaSchema,
} from "./auth.schemas";

const router = Router();

// Límite anti fuerza-bruta: 10 intentos por IP cada 15 minutos en los
// endpoints de autenticación. No cuenta los intentos exitosos, solo los
// fallidos/repetidos, para no bloquear a alguien que solo está iniciando
// sesión varias veces seguidas legítimamente.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { message: "Demasiados intentos. Intenta de nuevo en unos minutos." },
});

// Recuperación de contraseña. "Solicitar" cuenta TODAS las peticiones (también las exitosas:
// si no, alguien podría disparar correos sin tope): 5 cada 15 minutos por IP.
const solicitarRecuperacionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Demasiados intentos. Intenta de nuevo en unos minutos." },
});

// POST /api/auth/recuperar-password/solicitar y POST /api/auth/recuperar-password/restablecer
router.post(
  "/recuperar-password/solicitar",
  solicitarRecuperacionLimiter,
  validarBody(solicitarRecuperacionSchema),
  solicitarRecuperacionController,
);
router.post(
  "/recuperar-password/restablecer",
  authLimiter,
  validarBody(restablecerPasswordSchema),
  restablecerPasswordController,
);

// Endpoint de registro: POST /api/auth/register
router.post("/register", authLimiter, validarBody(registerSchema), registerController);

// Verificación del correo del autoregistro (solo con REGISTRO_VERIFICACION_CORREO_ENABLED):
// POST /api/auth/register/verificar-correo y POST /api/auth/register/reenviar-codigo
router.post(
  "/register/verificar-correo",
  authLimiter,
  validarBody(verificarCorreoSchema),
  verificarCorreoController,
);
router.post(
  "/register/reenviar-codigo",
  authLimiter,
  validarBody(reenviarCodigoSchema),
  reenviarCodigoController,
);

// Endpoint de login: POST /api/auth/login
router.post("/login", authLimiter, validarBody(loginSchema), loginController);

// Paso 2 del login cuando el usuario tiene el segundo factor activado:
// POST /api/auth/mfa/verificar
router.post("/mfa/verificar", authLimiter, validarBody(verificarMfaSchema), verificarMfaController);

// Gestión del segundo factor del propio usuario (requiere sesión):
router.get("/mfa/estado", authenticateJWT, estadoMfaController);
router.post("/mfa/configurar", authenticateJWT, authLimiter, configurarMfaController);
router.post(
  "/mfa/activar",
  authenticateJWT,
  authLimiter,
  validarBody(activarMfaSchema),
  activarMfaController,
);
router.post(
  "/mfa/desactivar",
  authenticateJWT,
  authLimiter,
  validarBody(desactivarMfaSchema),
  desactivarMfaController,
);

// Paso 2 del login cuando el usuario tiene más de una empresa accesible:
// POST /api/auth/select-tenant
router.post("/select-tenant", authLimiter, validarBody(selectTenantSchema), selectTenantController);

// Cierre de sesión real (invalida el token en el servidor): POST /api/auth/logout
router.post("/logout", authenticateJWT, logoutController);

// Endpoint de sesión actual: GET /api/auth/me
router.get("/me", authenticateJWT, meController);

// Empresas a las que el usuario autenticado puede cambiarse (para el
// selector de empresa del menú principal): GET /api/auth/tenants-accesibles
router.get("/tenants-accesibles", authenticateJWT, tenantsAccesiblesController);

// Cambio de empresa dentro de la app, ya con sesión activa:
// POST /api/auth/switch-tenant
router.post(
  "/switch-tenant",
  authLimiter,
  authenticateJWT,
  validarBody(switchTenantSchema),
  switchTenantController,
);

export default router;
