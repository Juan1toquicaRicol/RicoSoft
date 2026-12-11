import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  marcacionBiometrica: { findMany: vi.fn() },
  empleadoBiometrico: { findMany: vi.fn() },
  auditoria: { create: vi.fn() },
}));
vi.mock("../../config/prisma", () => ({ prisma: prismaMock }));
vi.mock("./biometrico-usuarios.service", () => ({
  usuariosDelBiometrico: vi.fn(async () => ({
    mapa: new Map([["7", { userid: "7", codigo: null, nombre: "=Persona <Prueba>" }]]),
    disponible: true,
    incompleto: false,
  })),
}));

import { descargarReporteAsistencia } from "./biometrico-reporte.controller";

function respuesta() {
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    send: vi.fn().mockReturnThis(),
    setHeader: vi.fn(),
  };
  return res;
}

const pedir = async (query: Record<string, string>) => {
  const res = respuesta();
  await descargarReporteAsistencia(
    { user: { id: "u1", tenantId: "t1", nombre: "Admin" }, query } as never,
    res as never,
  );
  return res;
};

describe("descargarReporteAsistencia", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.empleadoBiometrico.findMany.mockResolvedValue([]);
    prismaMock.marcacionBiometrica.findMany.mockResolvedValue([
      { externalUserId: "7", horaMarcacion: new Date("2026-12-01T07:40:00Z"), checkType: 0 },
      { externalUserId: "7", horaMarcacion: new Date("2026-12-01T17:00:00Z"), checkType: 3 },
    ]);
  });

  it("filtra por el tenant autenticado, entrega un xlsx y deja auditoría", async () => {
    const res = await pedir({
      fechaDesde: "2026-12-01",
      fechaHasta: "2026-12-10",
      tenantId: "otro",
    });
    expect(prismaMock.marcacionBiometrica.findMany.mock.calls[0][0].where.tenantId).toBe("t1");
    expect(prismaMock.empleadoBiometrico.findMany.mock.calls[0][0].where).toMatchObject({
      tenantId: "t1",
      empleado: { tenantId: "t1" },
    });
    const archivo = res.send.mock.calls[0][0] as Buffer;
    expect(archivo.subarray(0, 2).toString()).toBe("PK");
    expect(prismaMock.auditoria.create).toHaveBeenCalledOnce();
  });

  it.each([
    [{}],
    [{ fechaDesde: "2026-02-30", fechaHasta: "2026-03-01" }],
    [{ fechaDesde: "2026-12-10", fechaHasta: "2026-12-01" }],
    [{ fechaDesde: "2026-01-01", fechaHasta: "2026-12-31" }],
  ])("rechaza fechas inválidas %j sin consultar datos", async (query) => {
    const res = await pedir(query as Record<string, string>);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(prismaMock.marcacionBiometrica.findMany).not.toHaveBeenCalled();
  });

  it("responde 404 cuando no hay marcaciones", async () => {
    prismaMock.marcacionBiometrica.findMany.mockResolvedValue([]);
    const res = await pedir({ fechaDesde: "2026-12-01", fechaHasta: "2026-12-10" });
    expect(res.status).toHaveBeenCalledWith(404);
    expect(prismaMock.auditoria.create).not.toHaveBeenCalled();
  });
});
