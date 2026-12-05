import { describe, it, expect, vi } from "vitest";
import request from "supertest";
import type { Express } from "express";

/**
 * COBERTURA RBAC DE RUTAS (dinámica).
 *
 * Monta la app REAL (createApp), autentica a un usuario ACTIVO, no superadmin y
 * SIN NINGÚN permiso, y llama a cada ruta registrada. Una función de negocio
 * con su permiso debe responder 403 a ese usuario; si responde otra cosa, la
 * ruta no está protegida por un permiso del catálogo.
 *
 * Las únicas excepciones son las rutas de EXCEPCIONES_RBAC (autenticación,
 * autoservicio de la propia cuenta, lecturas de contexto propias de la sesión,
 * y autorizaciones que el controlador resuelve por estado/dueño de fila), cada
 * una con su razón. Agregar una ruta nueva sin permiso hace fallar este test.
 *
 * La base de datos y el resto de efectos están bloqueados: ninguna llamada
 * puede leer ni escribir datos reales.
 */

vi.mock("../config/prisma", () => {
  const bloqueado = () => Promise.reject(new Error("DB bloqueada en el test de cobertura RBAC"));
  const modelo = new Proxy({}, { get: () => bloqueado });
  const prisma = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === "then") return undefined;
        if (typeof prop === "string" && prop.startsWith("$")) return bloqueado;
        return modelo;
      },
    },
  );
  return { prisma };
});
vi.mock("../middleware/auth.middleware", async (importOriginal) => {
  const original = await importOriginal<typeof import("../middleware/auth.middleware")>();
  return {
    ...original,
    authenticateJWT: (
      req: import("express").Request & { user?: unknown },
      _res: import("express").Response,
      next: import("express").NextFunction,
    ) => {
      req.user = {
        id: "00000000-0000-4000-8000-000000000001",
        nombre: "Usuario sin permisos",
        email: "sin-permisos@test.local",
        tenantId: "00000000-0000-4000-8000-0000000000aa",
        isSuperadmin: false,
        activo: true,
        permisos: [],
      };
      next();
    },
  };
});
vi.mock("../middleware/tenant-prisma.middleware", () => ({
  attachTenantPrisma: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import { createApp } from "../app";
import { EXCEPCIONES_RBAC } from "./rbac-excepciones";

interface RutaRegistrada {
  metodo: string;
  ruta: string;
}

const UUID = "11111111-1111-4111-8111-111111111111";

function prefijoDeLayer(layer: { regexp?: RegExp }): string {
  const fuente = layer.regexp?.source ?? "";
  return fuente
    .replace("^", "")
    .replace("\\/?(?=\\/|$)", "")
    .replace(/\\\//g, "/")
    .replace(/\(\?:\(\[\^\\\/\]\+\?\)\)/g, ":param");
}

function recolectarRutas(app: Express): RutaRegistrada[] {
  const rutas: RutaRegistrada[] = [];
  type Capa = {
    route?: { path: string; methods: Record<string, boolean> };
    handle?: { stack?: Capa[] };
    regexp?: RegExp;
  };
  const recorrer = (stack: Capa[], prefijo: string) => {
    for (const capa of stack) {
      if (capa.route) {
        for (const metodo of Object.keys(capa.route.methods)) {
          rutas.push({ metodo: metodo.toUpperCase(), ruta: prefijo + capa.route.path });
        }
      } else if (capa.handle?.stack) {
        recorrer(capa.handle.stack, prefijo + prefijoDeLayer(capa));
      }
    }
  };
  const raiz = (app as unknown as { _router: { stack: Capa[] } })._router.stack;
  recorrer(raiz, "");
  return rutas.filter((r) => r.ruta.startsWith("/api/"));
}

function concretar(ruta: string): string {
  return ruta.replace(/:[A-Za-z0-9_]+(\([^)]*\))?\??/g, UUID);
}

async function llamar(app: Express, metodo: string, ruta: string): Promise<number> {
  const url = concretar(ruta);
  const agente = request(app) as unknown as Record<string, (u: string) => request.Test>;
  const fn = agente[metodo.toLowerCase()];
  if (!fn) return -1;
  try {
    const res = await fn(url).send({}).timeout({ response: 1500, deadline: 2500 });
    return res.status;
  } catch {
    return 0; // sin respuesta: el handler corrió y no contestó (no hubo 403)
  }
}

describe("cobertura RBAC: todas las rutas exigen un permiso del catálogo", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const app = createApp();
  const rutas = recolectarRutas(app);

  it("encuentra las rutas de la app", () => {
    expect(rutas.length).toBeGreaterThan(300);
  });

  it("no quedan excepciones obsoletas: cada una coincide con una ruta real", () => {
    const obsoletas = EXCEPCIONES_RBAC.filter(
      (e) => !rutas.some((r) => e.coincide(r.metodo, r.ruta)),
    ).map((e) => e.prefijo);
    expect(obsoletas).toEqual([]);
  });

  it("un usuario autenticado SIN permisos recibe 403 en toda ruta no exceptuada", async () => {
    const sinGuardia: string[] = [];
    for (const { metodo, ruta } of rutas) {
      const clave = `${metodo} ${ruta}`;
      if (EXCEPCIONES_RBAC.some((e) => e.coincide(metodo, ruta))) continue;
      const estado = await llamar(app, metodo, ruta);
      if (estado !== 403) sinGuardia.push(`${clave} -> ${estado}`);
    }
    if (sinGuardia.length > 0) console.log("SIN GUARDIA:\n" + sinGuardia.join("\n"));
    expect(sinGuardia).toEqual([]);
  }, 240_000);
});
