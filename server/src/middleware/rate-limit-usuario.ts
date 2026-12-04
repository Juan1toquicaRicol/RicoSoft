import type { AuthenticatedRequest } from "./auth.middleware";
import rateLimit from "express-rate-limit";
import { ipKeyGenerator } from "express-rate-limit";

/**
 * Límite de peticiones POR USUARIO (no por IP) para los módulos que consultan SIESA o hacen
 * agregaciones pesadas. Debe montarse DESPUÉS de authenticateJWT: la llave es el usuario y la
 * empresa activa de la sesión, nunca un dato enviado por el cliente. Sin sesión (no debería
 * ocurrir) cae a la IP.
 *
 * El tope es holgado a propósito: una pantalla de analítica dispara varias peticiones en
 * paralelo, y esto solo debe frenar scripts o bucles descontrolados, no el uso normal.
 */
export const LIMITE_CONSULTAS_PESADAS_POR_MINUTO = 240;

export function llaveLimitePorUsuario(req: Pick<AuthenticatedRequest, "user" | "ip">): string {
  const user = req.user;
  if (user?.id) return `u:${user.tenantId}:${user.id}`;
  return `ip:${ipKeyGenerator(req.ip ?? "")}`;
}

export function crearLimitadorPorUsuario(limit: number = LIMITE_CONSULTAS_PESADAS_POR_MINUTO) {
  return rateLimit({
    windowMs: 60 * 1000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => llaveLimitePorUsuario(req as AuthenticatedRequest),
    message: {
      message: "Demasiadas consultas en poco tiempo. Espera un momento e intenta de nuevo.",
    },
  });
}

/** Instancia compartida por los módulos pesados (cada router la monta tras authenticateJWT). */
export const limitarConsultasPesadas = crearLimitadorPorUsuario();
