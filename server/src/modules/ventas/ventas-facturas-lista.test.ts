import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const m = vi.hoisted(() => ({
  tenantFind: vi.fn(),
  leer: vi.fn(),
  contar: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({ prisma: { tenant: { findUnique: m.tenantFind } } }));
vi.mock("../integraciones-siesa/siesa-ventas.service", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../integraciones-siesa/siesa-ventas.service")>();
  return { ...original, leerHistoricoVentasSiesa: m.leer, contarHistoricoVentasSiesa: m.contar };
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
const pedir = (qs = "", permisos = ["ventas.ver"]) =>
  request(app).get(`/api/ventas/facturas${qs}`).set("x-test-user", usuario(permisos));

beforeEach(() => {
  vi.clearAllMocks();
  m.tenantFind.mockResolvedValue({ siesaCiaId: 1 });
  m.leer.mockResolvedValue([{ id: 691477, numero: "FVE 25343", neto: 100 }]);
  m.contar.mockResolvedValue(85661);
});

describe("GET /ventas/facturas (bandeja de facturas de venta)", () => {
  it("sin sesión -> 401; sin ventas.ver -> 403 sin consultar Siesa", async () => {
    expect((await request(app).get("/api/ventas/facturas")).status).toBe(401);
    expect((await pedir("", ["facturas.ver", "proformas.ver"])).status).toBe(403);
    expect(m.leer).not.toHaveBeenCalled();
  });

  it("devuelve la página y el total; la compañía sale del tenant; defaults de paginación", async () => {
    const res = await pedir("?siesaCiaId=999");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      disponible: true,
      page: 1,
      pageSize: 25,
      total: 85661,
      items: [{ numero: "FVE 25343" }],
    });
    expect(m.tenantFind).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "t1" } }));
    const [filtros, page, pageSize] = m.leer.mock.calls[0];
    expect(filtros.ciaId).toBe(1);
    expect(filtros.buscarPorNumero).toBe(true);
    expect([page, pageSize]).toEqual([1, 25]);
  });

  it("pasa búsqueda y filtros; 'hasta' inclusivo se convierte en fin exclusivo (+1 día)", async () => {
    await pedir(
      "?search=56668&cliente=colplast&vendedor=ana&desde=2026-01-01&hasta=2026-12-31&valorMin=100&valorMax=900&page=3&pageSize=50",
    );
    const [filtros, page, pageSize] = m.leer.mock.calls[0];
    expect(filtros).toMatchObject({
      search: "56668",
      cliente: "colplast",
      vendedor: "ana",
      valorMin: 100,
      valorMax: 900,
    });
    expect(filtros.hasta.toISOString().slice(0, 10)).toBe("2027-01-01");
    expect([page, pageSize]).toEqual([3, 50]);
    expect(m.contar.mock.calls[0][0].search).toBe("56668");
  });

  it("parámetros vacíos se ignoran (no filtran por 0 ni por texto vacío)", async () => {
    const res = await pedir("?search=&valorMin=&valorMax=&desde=&hasta=");
    expect(res.status).toBe(200);
    const filtros = m.leer.mock.calls[0][0];
    expect(filtros.valorMin).toBeUndefined();
    expect(filtros.search).toBeUndefined();
  });

  it("rangos inválidos -> 400 sin consultar Siesa", async () => {
    expect((await pedir("?desde=2026-12-31&hasta=2026-01-01")).status).toBe(400);
    expect((await pedir("?valorMin=500&valorMax=100")).status).toBe(400);
    expect((await pedir("?pageSize=1000")).status).toBe(400);
    expect(m.leer).not.toHaveBeenCalled();
  });

  it("tenant sin compañía Siesa -> disponible false; error de Siesa -> disponible false (no 500)", async () => {
    m.tenantFind.mockResolvedValueOnce({ siesaCiaId: null });
    expect((await pedir()).body).toMatchObject({ disponible: false, items: [], total: 0 });
    expect(m.leer).not.toHaveBeenCalled();

    m.leer.mockRejectedValue(new Error("timeout"));
    const res = await pedir();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ disponible: false, total: 0 });
  });
});
