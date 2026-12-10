import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * RBAC y tenant de POST /importaciones/:id/documentos-correo/:docId/confirmar-soporte con el
 * router REAL: archivar exige importaciones.gestionar_transito y la orden debe ser del tenant.
 */
const m = vi.hoisted(() => ({
  permisos: [] as string[],
  isSuperadmin: false,
  orden: vi.fn(),
  confirmar: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
  prisma: { ordenCompraIntl: { findFirst: m.orden } },
}));
vi.mock("../../lib/tenant-prisma", () => ({ getTenantPrisma: vi.fn(() => ({})) }));
vi.mock("../../lib/motor-destinatarios", () => ({ resolverDestinatarios: vi.fn(async () => []) }));
vi.mock("../../lib/notificaciones", () => ({ crearNotificacion: vi.fn() }));
vi.mock("../../lib/inbox", () => ({ crearItemDeTrabajo: vi.fn() }));
vi.mock("../../integrations/trm/trm.service", () => ({ obtenerTrmOficial: vi.fn() }));
vi.mock("../integraciones-siesa/siesa-inventario.service", () => ({ buscarItemsSiesa: vi.fn() }));
vi.mock("../catalogos/catalogos.controller", () => ({
  obtenerClavesActivasCatalogo: vi.fn(async () => new Set<string>()),
}));
vi.mock("./importaciones-soporte-ia", () => ({ confirmarSoporteIa: m.confirmar }));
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
const URL = `/api/importaciones/${ORDEN}/documentos-correo/${DOC}/confirmar-soporte`;

beforeEach(() => {
  m.permisos = [...permisosRequeridos(PERMISOS_SISTEMA.IMPORTACIONES_GESTIONAR_TRANSITO)];
  m.orden.mockReset().mockResolvedValue({ id: ORDEN, estado: "Confirmada" });
  m.confirmar.mockReset().mockResolvedValue({ estado: "archivado" });
});

describe("POST /documentos-correo/:docId/confirmar-soporte", () => {
  it("solo con importaciones.ver → 403 y no archiva", async () => {
    m.permisos = [...permisosRequeridos(PERMISOS_SISTEMA.IMPORTACIONES_VER)];
    expect((await request(app).post(URL)).status).toBe(403);
    expect(m.confirmar).not.toHaveBeenCalled();
  });
  it("con permiso → 200, usando tenant y usuario de la sesión", async () => {
    expect((await request(app).post(URL).send({ tenantId: "ten-B" })).status).toBe(200);
    expect(m.orden.mock.calls[0][0].where).toMatchObject({ id: ORDEN, tenantId: "ten-A" });
    expect(m.confirmar).toHaveBeenCalledWith("ten-A", ORDEN, DOC, {
      id: "u1",
      nombre: "Usuario A",
    });
  });
  it("orden de otro tenant → 404; anulada → 409", async () => {
    m.orden.mockResolvedValueOnce(null);
    expect((await request(app).post(URL)).status).toBe(404);
    m.orden.mockResolvedValueOnce({ id: ORDEN, estado: "Anulada" });
    expect((await request(app).post(URL)).status).toBe(409);
    expect(m.confirmar).not.toHaveBeenCalled();
  });
  it("si no se puede confirmar → 409 con el motivo", async () => {
    m.confirmar.mockResolvedValue({ estado: "no_confirmable", motivo: "Ya está archivado." });
    const r = await request(app).post(URL);
    expect(r.status).toBe(409);
    expect(r.body.message).toBe("Ya está archivado.");
  });
});
