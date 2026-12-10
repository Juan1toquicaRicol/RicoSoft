import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * RBAC de GET /importaciones/:id/documentos-correo/:docId/correo con el router REAL: ver el correo
 * completo exige importaciones.ver Y importaciones.correos_ver. Sin BD ni Gmail.
 */
const m = vi.hoisted(() => ({
  permisos: [] as string[],
  isSuperadmin: false,
  obtener: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({ prisma: {} }));
vi.mock("../../lib/tenant-prisma", () => ({ getTenantPrisma: vi.fn(() => ({})) }));
vi.mock("../../lib/motor-destinatarios", () => ({ resolverDestinatarios: vi.fn(async () => []) }));
vi.mock("../../lib/notificaciones", () => ({ crearNotificacion: vi.fn() }));
vi.mock("../../lib/inbox", () => ({ crearItemDeTrabajo: vi.fn() }));
vi.mock("../../integrations/trm/trm.service", () => ({ obtenerTrmOficial: vi.fn() }));
vi.mock("../integraciones-siesa/siesa-inventario.service", () => ({ buscarItemsSiesa: vi.fn() }));
vi.mock("../catalogos/catalogos.controller", () => ({
  obtenerClavesActivasCatalogo: vi.fn(async () => new Set<string>()),
}));
vi.mock("./importaciones-correo-completo", () => ({ obtenerCorreoDeDocumento: m.obtener }));
vi.mock("../../middleware/auth.middleware", async () => {
  const real = await vi.importActual<typeof import("../../middleware/auth.middleware")>(
    "../../middleware/auth.middleware",
  );
  return {
    ...real,
    authenticateJWT: (req: { user?: unknown }, _res: unknown, next: () => void) => {
      req.user = {
        id: "u1",
        tenantId: "ten-A",
        nombre: "Usuario A",
        isSuperadmin: m.isSuperadmin,
        permisos: m.permisos,
      };
      next();
    },
  };
});

const { default: router } = await import("./importaciones.routes");
const { permisosRequeridos } = await import("../../lib/catalogo-permisos");
const { PERMISOS_SISTEMA } = await import("../../lib/permissions");

const app = express();
app.use(express.json());
app.use("/api/importaciones", router);

const ORDEN = "11111111-1111-4111-8111-111111111111";
const DOC = "22222222-2222-4222-8222-222222222222";
const URL = `/api/importaciones/${ORDEN}/documentos-correo/${DOC}/correo`;
const VER = permisosRequeridos(PERMISOS_SISTEMA.IMPORTACIONES_VER);
const CORREOS = permisosRequeridos(PERMISOS_SISTEMA.IMPORTACIONES_CORREOS_VER);

beforeEach(() => {
  m.permisos = [];
  m.isSuperadmin = false;
  m.obtener.mockReset();
  m.obtener.mockResolvedValue({
    estado: "ok",
    correo: {
      asunto: "A",
      de: "b@c.d",
      para: [],
      fecha: "2026-12-09T00:00:00.000Z",
      texto: "t",
      truncado: false,
      adjuntos: [],
    },
  });
});

describe("GET /documentos-correo/:docId/correo — permisos", () => {
  it("sin permisos → 403 y no consulta nada", async () => {
    expect((await request(app).get(URL)).status).toBe(403);
    expect(m.obtener).not.toHaveBeenCalled();
  });
  it("solo importaciones.ver (sin correos_ver) → 403", async () => {
    m.permisos = [...VER];
    expect((await request(app).get(URL)).status).toBe(403);
    expect(m.obtener).not.toHaveBeenCalled();
  });
  it("solo importaciones.correos_ver (sin ver) → 403", async () => {
    m.permisos = [...CORREOS].filter((p) => p !== PERMISOS_SISTEMA.IMPORTACIONES_VER);
    expect((await request(app).get(URL)).status).toBe(403);
  });
  it("con ambos → 200, tenant de la sesión y sin caché", async () => {
    m.permisos = [...VER, ...CORREOS];
    const r = await request(app).get(URL);
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(m.obtener).toHaveBeenCalledWith("ten-A", ORDEN, DOC, { usuarioId: "u1" });
  });
  it.each([
    ["documento_no_encontrado", 404],
    ["sin_correo_origen", 404],
    ["no_disponible", 404],
    ["buzon_no_aprobado", 409],
    ["error_proveedor", 502],
  ])("estado %s → HTTP %i", async (estado, status) => {
    m.permisos = [...VER, ...CORREOS];
    m.obtener.mockResolvedValue({ estado });
    expect((await request(app).get(URL)).status).toBe(status);
  });
});
