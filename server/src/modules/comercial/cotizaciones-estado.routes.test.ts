import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/** Cambio de estado de cotizaciones: transición condicional + auditoría atómica. */
const db = vi.hoisted(() => ({
  cotizacion: { findFirst: vi.fn(), updateMany: vi.fn() },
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
const GESTION = ["cotizaciones.ver", "cotizaciones.gestionar"];

beforeEach(() => {
  vi.clearAllMocks();
  db.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
    fn({ cotizacion: db.cotizacion, auditoria: db.auditoria }),
  );
  db.auditoria.create.mockResolvedValue({});
  db.cotizacion.findFirst.mockResolvedValue({
    id: ID,
    tenantId: "tenant-A",
    numero: 12,
    estado: "BORRADOR",
  });
});

describe("POST /comercial/cotizaciones/:id/enviar", () => {
  it("envía con transición condicional por estado + auditoría en la misma transacción", async () => {
    db.cotizacion.updateMany.mockResolvedValue({ count: 1 });
    const res = await request(app)
      .post(`/api/comercial/cotizaciones/${ID}/enviar`)
      .set("x-test-user", usuario(GESTION));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: ID, estado: "ENVIADA" });
    expect(db.cotizacion.updateMany).toHaveBeenCalledWith({
      where: { id: ID, tenantId: "tenant-A", estado: "BORRADOR" },
      data: { estado: "ENVIADA" },
    });
    expect(db.auditoria.create).toHaveBeenCalledTimes(1);
  });

  it("estado cambiado por otro proceso (count 0) -> 409 y sin auditoría", async () => {
    db.cotizacion.updateMany.mockResolvedValue({ count: 0 });
    const res = await request(app)
      .post(`/api/comercial/cotizaciones/${ID}/enviar`)
      .set("x-test-user", usuario(GESTION));
    expect(res.status).toBe(409);
    expect(db.auditoria.create).not.toHaveBeenCalled();
  });

  it("sin cotizaciones.gestionar -> 403", async () => {
    const res = await request(app)
      .post(`/api/comercial/cotizaciones/${ID}/enviar`)
      .set("x-test-user", usuario(["cotizaciones.ver"]));
    expect(res.status).toBe(403);
  });
});
