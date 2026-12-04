import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const m = vi.hoisted(() => ({
  tenantFind: vi.fn(),
  pendientes: vi.fn(),
  resumenMes: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({ prisma: { tenant: { findUnique: m.tenantFind } } }));
vi.mock("../integraciones-siesa/siesa-pedidos.service", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../integraciones-siesa/siesa-pedidos.service")>();
  return { ...original, leerPedidosPendientesFacturarSiesa: m.pendientes };
});
vi.mock("../integraciones-siesa/siesa-ventas.service", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../integraciones-siesa/siesa-ventas.service")>();
  return { ...original, leerResumenVentaDiaSiesa: m.resumenMes };
});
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

import ventasRoutes from "./ventas.routes";

const app = express();
app.use(express.json());
app.use("/api/ventas", ventasRoutes);

const usuario = (permisos: string[]) =>
  JSON.stringify({ id: "u1", nombre: "Ana", tenantId: "t1", isSuperadmin: false, permisos });
const RUTA = "/api/ventas/pedidos-pendientes-facturar";

beforeEach(() => {
  vi.clearAllMocks();
  m.tenantFind.mockResolvedValue({ siesaCiaId: 1 });
  m.pendientes.mockResolvedValue([
    {
      pedidoRowId: 128064,
      consecutivo: 56668,
      fecha: new Date("2026-12-03T00:00:00Z"),
      estado: 2,
      clienteRowId: 10,
      clienteNombre: "COLPLAST S.A.S.",
      clienteNit: "900",
      vendedorNombre: "Ana",
      valorPedido: 1000,
      valorPendiente: 400,
    },
  ]);
  m.resumenMes.mockResolvedValue({ neto: 5000.4, documentos: 7, kilos: 0 });
});

describe("GET /ventas/pedidos-pendientes-facturar", () => {
  it("sin sesión -> 401", async () => {
    expect((await request(app).get(RUTA)).status).toBe(401);
  });

  it("sin ventas.ver -> 403 y no consulta Siesa", async () => {
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["proformas.ver"]));
    expect(res.status).toBe(403);
    expect(m.pendientes).not.toHaveBeenCalled();
  });

  it("devuelve pedidos, resumen y lo facturado del mes; la compañía sale del tenant", async () => {
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["ventas.ver"]));
    expect(res.status).toBe(200);
    expect(m.tenantFind).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "t1" } }));
    expect(m.pendientes).toHaveBeenCalledWith(1);
    expect(m.resumenMes.mock.calls[0][0]).toBe(1);
    expect(res.body).toMatchObject({
      disponible: true,
      resumen: { pedidos: 1, clientes: 1, valorPendiente: 400, valorFacturado: 600 },
      pedidos: [{ consecutivo: 56668, valorFacturado: 600, porcentajeFacturado: 60 }],
      facturadoMes: { neto: 5000, documentos: 7 },
    });
  });

  it("tenant sin compañía Siesa -> disponible false sin consultar", async () => {
    m.tenantFind.mockResolvedValue({ siesaCiaId: null });
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["ventas.ver"]));
    expect(res.body).toMatchObject({ disponible: false });
    expect(m.pendientes).not.toHaveBeenCalled();
  });

  it("error de Siesa -> disponible false (no 500)", async () => {
    m.pendientes.mockRejectedValue(new Error("timeout"));
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["ventas.ver"]));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ disponible: false });
  });
});
