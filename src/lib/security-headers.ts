/**
 * Cabeceras de seguridad de las respuestas del servidor web del frontend (SSR). Lógica pura:
 * `src/server.ts` la aplica a cada respuesta.
 *
 * La CSP permite 'unsafe-inline' en scripts porque TanStack Start inyecta el script de
 * hidratación en línea (sin nonce); el valor de la CSP aquí es sobre todo bloquear marcos
 * externos (frame-ancestors), plugins (object-src), <base> y formularios hacia otros orígenes,
 * y limitar a dónde se puede conectar la app (connect-src).
 */

export type OpcionesCabecerasSeguridad = {
  /** URL del backend (VITE_API_URL). Si falta, el cliente usa `http(s)://<host>:4000`. */
  apiUrl?: string;
  /** true si la petición original llegó por HTTPS (directa o tras un proxy). */
  esHttps: boolean;
};

/** Origen (esquema + host + puerto) de una URL, o null si no es una URL absoluta válida. */
export function origenDe(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export function construirCsp(hostPeticion: string, apiUrl: string | undefined): string {
  const origenApi = origenDe(apiUrl);
  // Sin VITE_API_URL, api.ts usa http://<host>:4000 (se admite también https en ese puerto).
  const connect = origenApi
    ? ["'self'", origenApi]
    : ["'self'", `http://${hostPeticion}:4000`, `https://${hostPeticion}:4000`];
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    `connect-src ${connect.join(" ")}`,
    "frame-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function cabecerasDeSeguridad(
  hostPeticion: string,
  { apiUrl, esHttps }: OpcionesCabecerasSeguridad,
): Record<string, string> {
  const cabeceras: Record<string, string> = {
    "Content-Security-Policy": construirCsp(hostPeticion, apiUrl),
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  };
  // HSTS solo sobre HTTPS: sobre HTTP el navegador lo ignora y en LAN sin certificado confundiría.
  if (esHttps) cabeceras["Strict-Transport-Security"] = "max-age=15552000";
  return cabeceras;
}

/** Aplica las cabeceras a una respuesta sin pisar las que el handler ya haya fijado. */
export function conCabecerasDeSeguridad(
  response: Response,
  hostPeticion: string,
  opciones: OpcionesCabecerasSeguridad,
): Response {
  const cabeceras = new Headers(response.headers);
  for (const [nombre, valor] of Object.entries(cabecerasDeSeguridad(hostPeticion, opciones))) {
    if (!cabeceras.has(nombre)) cabeceras.set(nombre, valor);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: cabeceras,
  });
}

/** Petición HTTP que debe redirigirse a HTTPS (solo si FORCE_HTTPS está activo). */
export function urlHttpsSiAplica(request: Request, forzarHttps: boolean): string | null {
  if (!forzarHttps) return null;
  const url = new URL(request.url);
  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ??
    url.protocol.replace(":", "");
  if (proto === "https") return null;
  url.protocol = "https:";
  return url.toString();
}

export function peticionEsHttps(request: Request): boolean {
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  return (proto ?? new URL(request.url).protocol.replace(":", "")) === "https";
}
