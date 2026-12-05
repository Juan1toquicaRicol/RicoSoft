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
      req.user = {
        id: "u1",
        nombre: "Ana",
        tenantId: "t1",
        isSuperadmin: false,
        permisos: ["despachos.ver", "despachos.gestionar"],
      };
      next();
    },
  };
});
vi.mock("../../middleware/tenant-prisma.middleware", () => ({
  attachTenantPrisma: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import despachosRoutes from "./despachos.routes";

const app = express();
app.use(express.json());
app.use("/api/despachos", despachosRoutes);

describe("despachos: ids no GUID", () => {
  it.each([
    ["get", "/api/despachos/abc"],
    ["patch", "/api/despachos/abc/estado"],
    ["patch", "/api/despachos/11111111-1111-4111-8111-111111111111/lineas/no-guid"],
    ["patch", "/api/despachos/11111111-1111-4111-8111-111111111111/novedades/x/resolver"],
  ] as const)("%s %s -> 400 en vez de un 500/petición colgada", async (metodo, ruta) => {
    const res = await request(app)[metodo](ruta).send({}).timeout(2000);
    expect(res.status).toBe(400);
  });
});
