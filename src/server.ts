import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { conCabecerasDeSeguridad, peticionEsHttps, urlHttpsSiAplica } from "./lib/security-headers";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

// FORCE_HTTPS=true redirige HTTP -> HTTPS (opt-in: en una LAN sin certificado rompería el acceso).
const FORCE_HTTPS = typeof process !== "undefined" && process.env?.FORCE_HTTPS === "true";
const API_URL_ENV = typeof process !== "undefined" ? process.env?.VITE_API_URL : undefined;

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const redireccion = urlHttpsSiAplica(request, FORCE_HTTPS);
    if (redireccion) return Response.redirect(redireccion, 308);

    const host = new URL(request.url).hostname;
    const opciones = {
      apiUrl: (import.meta.env.VITE_API_URL as string | undefined) || API_URL_ENV,
      esHttps: peticionEsHttps(request),
    };
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return conCabecerasDeSeguridad(
        await normalizeCatastrophicSsrResponse(response),
        host,
        opciones,
      );
    } catch (error) {
      console.error(error);
      return conCabecerasDeSeguridad(
        new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
        host,
        opciones,
      );
    }
  },
};
