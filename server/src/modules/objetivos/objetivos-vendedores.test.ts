import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const m = vi.hoisted(() => ({
  tenantFind: vi.fn(),
  objetivoFind: vi.fn(),
  metasFind: vi.fn(),
  ventas: vi.fn(),
  kilos: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({ prisma: { tenant: { findUnique: m.tenantFind } } }));
vi.mock("../integraciones-siesa/siesa-ventas.service", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../integraciones-siesa/siesa-ventas.service")>();
  return {
    ...original,
    leerVentasPorVendedorRangoSiesa: m.ventas,
    leerKilosPorVendedorRangoSiesa: m.kilos,
  };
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
  attachTenantPrisma: (req: { tenantPrisma?: unknown }, _res: unknown, next: () => void) => {
    req.tenantPrisma = { objetivo: { findFirst: m.objetivoFind, findMany: m.metasFind } };
    next();
  },
}));

import objetivosRoutes from "./objetivos.routes";

const app = express();
app.use(express.json());
app.use("/api/objetivos", objetivosRoutes);

const usuario = JSON.stringify({
  id: "u1",
  nombre: "Ana",
  tenantId: "t1",
  isSuperadmin: false,
  permisos: ["objetivos.ver"],
});
const RUTA = "/api/objetivos/emp-1/vendedores";
const INICIO = new Date("2026-12-01T00:00:00Z");
const FIN = new Date("2026-12-31T00:00:00Z");

const meta = (over: Record<string, unknown>) => ({
  id: "m1",
  vendedorSiesaRowId: 10,
  vendedorSiesaNombre: "Luz",
  metaValor: 1000,
  metaVolumenKg: 500,
  fechaInicio: INICIO,
  fechaFin: FIN,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.tenantFind.mockResolvedValue({ siesaCiaId: 1 });
  m.objetivoFind.mockResolvedValue({
    id: "emp-1",
    nivel: "EMPRESA",
    fechaInicio: INICIO,
    fechaFin: FIN,
  });
  m.ventas.mockResolvedValue([
    { vendedorRowId: 10, vendedorNombre: "Luz", neto: 600, documentos: 3 },
    { vendedorRowId: 20, vendedorNombre: "Pedro", neto: 400, documentos: 2 },
  ]);
  m.kilos.mockResolvedValue([
    { vendedorRowId: 10, kilos: 250 },
    { vendedorRowId: 20, kilos: 100 },
  ]);
  m.metasFind.mockResolvedValue([meta({})]);
});

describe("GET /objetivos/:id/vendedores — metas individuales", () => {
  it("calcula el cumplimiento por valor y por volumen de quien tiene meta del mismo rango", async () => {
    const res = await request(app).get(RUTA).set("x-test-user", usuario);
    expect(res.status).toBe(200);
    const luz = res.body.vendedores.find((v: { vendedorRowId: number }) => v.vendedorRowId === 10);
    expect(luz).toMatchObject({
      objetivoIndividualId: "m1",
      metaIndividual: 1000,
      cumplimientoIndividualPct: 60,
      metaVolumenIndividualKg: 500,
      cumplimientoVolumenPct: 50,
    });
    const pedro = res.body.vendedores.find(
      (v: { vendedorRowId: number }) => v.vendedorRowId === 20,
    );
    expect(pedro).toMatchObject({
      objetivoIndividualId: null,
      metaIndividual: null,
      cumplimientoIndividualPct: null,
      cumplimientoVolumenPct: null,
    });
  });

  it("con otro rango muestra la meta pero NO calcula un % sobre períodos distintos", async () => {
    m.metasFind.mockResolvedValue([meta({ fechaFin: new Date("2027-01-31T00:00:00Z") })]);
    const res = await request(app).get(RUTA).set("x-test-user", usuario);
    const luz = res.body.vendedores.find((v: { vendedorRowId: number }) => v.vendedorRowId === 10);
    expect(luz).toMatchObject({
      metaIndividual: 1000,
      cumplimientoIndividualPct: null,
      cumplimientoVolumenPct: null,
    });
  });

  it("un vendedor con meta del mismo rango pero sin ventas aparece con 0%", async () => {
    m.metasFind.mockResolvedValue([
      meta({ id: "m9", vendedorSiesaRowId: 99, vendedorSiesaNombre: "Marta", metaVolumenKg: null }),
    ]);
    const res = await request(app).get(RUTA).set("x-test-user", usuario);
    const marta = res.body.vendedores.find(
      (v: { vendedorRowId: number }) => v.vendedorRowId === 99,
    );
    expect(marta).toMatchObject({
      vendedorNombre: "Marta",
      venta: 0,
      objetivoIndividualId: "m9",
      cumplimientoIndividualPct: 0,
      cumplimientoVolumenPct: null,
    });
  });

  it("las metas se buscan solo dentro del tenant de la sesión", async () => {
    await request(app).get(RUTA).set("x-test-user", usuario);
    expect(m.metasFind).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: "t1", nivel: "VENDEDOR", eliminado: false }),
      }),
    );
  });
});
