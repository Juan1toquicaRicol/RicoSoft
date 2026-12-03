import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * RBAC y cableado de POST /comercial/pedidos/siesa/sincronizar: router REAL de
 * comercial con requirePermission REAL; se sustituyen solo la autenticación JWT,
 * tenantPrisma y el servicio de ingesta.
 */
const servicio = vi.hoisted(() => ({ sincronizar: vi.fn() }));

vi.mock("../../middleware/auth.middleware", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../middleware/auth.middleware")>();
  return {
    ...original,
    authenticateJWT: (
      req: express.Request & { user?: unknown },
      res: express.Response,
      next: express.NextFunction,
    ) => {
      const cabecera = req.header("x-test-user");
      if (!cabecera) return res.status(401).json({ message: "No autenticado." });
      req.user = JSON.parse(cabecera);
      return next();
    },
  };
});
vi.mock("../../middleware/tenant-prisma.middleware", () => ({
  attachTenantPrisma: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("./pedidos-siesa.service", async (importOriginal) => {
  const original = await importOriginal<typeof import("./pedidos-siesa.service")>();
  return { ...original, sincronizarPedidosSiesa: servicio.sincronizar };
});

import comercialRoutes from "./comercial.routes";
import { SiesaCiaNoConfiguradaError } from "./cotizaciones-siesa.service";

const app = express();
app.use(express.json());
app.use("/api/comercial", comercialRoutes);
app.use(
  (_err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(502).json({ message: "No fue posible conectar con Siesa en este momento." });
  },
);

const usuario = (permisos: string[], isSuperadmin = false) =>
  JSON.stringify({ id: "u1", nombre: "Ana", tenantId: "tenant-A", isSuperadmin, permisos });
const RUTA = "/api/comercial/pedidos/siesa/sincronizar";

describe("POST /comercial/pedidos/siesa/sincronizar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    servicio.sincronizar.mockResolvedValue({ modo: "SIMULACION", total: 0, nuevos: 0 });
  });

  it("sin sesión -> 401", async () => {
    expect((await request(app).post(RUTA).send({})).status).toBe(401);
    expect(servicio.sincronizar).not.toHaveBeenCalled();
  });

  it("solo pedidos_comerciales.ver (sin gestionar) -> 403 y el servicio NO se ejecuta", async () => {
    const res = await request(app)
      .post(RUTA)
      .set("x-test-user", usuario(["pedidos_comerciales.ver"]))
      .send({});
    expect(res.status).toBe(403);
    expect(servicio.sincronizar).not.toHaveBeenCalled();
  });

  it("pedidos_comerciales.gestionar -> 200", async () => {
    const res = await request(app)
      .post(RUTA)
      .set("x-test-user", usuario(["pedidos_comerciales.ver", "pedidos_comerciales.gestionar"]))
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.modo).toBe("SIMULACION");
  });

  it("el tenant y el actor salen de la sesión; ciaId/tenantId del body se IGNORAN", async () => {
    await request(app)
      .post(RUTA)
      .set("x-test-user", usuario(["pedidos_comerciales.ver", "pedidos_comerciales.gestionar"]))
      .send({ ciaId: 999, tenantId: "tenant-B", limite: 20, desde: "2026-11-01", guardar: true });

    expect(servicio.sincronizar).toHaveBeenCalledTimes(1);
    const [tenantId, opciones, actor] = servicio.sincronizar.mock.calls[0];
    expect(tenantId).toBe("tenant-A");
    expect(opciones).toEqual({ limite: 20, desde: new Date("2026-11-01"), guardar: true });
    expect(actor).toEqual({ id: "u1", nombre: "Ana" });
    expect(opciones).not.toHaveProperty("ciaId");
    expect(opciones).not.toHaveProperty("tenantId");
  });

  it("por defecto solo simula (guardar=false)", async () => {
    await request(app)
      .post(RUTA)
      .set("x-test-user", usuario(["pedidos_comerciales.ver", "pedidos_comerciales.gestionar"]))
      .send({});
    expect(servicio.sincronizar.mock.calls[0][1].guardar).toBe(false);
  });

  it("tenant sin siesaCiaId -> 400", async () => {
    servicio.sincronizar.mockRejectedValue(new SiesaCiaNoConfiguradaError());
    const res = await request(app)
      .post(RUTA)
      .set("x-test-user", usuario(["pedidos_comerciales.ver", "pedidos_comerciales.gestionar"]))
      .send({});
    expect(res.status).toBe(400);
  });

  it("un fallo de Siesa llega al manejador global (502)", async () => {
    servicio.sincronizar.mockRejectedValue(new Error("Siesa caído"));
    const res = await request(app)
      .post(RUTA)
      .set("x-test-user", usuario(["pedidos_comerciales.ver", "pedidos_comerciales.gestionar"]))
      .send({});
    expect(res.status).toBe(502);
  });
});
