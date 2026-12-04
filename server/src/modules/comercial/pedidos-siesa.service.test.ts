import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  input: vi.fn(),
  request: vi.fn(),
  resolverCia: vi.fn(),
  pedidoFindMany: vi.fn(),
  tx: {
    pedidoComercial: { findFirst: vi.fn(), create: vi.fn() },
    configuracionComercial: { findFirst: vi.fn(), updateMany: vi.fn() },
    auditoria: { create: vi.fn() },
  },
  transaction: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
  prisma: {
    pedidoComercial: { findMany: mocks.pedidoFindMany },
    $transaction: mocks.transaction,
  },
}));
vi.mock("../../config/siesa", () => ({
  getSiesaPool: vi.fn(async () => ({ request: mocks.request })),
}));
vi.mock("../../lib/siesa-tenant", () => ({ resolverCiaSiesa: mocks.resolverCia }));

import { Prisma } from "@prisma/client";
import { SiesaCiaNoConfiguradaError } from "./cotizaciones-siesa.service";
import {
  DIAS_SINCRONIZACION_AUTOMATICA,
  INTERVALO_SINCRONIZACION_AUTOMATICA_MS,
  formatearConsecutivoPdvSiesa,
  leerPedidosSiesa,
  reiniciarSincronizacionAutomatica,
  sincronizarPedidosSiesa,
  sincronizarPedidosSiesaAutomatico,
} from "./pedidos-siesa.service";

const encabezado = (erpRowId: number, consec: number) => ({
  erpRowId,
  consec,
  clienteRowId: 2001,
  clienteNombre: " Cliente Uno ",
  clienteNit: "900123456-1 ",
  fecha: new Date("2026-11-01"),
  moneda: "COP ",
  vendedorNombre: " Vendedora X ",
});
const linea = (docRowId: number, lineaRowId: number, over: Record<string, unknown> = {}) => ({
  docRowId,
  lineaRowId,
  itemRowId: 500 + lineaRowId,
  referencia: " REF-1 ",
  descripcion: "Producto",
  unidadMedida: "KG  ",
  listaPrecio: "001",
  bodegaRowId: 4,
  tasaImpuesto: 19,
  cantidad: 10,
  precioUnitario: 1000,
  descuentoLinea: 500,
  descuentoGlobal: 500,
  impuesto: 1710,
  valorNeto: 9000,
  ...over,
});
const actor = { id: "user-1", nombre: "Ana Comercial" };

beforeEach(() => {
  vi.clearAllMocks();
  reiniciarSincronizacionAutomatica();
  mocks.resolverCia.mockResolvedValue(7);
  mocks.pedidoFindMany.mockResolvedValue([]);
  mocks.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(mocks.tx));
  mocks.tx.pedidoComercial.findFirst.mockResolvedValue(null);
  mocks.tx.pedidoComercial.create.mockResolvedValue({ id: "nuevo-id", numero: 1 });
  mocks.tx.configuracionComercial.findFirst.mockResolvedValue(null);
  mocks.tx.configuracionComercial.updateMany.mockResolvedValue({ count: 1 });
  const req = { input: mocks.input, query: mocks.query };
  mocks.input.mockReturnValue(req);
  mocks.request.mockReturnValue(req);
});

describe("lectura de PDV desde Siesa", () => {
  it("filtra por PDV y compañía en UNA consulta de encabezados + UNA de líneas; mapea los campos", async () => {
    mocks.query
      .mockResolvedValueOnce({ recordset: [encabezado(100, 55444), encabezado(101, 55445)] })
      .mockResolvedValueOnce({ recordset: [linea(100, 1), linea(101, 2)] });

    const pedidos = await leerPedidosSiesa(7, { limite: 10 });

    expect(mocks.query).toHaveBeenCalledTimes(2);
    const [sqlEnc, sqlLineas] = mocks.query.mock.calls.map((c) => c[0] as string);
    expect(sqlEnc).toMatch(/f430_id_tipo_docto = 'PDV'/);
    expect(sqlEnc).toMatch(/f430_id_cia = @ciaId/);
    expect(sqlLineas).toMatch(/f431_rowid_pv_docto IN \(@r0, @r1\)/);
    expect(pedidos[0]).toMatchObject({
      erpRowId: 100,
      consecutivo: "PDV-55444",
      cliente: { rowId: 2001, nombre: "Cliente Uno", nit: "900123456-1" },
      vendedorNombre: "Vendedora X",
      moneda: "COP",
    });
    expect(pedidos[0].items).toHaveLength(1);
    expect(formatearConsecutivoPdvSiesa(1)).toBe("PDV-1");
  });

  it("moneda vacía -> COP", async () => {
    mocks.query
      .mockResolvedValueOnce({ recordset: [{ ...encabezado(1, 1), moneda: null }] })
      .mockResolvedValueOnce({ recordset: [] });
    const [p] = await leerPedidosSiesa(7);
    expect(p.moneda).toBe("COP");
  });
});

describe("sincronizarPedidosSiesa", () => {
  it("la compañía sale del tenant; simulación: clasifica y NO escribe", async () => {
    mocks.query
      .mockResolvedValueOnce({ recordset: [encabezado(100, 1), encabezado(101, 2)] })
      .mockResolvedValueOnce({ recordset: [] });
    mocks.pedidoFindMany.mockResolvedValue([{ erpRowId: 101 }]);

    const r = await sincronizarPedidosSiesa("tenant-1", { limite: 10 });

    expect(mocks.resolverCia).toHaveBeenCalledWith("tenant-1");
    expect(mocks.pedidoFindMany.mock.calls[0][0].where).toEqual({
      tenantId: "tenant-1",
      erpRowId: { in: [100, 101] },
    });
    expect(r).toMatchObject({
      modo: "SIMULACION",
      total: 2,
      nuevos: 1,
      yaVinculados: 1,
      creados: 0,
    });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("lee uno de más para avisar si hay más pedidos que el límite, y no procesa ese de más", async () => {
    mocks.query
      .mockResolvedValueOnce({
        recordset: [encabezado(100, 3), encabezado(101, 2), encabezado(102, 1)],
      })
      .mockResolvedValueOnce({ recordset: [] });

    const r = await sincronizarPedidosSiesa("tenant-1", { limite: 2 });

    expect(mocks.input).toHaveBeenCalledWith("limite", 3); // límite + 1
    expect(r).toMatchObject({ total: 2, hayMas: true });
    expect(r.advertencias.join(" ")).toMatch(/más de 2 pedidos/);
    expect(mocks.pedidoFindMany.mock.calls[0][0].where.erpRowId.in).toEqual([100, 101]);
  });

  it("sin pedidos de más: hayMas=false", async () => {
    mocks.query
      .mockResolvedValueOnce({ recordset: [encabezado(100, 1)] })
      .mockResolvedValueOnce({ recordset: [] });
    const r = await sincronizarPedidosSiesa("tenant-1", { limite: 2 });
    expect(r.hayMas).toBe(false);
  });

  it("tenant sin siesaCiaId -> SiesaCiaNoConfiguradaError y no toca Siesa", async () => {
    mocks.resolverCia.mockResolvedValue(null);
    await expect(sincronizarPedidosSiesa("t")).rejects.toBeInstanceOf(SiesaCiaNoConfiguradaError);
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it("guardar sin actor -> error (no hay quién firme la auditoría)", async () => {
    await expect(sincronizarPedidosSiesa("t", { guardar: true })).rejects.toThrow(/usuario/);
  });

  it("NUEVO: crea LISTO_PARA_ERP vinculado con ítems, avanza el contador y audita en UNA transacción", async () => {
    mocks.query
      .mockResolvedValueOnce({ recordset: [encabezado(100, 55444)] })
      .mockResolvedValueOnce({
        recordset: [linea(100, 1), linea(100, 2, { tasaImpuesto: null, impuesto: 0 })],
      });

    const r = await sincronizarPedidosSiesa("tenant-1", { guardar: true }, actor);

    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    const data = mocks.tx.pedidoComercial.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      tenantId: "tenant-1",
      numero: 1,
      estado: "LISTO_PARA_ERP",
      erpRowId: 100,
      erpTipoDocumento: "PDV",
      erpNumero: "PDV-55444",
      erpEstadoSincronizacion: "VINCULADO",
      clienteRowId: 2001,
      clienteNombre: "Cliente Uno",
      vendedorNombre: "Vendedora X",
      creadoPorId: "user-1",
      creadoPorNombre: "Ana Comercial",
    });
    expect(data.items.create).toHaveLength(2);
    expect(data.items.create[0]).toMatchObject({ orden: 0, referencia: "REF-1", ivaPct: 19 });
    expect(data.items.create[1].ivaPct).toBe(0);
    expect(mocks.tx.configuracionComercial.updateMany).toHaveBeenCalled();
    expect(mocks.tx.auditoria.create.mock.calls[0][0].data).toMatchObject({
      tenantId: "tenant-1",
      usuarioId: "user-1",
      accion: "PEDIDO_COMERCIAL_SIESA_CREADO",
      entidadTipo: "PedidoComercial",
      entidadId: "nuevo-id",
    });
    // Sin el consecutivo interno PC-xxxxx ni "desde Siesa": se dice que viene del CRM.
    const detalle = mocks.tx.auditoria.create.mock.calls[0][0].data.detalle as string;
    expect(detalle).toContain("desde el CRM");
    expect(detalle).not.toMatch(/PC-|Siesa/);
    expect(r).toMatchObject({ modo: "GUARDADO", total: 1, creados: 1, omitidos: 0 });
    expect(r.errores).toEqual([]);
  });

  it("YA_VINCULADO: no se crea ni se modifica nada", async () => {
    mocks.query
      .mockResolvedValueOnce({ recordset: [encabezado(100, 1)] })
      .mockResolvedValueOnce({ recordset: [] });
    mocks.pedidoFindMany.mockResolvedValue([{ erpRowId: 100 }]);

    const r = await sincronizarPedidosSiesa("tenant-1", { guardar: true }, actor);

    expect(r).toMatchObject({ yaVinculados: 1, nuevos: 0, creados: 0 });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("carrera por el índice único de erpRowId -> omitido por concurrencia, sin error", async () => {
    mocks.query
      .mockResolvedValueOnce({ recordset: [encabezado(100, 1)] })
      .mockResolvedValueOnce({ recordset: [] });
    mocks.transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("dup", {
        code: "P2002",
        clientVersion: "5.22.0",
        meta: { target: "PedidoComercial_tenantId_erpRowId_filtered_uq" },
      }),
    );

    const r = await sincronizarPedidosSiesa("tenant-1", { guardar: true }, actor);

    expect(r).toMatchObject({ creados: 0, omitidos: 1 });
    expect(r.errores).toEqual([]);
  });

  it("un fallo de un pedido no tumba los demás y queda en errores", async () => {
    mocks.query
      .mockResolvedValueOnce({ recordset: [encabezado(100, 1), encabezado(101, 2)] })
      .mockResolvedValueOnce({ recordset: [] });
    mocks.transaction
      .mockRejectedValueOnce(new Error("boom"))
      .mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn(mocks.tx));
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    const r = await sincronizarPedidosSiesa("tenant-1", { guardar: true }, actor);

    expect(r.creados).toBe(1);
    expect(r.errores).toEqual([
      { erpRowId: 100, consecutivo: "PDV-1", motivo: "No fue posible guardar este pedido." },
    ]);
  });
});

describe("sincronizarPedidosSiesaAutomatico", () => {
  const ahora = new Date("2026-12-04T12:00:00Z");

  it("crea los pedidos nuevos de los últimos días, con la compañía y el tenant de la sesión", async () => {
    mocks.query
      .mockResolvedValueOnce({ recordset: [encabezado(100, 1)] })
      .mockResolvedValueOnce({ recordset: [linea(100, 1)] });

    await sincronizarPedidosSiesaAutomatico("tenant-1", actor, ahora);

    expect(mocks.resolverCia).toHaveBeenCalledWith("tenant-1");
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    const desde = mocks.input.mock.calls.find((c) => c[0] === "desde")?.[1] as Date;
    const dias = Math.round((ahora.getTime() - desde.getTime()) / 86_400_000);
    expect(dias).toBe(DIAS_SINCRONIZACION_AUTOMATICA);
  });

  it("no repite dentro del intervalo, pero sí después", async () => {
    mocks.query.mockResolvedValue({ recordset: [] });
    await sincronizarPedidosSiesaAutomatico("tenant-1", actor, ahora);
    await sincronizarPedidosSiesaAutomatico("tenant-1", actor, new Date(ahora.getTime() + 1000));
    expect(mocks.resolverCia).toHaveBeenCalledTimes(1);

    await sincronizarPedidosSiesaAutomatico(
      "tenant-1",
      actor,
      new Date(ahora.getTime() + INTERVALO_SINCRONIZACION_AUTOMATICA_MS + 1),
    );
    expect(mocks.resolverCia).toHaveBeenCalledTimes(2);
  });

  it("el intervalo es por tenant", async () => {
    mocks.query.mockResolvedValue({ recordset: [] });
    await sincronizarPedidosSiesaAutomatico("tenant-1", actor, ahora);
    await sincronizarPedidosSiesaAutomatico("tenant-2", actor, ahora);
    expect(mocks.resolverCia).toHaveBeenCalledTimes(2);
    expect(mocks.resolverCia).toHaveBeenLastCalledWith("tenant-2");
  });

  it("llamadas simultáneas comparten UNA ejecución", async () => {
    mocks.query.mockResolvedValue({ recordset: [] });
    await Promise.all([
      sincronizarPedidosSiesaAutomatico("tenant-1", actor, ahora),
      sincronizarPedidosSiesaAutomatico("tenant-1", actor, ahora),
    ]);
    expect(mocks.resolverCia).toHaveBeenCalledTimes(1);
  });

  it("nunca lanza: tenant sin compañía Siesa o Siesa caído", async () => {
    mocks.resolverCia.mockResolvedValueOnce(null);
    await expect(
      sincronizarPedidosSiesaAutomatico("tenant-sin-cia", actor, ahora),
    ).resolves.toBeUndefined();

    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.query.mockRejectedValueOnce(new Error("Siesa caído"));
    await expect(
      sincronizarPedidosSiesaAutomatico("tenant-1", actor, ahora),
    ).resolves.toBeUndefined();
    error.mockRestore();
  });
});
