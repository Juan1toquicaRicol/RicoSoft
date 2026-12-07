import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const m = vi.hoisted(() => ({
  tenantFind: vi.fn(),
  pedidosLocales: vi.fn(),
  pendientes: vi.fn(),
  resumenMes: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
  prisma: {
    tenant: { findUnique: m.tenantFind },
    pedidoComercial: { findMany: m.pedidosLocales },
  },
}));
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
  m.pedidosLocales.mockResolvedValue([]);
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
    expect(m.pendientes).toHaveBeenCalledWith(1, undefined, { desde: undefined, hasta: undefined });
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

  it("aplica el rango de fechas pedido (YYYY-MM-DD)", async () => {
    const res = await request(app)
      .get(`${RUTA}?desde=2026-12-01&hasta=2026-12-05`)
      .set("x-test-user", usuario(["ventas.ver"]));
    expect(res.status).toBe(200);
    const rango = m.pendientes.mock.calls[0][2];
    expect(rango.desde.toISOString().slice(0, 10)).toBe("2026-12-01");
    expect(rango.hasta.toISOString().slice(0, 10)).toBe("2026-12-05");
  });

  it("rango invertido o fecha inválida -> 400 sin consultar Siesa", async () => {
    const invertido = await request(app)
      .get(`${RUTA}?desde=2026-12-05&hasta=2026-12-01`)
      .set("x-test-user", usuario(["ventas.ver"]));
    const invalida = await request(app)
      .get(`${RUTA}?desde=no-es-fecha`)
      .set("x-test-user", usuario(["ventas.ver"]));
    expect(invertido.status).toBe(400);
    expect(invalida.status).toBe(400);
    expect(m.pendientes).not.toHaveBeenCalled();
  });

  it("enlaza cada pedido con su equivalente en RicoSoft solo dentro del tenant", async () => {
    m.pedidosLocales.mockResolvedValue([{ id: "uuid-1", erpRowId: 128064 }]);
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["ventas.ver"]));
    expect(m.pedidosLocales).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: "t1", erpRowId: { in: [128064] } } }),
    );
    expect(res.body.pedidos[0].pedidoComercialId).toBe("uuid-1");
  });

  it("si no puede enlazar, la lista sale igual con pedidoComercialId null", async () => {
    m.pedidosLocales.mockRejectedValue(new Error("db"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["ventas.ver"]));
    spy.mockRestore();
    expect(res.status).toBe(200);
    expect(res.body.pedidos[0].pedidoComercialId).toBeNull();
  });
});
