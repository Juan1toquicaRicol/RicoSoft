import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Response } from "express";

const m = vi.hoisted(() => ({
  tenantFind: vi.fn(),
  leerCliente: vi.fn(),
  leerSaldos: vi.fn(),
  leerPedidos: vi.fn(),
  leerDetalle: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({ prisma: { tenant: { findUnique: m.tenantFind } } }));
vi.mock("../integraciones-siesa/siesa-clientes.service", () => ({
  leerClienteSiesa: m.leerCliente,
  leerPedidosPendientesCliente: m.leerPedidos,
}));
vi.mock("../integraciones-siesa/siesa-financiero.service", () => ({
  leerSaldosAbiertosSiesa: m.leerSaldos,
  leerDetalleFacturaCliente: m.leerDetalle,
}));
vi.mock("../integraciones-siesa/siesa-credito.service", () => ({}));

import { obtenerCupoCliente, obtenerDetalleDocumentoCliente } from "./creditos.controller";

function llamar(
  clienteRowId: string,
  query: Record<string, string> = {},
  handler: typeof obtenerCupoCliente = obtenerCupoCliente,
) {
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
  const req = { user: { tenantId: "t1" }, params: { clienteRowId }, query };
  return handler(req as never, res as unknown as Response).then(() => res);
}

beforeEach(() => {
  vi.clearAllMocks();
  m.tenantFind.mockResolvedValue({ siesaCiaId: 1 });
  m.leerSaldos.mockResolvedValue([]);
  m.leerPedidos.mockResolvedValue({ cantidad: 0, valor: 0 });
});

describe("GET /creditos/clientes/:clienteRowId/cupo", () => {
  it("cupo disponible = cupo total − cartera abierta (caso JPLAST del CRM, sin pedidos)", async () => {
    const dia = (d: number) => new Date(Date.now() + d * 86_400_000);
    m.leerCliente.mockResolvedValue({
      cupoCredito: 200_000_000,
      bloqueadoCupo: true,
      bloqueadoMora: true,
      bloqueadoEstado: false,
    });
    m.leerSaldos.mockResolvedValue([
      { terceroRowId: 6743, saldo: 50_657_113, vence: dia(-30) }, // vencido
      { terceroRowId: 6743, saldo: 80_874_300, vence: dia(30) }, // vigente
      { terceroRowId: 999, saldo: 5_000_000, vence: dia(-5) }, // otro cliente: se ignora
    ]);
    const res = await llamar("6743");
    expect(res.body).toMatchObject({
      disponible: true,
      cupoCredito: 200_000_000,
      carteraTotal: 131_531_413,
      carteraVencida: 50_657_113,
      cupoDisponible: 68_468_587,
      carteraDocumentos: 2,
    });
  });

  it("los pedidos pendientes también descuentan del disponible (caso RIMOPLASTICAS del CRM)", async () => {
    const dia = (d: number) => new Date(Date.now() + d * 86_400_000);
    m.leerCliente.mockResolvedValue({
      razonSocial: "RIMOPLASTICAS S.A.S.",
      nit: "800123456",
      cupoCredito: 200_000_000,
      bloqueadoCupo: true,
      bloqueadoMora: false,
      bloqueadoEstado: false,
    });
    m.leerSaldos.mockResolvedValue([
      { terceroRowId: 1598, saldo: 151_358_456, vence: dia(10), prefijo: "FV", consecutivo: 1 },
    ]);
    m.leerPedidos.mockResolvedValue({ cantidad: 5, valor: 136_582_250 });
    const res = await llamar("1598");
    expect(m.leerPedidos).toHaveBeenCalledWith(1, 1598);
    expect(res.body).toMatchObject({
      nombre: "RIMOPLASTICAS S.A.S.",
      cupoCredito: 200_000_000,
      carteraTotal: 151_358_456,
      pedidosPendientes: { cantidad: 5, valor: 136_582_250 },
      cupoDisponible: -87_940_706,
    });
    expect((res.body as { documentos: unknown[] }).documentos).toHaveLength(1);
  });

  it("devuelve cupo y bloqueos, usando la compañía Siesa del tenant autenticado", async () => {
    m.leerCliente.mockResolvedValue({
      cupoCredito: 0,
      bloqueadoCupo: true,
      bloqueadoMora: true,
      bloqueadoEstado: true,
    });
    const res = await llamar("29557");
    expect(m.tenantFind).toHaveBeenCalledWith({
      where: { id: "t1" },
      select: { siesaCiaId: true },
    });
    expect(m.leerCliente).toHaveBeenCalledWith(1, 29557);
    expect(res.body).toEqual({
      disponible: true,
      nombre: undefined,
      nit: undefined,
      cupoCredito: 0,
      carteraTotal: 0,
      carteraVencida: 0,
      carteraDocumentos: 0,
      pedidosPendientes: { cantidad: 0, valor: 0 },
      cupoDisponible: 0,
      bloqueadoCupo: true,
      bloqueadoMora: true,
      bloqueadoEstado: true,
      documentos: [],
    });
  });

  it("clienteRowId inválido → 400, sin consultar Siesa", async () => {
    const res = await llamar("abc");
    expect(res.statusCode).toBe(400);
    expect(m.leerCliente).not.toHaveBeenCalled();
  });

  it("tenant sin compañía Siesa → no disponible", async () => {
    m.tenantFind.mockResolvedValue({ siesaCiaId: null });
    const res = await llamar("1");
    expect(res.body).toMatchObject({ disponible: false });
    expect(m.leerCliente).not.toHaveBeenCalled();
  });

  it("cliente inexistente en la compañía → no disponible", async () => {
    m.leerCliente.mockResolvedValue(null);
    const res = await llamar("1");
    expect(res.body).toMatchObject({ disponible: false });
  });
});

describe("GET /creditos/clientes/:clienteRowId/documentos/detalle", () => {
  const detalle = (id: string, q: Record<string, string>) =>
    llamar(id, q, obtenerDetalleDocumentoCliente);

  it("devuelve el detalle de la factura, con la compañía del tenant y el cliente pedido", async () => {
    m.leerDetalle.mockResolvedValue({
      neto: 7_050_750,
      lineas: [{ referencia: "1005", cantidad: 500, neto: 7_050_750 }],
    });
    const res = await detalle("1598", { tipo: "FVE", prefijo: "", consecutivo: "32413" });
    expect(m.leerDetalle).toHaveBeenCalledWith(1, 1598, {
      tipoDocto: "FVE",
      prefijo: "",
      consecutivo: 32413,
    });
    expect(res.body).toMatchObject({ disponible: true, neto: 7_050_750 });
  });

  it("documento que no es factura de venta (o de otro cliente) -> no disponible", async () => {
    m.leerDetalle.mockResolvedValue(null);
    const res = await detalle("1598", { tipo: "NCV", consecutivo: "5" });
    expect(res.body).toMatchObject({ disponible: false });
  });

  it("parámetros inválidos -> 400 sin consultar Siesa", async () => {
    for (const q of [{ tipo: "FVE" }, { consecutivo: "1" }, { tipo: "FVE", consecutivo: "x" }]) {
      expect((await detalle("1598", q)).statusCode).toBe(400);
    }
    expect((await detalle("abc", { tipo: "FVE", consecutivo: "1" })).statusCode).toBe(400);
    expect(m.leerDetalle).not.toHaveBeenCalled();
  });

  it("tenant sin compañía Siesa -> no disponible", async () => {
    m.tenantFind.mockResolvedValue({ siesaCiaId: null });
    const res = await detalle("1", { tipo: "FVE", consecutivo: "1" });
    expect(res.body).toMatchObject({ disponible: false });
    expect(m.leerDetalle).not.toHaveBeenCalled();
  });
});
