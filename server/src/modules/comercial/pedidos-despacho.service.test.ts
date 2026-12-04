import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  pedidoFindFirst: vi.fn(),
  resolverCia: vi.fn(),
  leerLineasPdv: vi.fn(),
  query: vi.fn(),
  input: vi.fn(),
  request: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
  prisma: { pedidoComercial: { findFirst: mocks.pedidoFindFirst } },
}));
vi.mock("../../config/siesa", () => ({
  getSiesaPool: vi.fn(async () => ({ request: mocks.request })),
}));
vi.mock("../../lib/siesa-tenant", () => ({ resolverCiaSiesa: mocks.resolverCia }));
vi.mock("./pedidos-estado-unoee.service", () => ({ leerLineasPdv: mocks.leerLineasPdv }));

import { SiesaConsultaError, SiesaNoConfiguradoError } from "./pedidos-compromiso.service";
import {
  agruparRemisiones,
  formatearNumeroDocumentoSiesa,
  obtenerDespachoPedido,
  resumirDespacho,
  type FilaRemisionSiesa,
} from "./pedidos-despacho.service";

const fila = (over: Partial<FilaRemisionSiesa> = {}): FilaRemisionSiesa => ({
  remisionRowId: 804741,
  fecha: new Date("2026-12-03"),
  facturaRowId: 804748,
  lineaRowId: 161692,
  referencia: " REF-1 ",
  descripcion: "Producto",
  cantidad: 200,
  remTipo: "REM ",
  remPrefijo: "    ",
  remConsec: 67762,
  remEstado: 1,
  facTipo: "FVE",
  facPrefijo: "    ",
  facConsec: 33668,
  facFecha: new Date("2026-12-03T00:00:00.000Z"),
  facAprobacion: new Date("2026-12-03T09:51:55.303Z"),
  ...over,
});

describe("formatearNumeroDocumentoSiesa", () => {
  it("tipo-consecutivo, con o sin prefijo", () => {
    expect(formatearNumeroDocumentoSiesa("REM ", "    ", 67762)).toBe("REM-67762");
    expect(formatearNumeroDocumentoSiesa("FVE", "FE", 1234)).toBe("FVE-FE-1234");
  });
  it("sin consecutivo no inventa un número", () => {
    expect(formatearNumeroDocumentoSiesa("REM", null, null)).toBeNull();
  });
});

describe("resumirDespacho", () => {
  it("sin nada remisionado", () => {
    expect(resumirDespacho([{ cantidad: 10, cantidadRemisionada: 0 }])).toEqual({
      cantidadPedida: 10,
      cantidadRemisionada: 0,
      cantidadPendiente: 10,
      estado: "Sin remisionar",
    });
  });
  it("parcial: suma las líneas y deja el pendiente", () => {
    const r = resumirDespacho([
      { cantidad: 10, cantidadRemisionada: 10 },
      { cantidad: 10, cantidadRemisionada: 4 },
    ]);
    expect(r).toMatchObject({
      cantidadPedida: 20,
      cantidadRemisionada: 14,
      cantidadPendiente: 6,
      estado: "Parcialmente remisionado",
    });
  });
  it("completo: todo lo pedido remisionado", () => {
    expect(resumirDespacho([{ cantidad: 200, cantidadRemisionada: 200 }])).toMatchObject({
      cantidadPendiente: 0,
      estado: "Remisionado completo",
    });
  });
  it("lo remisionado de más no deja pendiente negativo", () => {
    expect(resumirDespacho([{ cantidad: 5, cantidadRemisionada: 7 }]).cantidadPendiente).toBe(0);
  });
});

describe("agruparRemisiones", () => {
  it("agrupa las líneas por remisión y toma el número, la fecha y la factura", () => {
    const [r] = agruparRemisiones([
      fila(),
      fila({ lineaRowId: 161693, cantidad: 50, referencia: null, descripcion: null }),
    ]);
    expect(r).toMatchObject({
      remisionRowId: 804741,
      numero: "REM-67762",
      anulada: false,
      cantidadTotal: 250,
      factura: { rowId: 804748, numero: "FVE-33668" },
    });
    expect(r.lineas).toEqual([
      { lineaRowId: 161692, referencia: "REF-1", descripcion: "Producto", cantidad: 200 },
      { lineaRowId: 161693, referencia: null, descripcion: null, cantidad: 50 },
    ]);
  });

  it("la factura trae su día de emisión y la hora de aprobación", () => {
    const [r] = agruparRemisiones([fila()]);
    expect(r.factura).toMatchObject({
      rowId: 804748,
      numero: "FVE-33668",
      fechaEmision: new Date("2026-12-03T00:00:00.000Z"),
      horaEmision: new Date("2026-12-03T09:51:55.303Z"),
    });
  });

  it("una remisión sin factura queda con factura null", () => {
    const [r] = agruparRemisiones([fila({ facturaRowId: null, facTipo: null, facConsec: null })]);
    expect(r.factura).toBeNull();
  });

  it("estado de documento 2 = anulada", () => {
    const [r] = agruparRemisiones([fila({ remEstado: 2 })]);
    expect(r.anulada).toBe(true);
  });

  it("ordena las remisiones por fecha", () => {
    const r = agruparRemisiones([
      fila({ remisionRowId: 2, fecha: new Date("2026-12-03") }),
      fila({ remisionRowId: 1, fecha: new Date("2026-12-01") }),
    ]);
    expect(r.map((x) => x.remisionRowId)).toEqual([1, 2]);
  });
});

describe("obtenerDespachoPedido", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolverCia.mockResolvedValue(7);
    const req = { input: mocks.input, query: mocks.query };
    mocks.input.mockReturnValue(req);
    mocks.request.mockReturnValue(req);
    mocks.pedidoFindFirst.mockResolvedValue({ id: "p1", erpRowId: 128083 });
    mocks.leerLineasPdv.mockResolvedValue([
      { item: { cantidad: 200, cantidadRemisionada: 200 }, impuesto: 0, valorNeto: 0 },
    ]);
    mocks.query.mockResolvedValue({ recordset: [fila()] });
  });

  it("el pedido se busca por id y tenant; si no existe -> null y no toca Siesa", async () => {
    mocks.pedidoFindFirst.mockResolvedValue(null);
    expect(await obtenerDespachoPedido("tenant-1", "p1")).toBeNull();
    expect(mocks.pedidoFindFirst.mock.calls[0][0].where).toEqual({
      id: "p1",
      tenantId: "tenant-1",
    });
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it("sin vínculo ERP: no consulta Siesa", async () => {
    mocks.pedidoFindFirst.mockResolvedValue({ id: "p1", erpRowId: null });
    const r = await obtenerDespachoPedido("tenant-1", "p1");
    expect(r).toMatchObject({ vinculado: false, encontradoEnSiesa: false, remisiones: [] });
    expect(mocks.resolverCia).not.toHaveBeenCalled();
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it("la compañía sale del tenant y el PDV por su rowid; devuelve resumen y remisiones", async () => {
    const r = await obtenerDespachoPedido("tenant-1", "p1");
    expect(mocks.resolverCia).toHaveBeenCalledWith("tenant-1");
    expect(mocks.leerLineasPdv).toHaveBeenCalledWith(7, 128083);
    expect(mocks.input).toHaveBeenCalledWith("ciaId", 7);
    expect(mocks.input).toHaveBeenCalledWith("pdvRowId", 128083);
    expect(mocks.query.mock.calls[0][0]).toMatch(/f430_id_tipo_docto = 'PDV'/);
    expect(r).toMatchObject({
      vinculado: true,
      encontradoEnSiesa: true,
      resumen: { estado: "Remisionado completo", cantidadPendiente: 0 },
    });
    expect(r!.remisiones).toHaveLength(1);
    expect(r!.remisiones[0].numero).toBe("REM-67762");
  });

  it("PDV que Siesa no devuelve -> encontradoEnSiesa=false y no consulta remisiones", async () => {
    mocks.leerLineasPdv.mockResolvedValue([]);
    const r = await obtenerDespachoPedido("tenant-1", "p1");
    expect(r).toMatchObject({ vinculado: true, encontradoEnSiesa: false, resumen: null });
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("tenant sin siesaCiaId -> SiesaNoConfiguradoError", async () => {
    mocks.resolverCia.mockResolvedValue(null);
    await expect(obtenerDespachoPedido("tenant-1", "p1")).rejects.toBeInstanceOf(
      SiesaNoConfiguradoError,
    );
  });

  it("un fallo de Siesa se traduce a SiesaConsultaError", async () => {
    mocks.query.mockRejectedValue(new Error("timeout"));
    await expect(obtenerDespachoPedido("tenant-1", "p1")).rejects.toBeInstanceOf(
      SiesaConsultaError,
    );
  });
});
