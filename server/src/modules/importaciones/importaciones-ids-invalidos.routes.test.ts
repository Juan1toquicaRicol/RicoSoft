import { describe, it, expect, vi } from "vitest";
import express from "express";
import request from "supertest";

vi.mock("../../config/prisma", () => ({ prisma: {} }));
vi.mock("../../middleware/auth.middleware", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../middleware/auth.middleware")>();
  return {
    ...original,
    authenticateJWT: (
      req: express.Request & { user?: unknown },
      _res: express.Response,
      next: express.NextFunction,
    ) => {
      req.user = { id: "u1", tenantId: "t1", isSuperadmin: true, activo: true, permisos: [] };
      next();
    },
  };
});
vi.mock("../../middleware/tenant-prisma.middleware", () => ({
  attachTenantPrisma: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import importacionesRoutes from "./importaciones.routes";
import bandejaRoutes from "./importaciones-bandeja.routes";

const app = express();
app.use(express.json());
app.use("/api/importaciones", importacionesRoutes);
app.use("/api/importaciones/bandeja", bandejaRoutes);

describe("importaciones: ids de ruta que no son GUID", () => {
  it.each([
    ["get", "/api/importaciones/abc"],
    ["patch", "/api/importaciones/lotes/abc/estado"],
    ["post", "/api/importaciones/abc/lotes"],
    ["delete", "/api/importaciones/lotes/11111111-1111-4111-8111-111111111111/documentos/x"],
    ["post", "/api/importaciones/bandeja/correos/abc/excepciones/x/resolver"],
  ] as const)("%s %s -> 400 en vez de 500/colgada", async (metodo, ruta) => {
    const res = await request(app)[metodo](ruta).send({}).timeout(2000);
    expect(res.status).toBe(400);
  });
});
