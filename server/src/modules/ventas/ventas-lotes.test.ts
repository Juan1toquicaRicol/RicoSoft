import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import type { Response } from "express";

const m = vi.hoisted(() => ({
  tenantFind: vi.fn(),
  facturado: vi.fn(),
  documentos: vi.fn(),
  detalleFactura: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
  prisma: { tenant: { findUnique: m.tenantFind } },
}));
vi.mock("../integraciones-siesa/siesa-ventas.service", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../integraciones-siesa/siesa-ventas.service")>();
  return {
    ...original,
    leerLotesFacturadosItemSiesa: m.facturado,
    leerDocumentosLoteFacturadoSiesa: m.documentos,
  };
});
vi.mock("../integraciones-siesa/siesa-financiero.service", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../integraciones-siesa/siesa-financiero.service")>();
  return { ...original, leerDetalleFacturaPorId: m.detalleFactura };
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

import {
  obtenerLotesProducto,
  obtenerDocumentosLoteProducto,
  obtenerDetalleFacturaVenta,
} from "./ventas.controller";
import ventasRoutes from "./ventas.routes";

type Handler = typeof obtenerLotesProducto;

function llamar(handler: Handler, params: Record<string, string>, query: Record<string, string>) {
  const res = { statusCode: 200, body: undefined as unknown } as {
    statusCode: number;
    body: unknown;
    status: (c: number) => unknown;
    json: (b: unknown) => unknown;
  };
  res.status = (c: number) => {
    res.statusCode = c;
    return res;
  };
  res.json = (b: unknown) => {
    res.body = b;
    return res;
  };
  // El query intenta forzar otra compañía: el controlador debe ignorarlo.
  const req = { user: { tenantId: "t1" }, params, query: { ...query, siesaCiaId: "999" } };
  return handler(req as never, res as unknown as Response).then(() => res);
}

const PARAMS = { itemRowId: "44951" };
const RANGO = { desde: "2025-01-01", hasta: "2025-12-31" };

beforeEach(() => {
  vi.clearAllMocks();
  m.tenantFind.mockResolvedValue({ siesaCiaId: 1 });
  m.facturado.mockResolvedValue([
    {
      lote: "12102024",
      cantidad: 100,
      documentos: 3,
      clientes: 2,
      primeraFecha: null,
      ultimaFecha: null,
    },
  ]);
  m.documentos.mockResolvedValue([]);
  m.detalleFactura.mockResolvedValue({
    numero: "FVE FV-32413",
    fecha: new Date("2025-07-08T00:00:00Z"),
    lineas: [],
  });
});

describe("GET /ventas/productos/:itemRowId/lotes (controlador)", () => {
  it("devuelve los lotes facturados del producto", async () => {
    const res = await llamar(obtenerLotesProducto, PARAMS, RANGO);
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      disponible: true,
      itemRowId: 44951,
      facturado: [{ lote: "12102024", cantidad: 100 }],
    });
  });

  it("la compañía sale de la sesión, nunca del query; el hasta inclusivo se pasa como fin exclusivo", async () => {
    await llamar(obtenerLotesProducto, PARAMS, RANGO);
    expect(m.tenantFind).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "t1" } }));
    const filtros = m.facturado.mock.calls[0][0];
    expect(filtros.ciaId).toBe(1);
    expect(filtros.itemRowId).toBe(44951);
    // 31-dic inclusivo => fin exclusivo 1-ene-2026 (+1 día).
    expect(filtros.hasta.toISOString().slice(0, 10)).toBe("2026-01-01");
  });

  it("desde posterior a hasta -> 400 sin consultar Siesa", async () => {
    const res = await llamar(obtenerLotesProducto, PARAMS, {
      desde: "2025-12-31",
      hasta: "2025-01-01",
    });
    expect(res.statusCode).toBe(400);
    expect(m.facturado).not.toHaveBeenCalled();
  });

  it("falta el rango -> 400", async () => {
    const res = await llamar(obtenerLotesProducto, PARAMS, { desde: "2025-01-01" });
    expect(res.statusCode).toBe(400);
    expect(m.facturado).not.toHaveBeenCalled();
  });

  it("itemRowId no entero -> 400", async () => {
    const res = await llamar(obtenerLotesProducto, { itemRowId: "abc" }, RANGO);
    expect(res.statusCode).toBe(400);
  });

  it("tenant sin compañía Siesa -> disponible false sin consultar", async () => {
    m.tenantFind.mockResolvedValue({ siesaCiaId: null });
    const res = await llamar(obtenerLotesProducto, PARAMS, RANGO);
    expect(res.body).toMatchObject({ disponible: false });
    expect(m.facturado).not.toHaveBeenCalled();
  });

  it("error de Siesa -> disponible false, sin filtrar detalle", async () => {
    m.facturado.mockRejectedValue(new Error("timeout"));
    const res = await llamar(obtenerLotesProducto, PARAMS, RANGO);
    expect(res.body).toMatchObject({ disponible: false });
  });
});

describe("GET /ventas/productos/:itemRowId/lotes/documentos (controlador)", () => {
  it("lote vacío => sin lote (null) para la consulta", async () => {
    await llamar(obtenerDocumentosLoteProducto, PARAMS, { ...RANGO, lote: "" });
    expect(m.documentos.mock.calls[0][0].lote).toBeNull();
  });

  it("lote con valor se pasa recortado y la compañía sale de la sesión", async () => {
    m.documentos.mockResolvedValue([
      { docRowId: 1, fecha: new Date(), clienteNombre: "X", clienteNit: "1", cantidad: 5 },
    ]);
    const res = await llamar(obtenerDocumentosLoteProducto, PARAMS, {
      ...RANGO,
      lote: " 12102024 ",
    });
    expect(m.documentos.mock.calls[0][0]).toMatchObject({ ciaId: 1, lote: "12102024" });
    expect(res.body).toMatchObject({ disponible: true, documentos: [{ docRowId: 1 }] });
  });
});

describe("GET /ventas/facturas/:docRowId (controlador)", () => {
  it("lee la factura solo dentro de la compañía de la sesión", async () => {
    const res = await llamar(obtenerDetalleFacturaVenta, { docRowId: "691477" }, {});
    expect(m.detalleFactura).toHaveBeenCalledWith(1, 691477);
    expect(res.body).toMatchObject({ disponible: true, numero: "FVE FV-32413" });
  });

  it("id inválido -> 400 sin consultar Siesa", async () => {
    const res = await llamar(obtenerDetalleFacturaVenta, { docRowId: "abc" }, {});
    expect(res.statusCode).toBe(400);
    expect(m.detalleFactura).not.toHaveBeenCalled();
  });

  it("factura inexistente en esa compañía -> disponible false", async () => {
    m.detalleFactura.mockResolvedValue(null);
    const res = await llamar(obtenerDetalleFacturaVenta, { docRowId: "1" }, {});
    expect(res.body).toMatchObject({ disponible: false });
  });

  it("tenant sin compañía Siesa -> disponible false sin consultar", async () => {
    m.tenantFind.mockResolvedValue({ siesaCiaId: null });
    const res = await llamar(obtenerDetalleFacturaVenta, { docRowId: "1" }, {});
    expect(res.body).toMatchObject({ disponible: false });
    expect(m.detalleFactura).not.toHaveBeenCalled();
  });
});

const app = express();
app.use(express.json());
app.use("/api/ventas", ventasRoutes);

const usuario = (permisos: string[]) =>
  JSON.stringify({ id: "u1", nombre: "Ana", tenantId: "t1", isSuperadmin: false, permisos });
const RUTA = "/api/ventas/productos/44951/lotes?desde=2025-01-01&hasta=2025-12-31";

describe("rutas de lotes: autenticación y permiso ventas.ver", () => {
  it("sin sesión -> 401", async () => {
    expect((await request(app).get(RUTA)).status).toBe(401);
  });

  it("sin ventas.ver -> 403 y no consulta Siesa", async () => {
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["proformas.ver"]));
    expect(res.status).toBe(403);
    expect(m.facturado).not.toHaveBeenCalled();
  });

  it("con ventas.ver responde 200", async () => {
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["ventas.ver"]));
    expect(res.status).toBe(200);
    expect(res.body.disponible).toBe(true);
  });

  it("el detalle de factura exige ventas.ver", async () => {
    const res = await request(app)
      .get("/api/ventas/facturas/691477")
      .set("x-test-user", usuario(["proformas.ver"]));
    expect(res.status).toBe(403);
    expect(m.detalleFactura).not.toHaveBeenCalled();
  });

  it("el detalle por lote también exige ventas.ver", async () => {
    const res = await request(app)
      .get("/api/ventas/productos/44951/lotes/documentos?desde=2025-01-01&hasta=2025-12-31&lote=")
      .set("x-test-user", usuario(["proformas.ver"]));
    expect(res.status).toBe(403);
    expect(m.documentos).not.toHaveBeenCalled();
  });
});
