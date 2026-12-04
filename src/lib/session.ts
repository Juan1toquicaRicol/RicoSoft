import { ApiError, fetchApi, fetchApiUpload, fetchApiBlob } from "@/config/api";

export interface SessionUser {
  id: string;
  tenantId: string;
  tenantNombre: string;
  nombre: string;
  /** null/ausentes en cuentas antiguas aún sin completar (nombre sigue siendo el nombre completo). */
  nombres?: string | null;
  apellidos?: string | null;
  email: string;
  telefono: string | null;
  rol: string | null;
  isSuperadmin: boolean;
  activo: boolean;
  permisos: string[];
}

const TOKEN_KEY = "token";
const USER_KEY = "user";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

/**
 * Reemplaza el token de sesión (login, o al cambiar la contraseña propia:
 * el backend invalida el token anterior e incluye uno nuevo en la respuesta
 * para que la sesión actual siga viva sin tener que volver a iniciar sesión).
 */
export function setToken(token: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(TOKEN_KEY, token);
}

/**
 * Lee de forma síncrona el último usuario conocido (cacheado en localStorage
 * tras fetchCurrentUser). Pensado para guards de ruta (beforeLoad), que
 * corren antes de montar React y no pueden esperar una petición async.
 * No es la fuente de verdad de permisos: el backend revalida cada endpoint
 * de todas formas, esto solo evita que el layout de administración se
 * renderice para alguien sin el permiso correspondiente.
 */
export function getCachedUser(): SessionUser | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as SessionUser) : null;
  } catch {
    return null;
  }
}

/** Evento que avisa a SessionProvider de que el servidor ya no acepta el token. */
export const EVENTO_SESION_VENCIDA = "ricosoft:sesion-vencida";

/** Mensaje fijo con el que el backend rechaza un JWT inválido, vencido o revocado (403). */
const MENSAJE_TOKEN_INVALIDO = "Token inválido o expirado.";

/**
 * ¿La respuesta significa "tu sesión ya no sirve"? 401 = sin token / usuario inactivo / sin
 * membresía; 403 con el mensaje de token inválido = JWT vencido, firma mala o revocado (cierre de
 * sesión, cambio de contraseña). Un 403 de PERMISOS ("No tienes permiso...") NO cierra la sesión.
 */
export function esSesionVencida(status: number | undefined, message: string): boolean {
  if (status === 401) return true;
  return status === 403 && message === MENSAJE_TOKEN_INVALIDO;
}

/**
 * Borra la sesión local y avisa a la UI para que lleve al login. Es idempotente: varias
 * peticiones en vuelo que fallan a la vez solo disparan el aviso una vez.
 */
function notificarSesionVencida() {
  if (typeof window === "undefined" || !getToken()) return;
  clearSession();
  window.dispatchEvent(new Event(EVENTO_SESION_VENCIDA));
}

/** Ejecuta una petición autenticada y, si el servidor rechaza la sesión, la cierra localmente. */
async function vigilandoSesion<T>(peticion: Promise<T>): Promise<T> {
  try {
    return await peticion;
  } catch (error) {
    if (error instanceof ApiError && esSesionVencida(error.status, error.message)) {
      notificarSesionVencida();
    }
    throw error;
  }
}

export function clearSession() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

const ULTIMA_EMPRESA_KEY = "ultima_empresa_tenant_id";

/**
 * Recuerda la última empresa con la que el usuario trabajó, SOLO como
 * comodidad de UX (preseleccionarla en el selector de login). Nunca se usa
 * para decidir acceso: cada login/cambio de empresa revalida contra el
 * backend igual, y si el usuario ya no tiene acceso a esta empresa, la
 * preferencia simplemente se ignora (no aparecerá en la lista real que
 * manda el servidor).
 */
export function setUltimaEmpresaPreferida(tenantId: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(ULTIMA_EMPRESA_KEY, tenantId);
}

export function getUltimaEmpresaPreferida(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(ULTIMA_EMPRESA_KEY);
}

/**
 * Pide al backend la sesión actual a partir del token guardado. Es la única
 * fuente de verdad del usuario autenticado: nunca se confía en datos de
 * localStorage para decidir permisos, solo se usan para hidratar la UI
 * mientras llega la respuesta real del servidor.
 */
export async function fetchCurrentUser(): Promise<SessionUser | null> {
  const token = getToken();
  if (!token) return null;

  try {
    const data = await fetchApi("/auth/me", {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (data.user) {
      localStorage.setItem(USER_KEY, JSON.stringify(data.user));
    }
    return (data.user as SessionUser) ?? null;
  } catch (error) {
    // Solo se descarta la sesión si el servidor la rechazó. Una caída de red, un timeout o un
    // 5xx/503 son transitorios: se conserva el token y se devuelve el último usuario conocido
    // (los permisos reales se revalidan igual en cada endpoint).
    if (error instanceof ApiError && esSesionVencida(error.status, error.message)) {
      clearSession();
      return null;
    }
    return getCachedUser();
  }
}

/**
 * Wrapper de fetchApi que adjunta el Bearer token de la sesión activa.
 * Úsalo para cualquier llamada a un endpoint protegido del backend.
 */
export async function fetchAuth(endpoint: string, options: RequestInit = {}, timeoutMs?: number) {
  const token = getToken();
  return vigilandoSesion(
    fetchApi(
      endpoint,
      {
        ...options,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...options.headers,
        },
      },
      timeoutMs,
    ),
  );
}

/**
 * Wrapper de fetchApiUpload que adjunta el Bearer token, para subir
 * archivos (multipart/form-data) a endpoints protegidos.
 */
export async function fetchAuthUpload(endpoint: string, formData: FormData, timeoutMs?: number) {
  const token = getToken();
  return vigilandoSesion(
    fetchApiUpload(
      endpoint,
      formData,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
      timeoutMs,
    ),
  );
}

/**
 * Wrapper de fetchApiBlob que adjunta el Bearer token, para descargar
 * archivos binarios (PDF/imágenes) de endpoints protegidos.
 */
export async function fetchAuthBlob(endpoint: string, timeoutMs?: number): Promise<Blob> {
  const token = getToken();
  return vigilandoSesion(
    fetchApiBlob(
      endpoint,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
      timeoutMs,
    ),
  );
}

export function hasPermission(user: SessionUser | null, permiso: string): boolean {
  if (!user || !user.activo) return false;
  return user.isSuperadmin || user.permisos.includes(permiso);
}

export function canAccessAdmin(user: SessionUser | null): boolean {
  if (!user || !user.activo) return false;
  return (
    user.isSuperadmin ||
    hasPermission(user, "configuracion.ver") ||
    hasPermission(user, "usuarios.ver")
  );
}
