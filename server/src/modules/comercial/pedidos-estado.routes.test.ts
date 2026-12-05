import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Cambio de estado de un pedido (anular/confirmar) y regla "un pedido ANULADO no
 * genera proforma". Router REAL con permisos reales; se sustituyen autenticación
 * y base de datos.
 */
const db = vi.hoisted(() => ({
  pedidoComercial: { findFirst: vi.fn(), updateMany: vi.fn() },
  auditoria: { create: vi.fn() },
  transaction: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({ prisma: { ...db, $transaction: db.transaction } }));
vi.mock("../../lib/siesa-tenant", () => ({ resolverCiaSiesa: vi.fn().mockResolvedValue(7) }));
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

import comercialRoutes from "./comercial.routes";

const app = express();
app.use(express.json());
app.use("/api/comercial", comercialRoutes);

const ID = "11111111-1111-4111-8111-111111111111";
const usuario = (permisos: string[]) =>
  JSON.stringify({ id: "u1", nombre: "Ana", tenantId: "tenant-A", isSuperadmin: false, permisos });
const GESTION = ["pedidos_comerciales.ver", "pedidos_comerciales.gestionar"];
const AMBOS = ["proformas.ver", "proformas.gestionar", ...GESTION];

beforeEach(() => {
  vi.clearAllMocks();
  db.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
    fn({ pedidoComercial: db.pedidoComercial, auditoria: db.auditoria }),
  );
  db.auditoria.create.mockResolvedValue({});
});

describe("POST /comercial/pedidos/:id/anular", () => {
  it("anula con transición condicional por estado + auditoría en la misma transacción", async () => {
    db.pedidoComercial.findFirst.mockResolvedValue({
      id: ID,
      tenantId: "tenant-A",
      estado: "CONFIRMADO",
    });
    db.pedidoComercial.updateMany.mockResolvedValue({ count: 1 });

    const res = await request(app)
      .post(`/api/comercial/pedidos/${ID}/anular`)
      .set("x-test-user", usuario(GESTION));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: ID, estado: "ANULADO" });
    expect(db.pedidoComercial.updateMany).toHaveBeenCalledWith({
      where: { id: ID, tenantId: "tenant-A", estado: "CONFIRMADO" },
      data: { estado: "ANULADO" },
    });
    expect(db.auditoria.create).toHaveBeenCalledTimes(1);
  });

  it("si otro usuario cambió el estado entre la lectura y la escritura -> 409 y sin auditoría", async () => {
    db.pedidoComercial.findFirst.mockResolvedValue({
      id: ID,
      tenantId: "tenant-A",
      estado: "CONFIRMADO",
    });
    db.pedidoComercial.updateMany.mockResolvedValue({ count: 0 });

    const res = await request(app)
      .post(`/api/comercial/pedidos/${ID}/anular`)
      .set("x-test-user", usuario(GESTION));

    expect(res.status).toBe(409);
    expect(db.auditoria.create).not.toHaveBeenCalled();
  });

  it("un pedido ya ANULADO no admite otra transición -> 400", async () => {
    db.pedidoComercial.findFirst.mockResolvedValue({
      id: ID,
      tenantId: "tenant-A",
      estado: "ANULADO",
    });
    const res = await request(app)
      .post(`/api/comercial/pedidos/${ID}/anular`)
      .set("x-test-user", usuario(GESTION));
    expect(res.status).toBe(400);
    expect(db.pedidoComercial.updateMany).not.toHaveBeenCalled();
  });

  it("pedido de otro tenant -> 404 (la búsqueda va acotada por tenantId)", async () => {
    db.pedidoComercial.findFirst.mockResolvedValue(null);
    const res = await request(app)
      .post(`/api/comercial/pedidos/${ID}/anular`)
      .set("x-test-user", usuario(GESTION));
    expect(res.status).toBe(404);
    expect(db.pedidoComercial.findFirst).toHaveBeenCalledWith({
      where: { id: ID, tenantId: "tenant-A" },
    });
  });
});

describe("POST /comercial/pedidos/:id/proforma con pedido ANULADO", () => {
  it("un pedido ANULADO no genera proforma -> 409", async () => {
    db.pedidoComercial.findFirst.mockResolvedValue({
      id: ID,
      tenantId: "tenant-A",
      estado: "ANULADO",
      proformaId: null,
      items: [],
    });
    const res = await request(app)
      .post(`/api/comercial/pedidos/${ID}/proforma`)
      .set("x-test-user", usuario(AMBOS));
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/anulado/i);
  });
});
