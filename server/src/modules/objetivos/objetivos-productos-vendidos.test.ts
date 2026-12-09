import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const m = vi.hoisted(() => ({
  tenantFind: vi.fn(),
  objetivoFind: vi.fn(),
  leer: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({ prisma: { tenant: { findUnique: m.tenantFind } } }));
vi.mock("../integraciones-siesa/siesa-ventas.service", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../integraciones-siesa/siesa-ventas.service")>();
  return { ...original, leerProductosVendidosRangoSiesa: m.leer };
});
vi.mock("../integraciones-siesa/siesa-clasificacion-items.service", () => ({
  conClasificacionSiesa: async (_cia: number, items: object[]) =>
    items.map((i) => ({ ...i, linea: "RESINA", sublinea: "LINEAL" })),
}));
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
  attachTenantPrisma: (req: { tenantPrisma?: unknown }, _res: unknown, next: () => void) => {
    req.tenantPrisma = { objetivo: { findFirst: m.objetivoFind } };
    next();
  },
}));

import objetivosRoutes from "./objetivos.routes";

const app = express();
app.use(express.json());
app.use("/api/objetivos", objetivosRoutes);

const usuario = (permisos: string[]) =>
  JSON.stringify({ id: "u1", nombre: "Ana", tenantId: "t1", isSuperadmin: false, permisos });
const RUTA = "/api/objetivos/obj-1/productos-vendidos";

const fila = (itemRowId: number, neto: number, utilidad: number) => ({
  itemRowId,
  referencia: `R${itemRowId}`,
  descripcion: `P${itemRowId}`,
  unidadMedida: "KG",
  cantidad: 10,
  neto,
  costo: neto - utilidad,
  utilidad,
  documentos: 1,
  clientes: 1,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.tenantFind.mockResolvedValue({ siesaCiaId: 1 });
  m.objetivoFind.mockResolvedValue({
    id: "obj-1",
    nivel: "EMPRESA",
    vendedorSiesaRowId: null,
    fechaInicio: new Date("2026-01-01T00:00:00Z"),
    fechaFin: new Date("2026-12-31T00:00:00Z"),
  });
  m.leer.mockResolvedValue([fila(1, 1000, 300), fila(2, 3000, 600)]);
});

describe("GET /objetivos/:id/productos-vendidos", () => {
  it("sin sesión -> 401; sin objetivos.ver -> 403 sin consultar Siesa", async () => {
    expect((await request(app).get(RUTA)).status).toBe(401);
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["ventas.ver"]));
    expect(res.status).toBe(403);
    expect(m.leer).not.toHaveBeenCalled();
  });

  it("con analitica.ver devuelve costo, utilidad y margen", async () => {
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["objetivos.ver", "analitica.ver"]));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ disponible: true, incluyeCostos: true });
    expect(res.body.productos[0]).toMatchObject({
      itemRowId: 2,
      costo: 2400,
      utilidad: 600,
      margenPct: 20,
      participacionPct: 75,
      linea: "RESINA",
      sublinea: "LINEAL",
    });
  });

  it("sin analitica.ver NO expone costo, utilidad ni margen", async () => {
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["objetivos.ver"]));
    expect(res.status).toBe(200);
    expect(res.body.incluyeCostos).toBe(false);
    expect(res.body.productos[0]).toMatchObject({ costo: null, utilidad: null, margenPct: null });
    expect(res.body.totales).toMatchObject({ costo: null, utilidad: null, margenPct: null });
    expect(JSON.stringify(res.body)).not.toContain("2400");
  });

  it("objetivo de otro tenant/inexistente -> 404 y la búsqueda usa el tenant de la sesión", async () => {
    m.objetivoFind.mockResolvedValue(null);
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["objetivos.ver"]));
    expect(res.status).toBe(404);
    expect(m.objetivoFind).toHaveBeenCalledWith({
      where: { id: "obj-1", tenantId: "t1", eliminado: false },
    });
    expect(m.leer).not.toHaveBeenCalled();
  });

  it("objetivo VENDEDOR filtra por ese vendedor; EMPRESA no filtra", async () => {
    await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["objetivos.ver"]));
    expect(m.leer.mock.calls[0][3]).toBeNull();
    m.objetivoFind.mockResolvedValue({
      id: "obj-1",
      nivel: "VENDEDOR",
      vendedorSiesaRowId: 77,
      fechaInicio: new Date("2026-01-01T00:00:00Z"),
      fechaFin: new Date("2026-12-31T00:00:00Z"),
    });
    await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["objetivos.ver"]));
    expect(m.leer.mock.calls[1][3]).toBe(77);
  });

  it("respeta y acota el límite", async () => {
    m.leer.mockResolvedValue(Array.from({ length: 150 }, (_, i) => fila(i + 1, 100 + i, 10)));
    const res = await request(app)
      .get(`${RUTA}?limite=500`)
      .set("x-test-user", usuario(["objetivos.ver"]));
    expect(res.body.productos).toHaveLength(100);
    const corto = await request(app)
      .get(`${RUTA}?limite=3`)
      .set("x-test-user", usuario(["objetivos.ver"]));
    expect(corto.body.productos).toHaveLength(3);
  });

  it("tenant sin compañía Siesa -> disponible false; error de Siesa -> disponible false", async () => {
    m.tenantFind.mockResolvedValue({ siesaCiaId: null });
    const sin = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["objetivos.ver"]));
    expect(sin.body).toMatchObject({ disponible: false });
    expect(m.leer).not.toHaveBeenCalled();
    m.tenantFind.mockResolvedValue({ siesaCiaId: 1 });
    m.leer.mockRejectedValue(new Error("timeout"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const err = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["objetivos.ver"]));
    spy.mockRestore();
    expect(err.status).toBe(200);
    expect(err.body).toMatchObject({ disponible: false });
  });
});
