import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

const db = vi.hoisted(() => {
  const tx = {
    despacho: { create: vi.fn() },
    auditoria: { create: vi.fn() },
  };
  return {
    tx,
    pedido: { findFirst: vi.fn() },
    transaction: vi.fn(),
    despachoExistente: vi.fn(),
    remision: vi.fn(),
  };
});

vi.mock("../../config/prisma", () => ({
  prisma: { pedidoComercial: db.pedido, $transaction: db.transaction },
}));
vi.mock("../../lib/siesa-tenant", () => ({ resolverCiaSiesa: vi.fn(async () => 1) }));
vi.mock("./despachos-origen.service", () => ({
  leerRemisionDePdv: db.remision,
  resolverPedidoDeFactura: vi.fn(),
}));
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
        permisos: ["despachos.ver", "despachos.gestionar"],
      };
      next();
    },
  };
});
vi.mock("../../middleware/tenant-prisma.middleware", () => ({
  attachTenantPrisma: (req: { tenantPrisma?: unknown }, _r: unknown, next: () => void) => {
    req.tenantPrisma = { despacho: { findFirst: db.despachoExistente } };
    next();
  },
}));

import despachosRoutes from "./despachos.routes";

const app = express();
app.use(express.json());
app.use("/api/despachos", despachosRoutes);

const PEDIDO_ID = "11111111-1111-4111-8111-111111111111";
const pedido = {
  id: PEDIDO_ID,
  numero: 5,
  estado: "CONFIRMADO",
  erpRowId: 900,
  clienteNombre: "Cliente SA",
  clienteNit: "123",
  items: [
    { cantidad: 10, precioUnitario: 100, descuentoPct: 10 },
    { cantidad: 1, precioUnitario: 50, descuentoPct: 0 },
  ],
};
const remision = {
  remisionRowId: 77,
  numero: "REM-77",
  anulada: false,
  lineas: [{ itemRowId: 3, referencia: "R", descripcion: "D", cantidad: 4 }],
};
const enviar = (body: object = { pedidoId: PEDIDO_ID, remisionRowId: 77 }) =>
  request(app).post("/api/despachos/desde-remision").send(body);

beforeEach(() => {
  vi.clearAllMocks();
  db.pedido.findFirst.mockResolvedValue(pedido);
  db.remision.mockResolvedValue(remision);
  db.despachoExistente.mockResolvedValue(null);
  db.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db.tx));
  db.tx.despacho.create.mockResolvedValue({ id: "d1" });
});

describe("POST /despachos/desde-remision", () => {
  it("crea el despacho con cliente/valor del pedido y líneas de la remisión (snapshot)", async () => {
    const res = await enviar();
    expect(res.status).toBe(201);
    const data = db.tx.despacho.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      tenantId: "t1",
      origenTipo: "REMISION",
      estado: "DESPACHADO",
      pedidoComercialId: PEDIDO_ID,
      siesaDocRowId: 77,
      siesaDocReferencia: "REM-77",
      clienteNombre: "Cliente SA",
      valorPedido: 950, // 10*100*0.9 + 50
    });
    expect(data.lineas.create).toEqual([
      {
        itemRowId: 3,
        descripcion: "D",
        referencia: "R",
        cantidadSolicitada: 4,
        cantidadPreparada: 4,
        cantidadDespachada: 4,
      },
    ]);
    expect(data.fechaDespacho).toBeInstanceOf(Date);
    expect(db.tx.auditoria.create.mock.calls.map((c) => c[0].data.accion)).toEqual([
      "PEDIDO_RECIBIDO",
      "ESTADO_DESPACHADO",
    ]);
    // el pedido se busca ACOTADO al tenant autenticado
    expect(db.pedido.findFirst.mock.calls[0][0].where).toEqual({ id: PEDIDO_ID, tenantId: "t1" });
    expect(db.remision).toHaveBeenCalledWith(1, 900, 77);
  });

  it("pedido de otro tenant / inexistente -> 404 sin consultar Siesa", async () => {
    db.pedido.findFirst.mockResolvedValue(null);
    expect((await enviar()).status).toBe(404);
    expect(db.remision).not.toHaveBeenCalled();
  });

  it.each([
    ["pedido anulado", { ...pedido, estado: "ANULADO" }, 409],
    ["pedido sin vínculo ERP", { ...pedido, erpRowId: null }, 400],
  ])("%s -> %i", async (_n, p, status) => {
    db.pedido.findFirst.mockResolvedValue(p);
    expect((await enviar()).status).toBe(status);
    expect(db.remision).not.toHaveBeenCalled();
  });

  it("remisión de otro pedido (no devuelve filas) -> 404; anulada -> 409; sin líneas -> 400", async () => {
    db.remision.mockResolvedValue(null);
    expect((await enviar()).status).toBe(404);
    db.remision.mockResolvedValue({ ...remision, anulada: true });
    expect((await enviar()).status).toBe(409);
    db.remision.mockResolvedValue({ ...remision, lineas: [] });
    expect((await enviar()).status).toBe(400);
    expect(db.tx.despacho.create).not.toHaveBeenCalled();
  });

  it("remisión ya despachada -> 409; Siesa caído -> 502; body inválido -> 400", async () => {
    db.despachoExistente.mockResolvedValue({ id: "x" });
    expect((await enviar()).status).toBe(409);
    db.despachoExistente.mockResolvedValue(null);
    db.remision.mockRejectedValue(new Error("down"));
    expect((await enviar()).status).toBe(502);
    expect((await enviar({ pedidoId: "no-uuid", remisionRowId: 1 })).status).toBe(400);
  });
});
