import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

const db = vi.hoisted(() => {
  const tx = {
    despachoLinea: { count: vi.fn() },
    despachoNovedad: { count: vi.fn() },
    despacho: { deleteMany: vi.fn() },
    auditoria: { create: vi.fn() },
  };
  return { tx, transaction: vi.fn(), findUnique: vi.fn(), permisos: [] as string[] };
});

vi.mock("../../config/prisma", () => ({ prisma: { $transaction: db.transaction } }));
vi.mock("../../middleware/auth.middleware", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../middleware/auth.middleware")>();
  return {
    ...original,
    authenticateJWT: (req: express.Request & { user?: unknown }, _r: unknown, next: () => void) => {
      req.user = {
        id: "u1",
        nombre: "Ana",
        tenantId: "t1",
        isSuperadmin: false,
        permisos: db.permisos,
      };
      next();
    },
  };
});
vi.mock("../../middleware/tenant-prisma.middleware", () => ({
  attachTenantPrisma: (req: { tenantPrisma?: unknown }, _r: unknown, next: () => void) => {
    req.tenantPrisma = { despacho: { findUnique: db.findUnique } };
    next();
  },
}));

import despachosRoutes from "./despachos.routes";

const app = express();
app.use(express.json());
app.use("/api/despachos", despachosRoutes);

const ID = "11111111-1111-4111-8111-111111111111";
const despacho = {
  id: ID,
  estado: "RECIBIDO",
  origenTipo: "FACTURA",
  siesaDocRowId: 5,
  siesaDocReferencia: "FV-5",
  clienteNombre: "Cliente",
  pedidoComercialId: null,
  valorPedido: 10,
};
const eliminar = (body: object = { motivo: "Creado por error" }) =>
  request(app).delete(`/api/despachos/${ID}`).send(body);

beforeEach(() => {
  vi.clearAllMocks();
  db.permisos = ["despachos.ver", "despachos.gestionar"];
  db.findUnique.mockResolvedValue(despacho);
  db.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db.tx));
  db.tx.despachoLinea.count.mockResolvedValue(3);
  db.tx.despachoNovedad.count.mockResolvedValue(1);
  db.tx.despacho.deleteMany.mockResolvedValue({ count: 1 });
});

describe("DELETE /despachos/:id", () => {
  it("borra acotado al tenant y deja DESPACHO_ELIMINADO con motivo y resumen", async () => {
    const res = await eliminar();
    expect(res.status).toBe(200);
    expect(db.tx.despacho.deleteMany).toHaveBeenCalledWith({ where: { id: ID, tenantId: "t1" } });
    const evento = db.tx.auditoria.create.mock.calls[0][0].data;
    expect(evento).toMatchObject({
      tenantId: "t1",
      accion: "DESPACHO_ELIMINADO",
      detalle: "Creado por error",
      entidadTipo: "Despacho",
      entidadId: ID,
    });
    expect(JSON.parse(evento.datosAnteriores)).toMatchObject({
      siesaDocReferencia: "FV-5",
      lineas: 3,
      novedades: 1,
    });
  });

  it("sin motivo -> 400 y no borra; despacho ajeno/inexistente -> 404; sin permiso -> 403", async () => {
    expect((await eliminar({})).status).toBe(400);
    expect((await eliminar({ motivo: " " })).status).toBe(400);
    expect(db.tx.despacho.deleteMany).not.toHaveBeenCalled();

    db.findUnique.mockResolvedValue(null);
    expect((await eliminar()).status).toBe(404);

    db.findUnique.mockResolvedValue(despacho);
    db.permisos = ["despachos.ver"];
    expect((await eliminar()).status).toBe(403);
  });

  it("si otra petición lo borró antes (0 filas) -> 404 sin auditoría duplicada", async () => {
    db.tx.despacho.deleteMany.mockResolvedValue({ count: 0 });
    expect((await eliminar()).status).toBe(404);
    expect(db.tx.auditoria.create).not.toHaveBeenCalled();
  });
});
