import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  loteFindFirst: vi.fn(),
  loteFindMany: vi.fn(),
  loteUpdateMany: vi.fn(),
  anuladasFind: vi.fn(),
  auditoriaCreate: vi.fn(),
  cia: vi.fn(),
  leerDoc: vi.fn(),
  listarDocs: vi.fn(),
  bloquear: vi.fn(),
  datos: vi.fn(),
  proveedorFirst: vi.fn(),
  subpartidaMany: vi.fn(),
  costeo: vi.fn(),
}));

vi.mock("../../config/prisma", () => {
  const tx = {
    loteImportacion: {
      updateMany: m.loteUpdateMany,
      findFirst: m.loteFindFirst,
      findMany: m.anuladasFind,
    },
    auditoria: { create: m.auditoriaCreate },
  };
  return {
    prisma: {
      loteImportacion: { findFirst: m.loteFindFirst, findMany: m.loteFindMany },
      proveedor: { findFirst: m.proveedorFirst },
      clasificacionArancelariaMatriz: { findMany: m.subpartidaMany },
      $transaction: (fn: (t: unknown) => unknown) => fn(tx),
    },
  };
});
vi.mock("../../lib/siesa-tenant", () => ({ resolverCiaSiesa: m.cia }));
vi.mock("../integraciones-siesa/siesa-importaciones.service", () => ({
  leerDocumentoImportacionSiesa: m.leerDoc,
  listarDocumentosImportacionSiesa: m.listarDocs,
  leerDatosOrdenImportacionSiesa: m.datos,
}));
vi.mock("./importaciones-siesa-costeo.service", () => ({
  compararCosteoLoteConSiesa: m.costeo,
}));
vi.mock("./importaciones-bandeja-vinculo", () => ({ bloquearOrdenVigente: m.bloquear }));

import {
  desvincularLoteSiesa,
  listarCandidatosSiesaLote,
  obtenerCosteoSiesaLote,
  obtenerDocumentoSiesa,
  obtenerEstadoSiesaLote,
  vincularLoteSiesa,
} from "./importaciones-siesa.controller";

function crearRes() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(c: number) {
      res.statusCode = c;
      return res;
    },
    json(p: unknown) {
      res.body = p;
      return res;
    },
    send() {
      return res;
    },
  };
  return res;
}
const req = (body: unknown = {}) =>
  ({ params: { id: "l1" }, body, user: { id: "u1", tenantId: "t1" } }) as never;

const LOTE = {
  id: "l1",
  ordenCompraId: "o1",
  fechaEmbarque: new Date("2026-11-01"),
  createdAt: new Date("2026-10-20"),
  siesaImportDoctoRowId: null,
  ordenCompra: {
    items: [{ id: "i1", descripcion: "PEBDL", itemRowId: 10, siesaCiaId: 1, cantidad: 1000 }],
  },
  asignacionesEmbarque: [],
};
const DOC = {
  rowId: 496,
  numero: "IMP-413",
  referenciaImportacion: "1629",
  fecha: "2026-11-30",
  fechaEmbarque: "2026-11-01",
  fechaArribo: "2026-11-28",
  estado: "COSTOS_PROCESADOS",
  lineas: [
    {
      movtoRowId: 1,
      itemRowId: 10,
      referencia: "OL100SA",
      descripcion: "PEBDL",
      cantidadImportada: 1000,
      cantidadFacturada: 0,
      cantidadNacionalizada: 0,
      cantidadEntrada: 0,
      ordenCompra: "CIR-1629",
    },
  ],
};

describe("integración de importaciones con Siesa (solo lectura)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    m.loteFindFirst.mockResolvedValue(LOTE);
    m.loteFindMany.mockResolvedValue([]);
    m.anuladasFind.mockResolvedValue([]);
    m.loteUpdateMany.mockResolvedValue({ count: 1 });
    m.cia.mockResolvedValue(1);
    m.leerDoc.mockResolvedValue(DOC);
    m.listarDocs.mockResolvedValue([DOC]);
    m.bloquear.mockResolvedValue(true);
  });

  it("el lote se busca SIEMPRE por { id, tenantId } del token: otro tenant recibe 404", async () => {
    m.loteFindFirst.mockResolvedValue(null);
    const res = crearRes();
    await obtenerEstadoSiesaLote(req(), res as never);
    expect(res.statusCode).toBe(404);
    expect(m.loteFindFirst.mock.calls[0][0].where).toMatchObject({ id: "l1", tenantId: "t1" });
    expect(m.cia).not.toHaveBeenCalled();
  });

  it("sin compañía Siesa responde disponible:false sin consultar Siesa", async () => {
    m.cia.mockResolvedValue(null);
    const res = crearRes();
    await obtenerEstadoSiesaLote(req(), res as never);
    expect((res.body as { disponible: boolean }).disponible).toBe(false);
    expect(m.leerDoc).not.toHaveBeenCalled();
  });

  it("embarque sin vínculo -> vinculado:false", async () => {
    const res = crearRes();
    await obtenerEstadoSiesaLote(req(), res as never);
    expect(res.body).toEqual({ disponible: true, vinculado: false });
  });

  it("embarque vinculado -> documento y comparación; si Siesa falla, disponible:false", async () => {
    m.loteFindFirst.mockResolvedValue({ ...LOTE, siesaImportDoctoRowId: 496 });
    const ok = crearRes();
    await obtenerEstadoSiesaLote(req(), ok as never);
    const body = ok.body as {
      vinculado: boolean;
      documento: { numero: string };
      comparacion: unknown;
    };
    expect(body.documento.numero).toBe("IMP-413");
    expect(body.comparacion).toBeDefined();
    expect(m.leerDoc).toHaveBeenCalledWith(1, 496);

    m.leerDoc.mockRejectedValue(new Error("ECONNREFUSED host-secreto"));
    const fallo = crearRes();
    await obtenerEstadoSiesaLote(req(), fallo as never);
    expect(JSON.stringify(fallo.body)).not.toContain("host-secreto");
    expect((fallo.body as { disponible: boolean }).disponible).toBe(false);
  });

  it("candidatos excluye documentos ya vinculados a otro embarque", async () => {
    m.loteFindMany.mockResolvedValue([{ siesaImportDoctoRowId: 496 }]);
    const res = crearRes();
    await listarCandidatosSiesaLote(req(), res as never);
    expect((res.body as { candidatos: unknown[] }).candidatos).toEqual([]);

    m.loteFindMany.mockResolvedValue([]);
    const res2 = crearRes();
    await listarCandidatosSiesaLote(req(), res2 as never);
    expect((res2.body as { candidatos: { numero: string }[] }).candidatos[0].numero).toBe(
      "IMP-413",
    );
  });

  it("vincular: reclamo condicional + auditoría en la misma transacción", async () => {
    const res = crearRes();
    await vincularLoteSiesa(req({ documentoRowId: 496 }), res as never);
    expect(res.statusCode).toBe(204);
    const where = m.loteUpdateMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ id: "l1", tenantId: "t1" });
    expect(where.OR).toEqual([{ siesaImportDoctoRowId: null }, { siesaImportDoctoRowId: 496 }]);
    expect(m.auditoriaCreate).toHaveBeenCalledTimes(1);
    expect(m.auditoriaCreate.mock.calls[0][0].data).toMatchObject({
      tenantId: "t1",
      usuarioId: "u1",
      accion: "IMPORTACION_LOTE_VINCULADO_SIESA",
    });
  });

  it("vincular el mismo documento otra vez es idempotente: no duplica la auditoría", async () => {
    m.loteFindFirst.mockResolvedValue({ ...LOTE, siesaImportDoctoRowId: 496 });
    await vincularLoteSiesa(req({ documentoRowId: 496 }), crearRes() as never);
    expect(m.auditoriaCreate).not.toHaveBeenCalled();
  });

  it("vincular rechaza: documento inexistente (404), anulado (409), sin ítems de la orden (409), lote con otro documento (409)", async () => {
    m.leerDoc.mockResolvedValue(null);
    const a = crearRes();
    await vincularLoteSiesa(req({ documentoRowId: 1 }), a as never);
    expect(a.statusCode).toBe(404);

    m.leerDoc.mockResolvedValue({ ...DOC, estado: "ANULADO" });
    const b = crearRes();
    await vincularLoteSiesa(req({ documentoRowId: 1 }), b as never);
    expect(b.statusCode).toBe(409);

    m.leerDoc.mockResolvedValue({ ...DOC, lineas: [{ ...DOC.lineas[0], itemRowId: 999 }] });
    const c = crearRes();
    await vincularLoteSiesa(req({ documentoRowId: 1 }), c as never);
    expect(c.statusCode).toBe(409);

    m.leerDoc.mockResolvedValue(DOC);
    m.loteUpdateMany.mockResolvedValue({ count: 0 });
    const d = crearRes();
    await vincularLoteSiesa(req({ documentoRowId: 496 }), d as never);
    expect(d.statusCode).toBe(409);
    expect(m.auditoriaCreate).not.toHaveBeenCalled();
  });

  it("vincular: un documento ya tomado por otro embarque (P2002) responde 409", async () => {
    const { Prisma } = await import("@prisma/client");
    m.loteUpdateMany.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "5" }),
    );
    const res = crearRes();
    await vincularLoteSiesa(req({ documentoRowId: 496 }), res as never);
    expect(res.statusCode).toBe(409);
  });

  it("vincular un documento que quedó en una orden eliminada: lo libera, lo audita y vincula", async () => {
    m.anuladasFind.mockResolvedValue([{ id: "viejo", siesaImportDoctoRowId: 496 }]);
    const res = crearRes();
    await vincularLoteSiesa(req({ documentoRowId: 496 }), res as never);
    expect(res.statusCode).toBe(204);
    expect(m.anuladasFind.mock.calls[0][0].where).toMatchObject({
      tenantId: "t1",
      siesaImportDoctoRowId: 496,
      ordenCompra: { tenantId: "t1", OR: [{ eliminado: true }, { estado: "Anulada" }] },
    });
    expect(m.loteUpdateMany.mock.calls[0][0]).toEqual({
      where: { id: "viejo", tenantId: "t1" },
      data: { siesaImportDoctoRowId: null },
    });
    expect(m.auditoriaCreate.mock.calls.map((c) => c[0].data.accion)).toEqual([
      "IMPORTACION_LOTE_DESVINCULADO_SIESA",
      "IMPORTACION_LOTE_VINCULADO_SIESA",
    ]);
  });

  it("las órdenes eliminadas no ocupan documentos de Siesa en las consultas", async () => {
    await listarCandidatosSiesaLote(req(), crearRes() as never);
    expect(m.loteFindMany.mock.calls[0][0].where.ordenCompra).toEqual({ eliminado: false });
  });

  it("desvincular audita y solo toca el lote del tenant", async () => {
    m.loteFindFirst.mockResolvedValue({ id: "l1", siesaImportDoctoRowId: 496 });
    const res = crearRes();
    await desvincularLoteSiesa(req(), res as never);
    expect(m.loteUpdateMany.mock.calls[0][0].where).toMatchObject({ id: "l1", tenantId: "t1" });
    expect(m.auditoriaCreate.mock.calls[0][0].data.accion).toBe(
      "IMPORTACION_LOTE_DESVINCULADO_SIESA",
    );
  });
});

type SugerenciaTest = {
  proveedor: { id: string | null; nombre: string };
  paisOrigen: string;
  moneda: string;
  lineas: { subpartidaArancelariaId: string | null }[];
};

describe("obtenerDocumentoSiesa (prellenado de nueva orden)", () => {
  const reqDoc = (rowId = "496") =>
    ({ params: { rowId }, user: { id: "u1", tenantId: "t1" } }) as never;

  beforeEach(() => {
    vi.clearAllMocks();
    m.cia.mockResolvedValue(1);
    m.leerDoc.mockResolvedValue({ ...DOC, estado: "APROBADO" });
    m.loteFindFirst.mockResolvedValue(null);
    m.subpartidaMany.mockResolvedValue([{ id: "sp1", subpartida: "3901400000" }]);
    m.datos.mockResolvedValue({
      incoterm: "CFR",
      origen: "USA",
      destino: "BUENAVENTURA",
      via: "MARITIMA",
      notas: "BL X",
      fechaOrden: "2026-11-30",
      moneda: "USD",
      tasaLocal: 3500,
      condicionPago: "120",
      proveedor: { terceroRowId: 25829, nit: "1", nombre: "LATIN" },
      lineas: [
        {
          movtoRowId: 787,
          unidad: "KG",
          precioUnitario: 1.039,
          posicionArancelaria: "3901.40.00.00",
        },
      ],
    });
  });

  it("cruza proveedor por siesaTerceroRowId del tenant, país y subpartida", async () => {
    m.proveedorFirst.mockResolvedValue({ id: "p1", nombre: "LATIN", paisOrigen: null });
    const res = crearRes();
    await obtenerDocumentoSiesa(reqDoc(), res as never);
    expect(m.proveedorFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: "t1", siesaTerceroRowId: 25829 } }),
    );
    const b = res.body as { sugerencia: SugerenciaTest };
    expect(b.sugerencia.proveedor).toEqual({ id: "p1", nombre: "LATIN" });
    expect(b.sugerencia.paisOrigen).toBe("Estados Unidos");
    expect(b.sugerencia.moneda).toBe("USD");
    expect(b.sugerencia.lineas[0].subpartidaArancelariaId).toBe("sp1");
  });

  it("proveedor sin cruce: devuelve nombre sin id (no catalogado)", async () => {
    m.proveedorFirst.mockResolvedValue(null);
    const res = crearRes();
    await obtenerDocumentoSiesa(reqDoc(), res as never);
    const b = res.body as { sugerencia: SugerenciaTest };
    expect(b.sugerencia.proveedor.id).toBeNull();
    expect(b.sugerencia.proveedor.nombre).toBe("LATIN");
  });

  it("rechaza anulados, no encontrados e ids inválidos", async () => {
    m.leerDoc.mockResolvedValue({ ...DOC, estado: "ANULADO" });
    const a = crearRes();
    await obtenerDocumentoSiesa(reqDoc(), a as never);
    expect(a.statusCode).toBe(409);
    m.leerDoc.mockResolvedValue(null);
    const n = crearRes();
    await obtenerDocumentoSiesa(reqDoc(), n as never);
    expect(n.statusCode).toBe(404);
    const i = crearRes();
    await obtenerDocumentoSiesa(reqDoc("abc"), i as never);
    expect(i.statusCode).toBe(400);
  });

  it("si fallan los datos comerciales, devuelve el documento sin sugerencia", async () => {
    m.datos.mockRejectedValue(new Error("x"));
    const res = crearRes();
    await obtenerDocumentoSiesa(reqDoc(), res as never);
    expect(res.statusCode).toBe(200);
    expect((res.body as { sugerencia: unknown }).sugerencia).toBeNull();
  });
});

describe("obtenerCosteoSiesaLote", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.cia.mockResolvedValue(1);
  });

  it("busca el lote por tenant y responde 404 si no es del tenant", async () => {
    m.loteFindFirst.mockResolvedValue(null);
    const res = crearRes();
    await obtenerCosteoSiesaLote(req(), res as never);
    expect(res.statusCode).toBe(404);
    expect(m.loteFindFirst.mock.calls[0][0].where).toMatchObject({ id: "l1", tenantId: "t1" });
    expect(m.costeo).not.toHaveBeenCalled();
  });

  it("sin vínculo no consulta Siesa", async () => {
    m.loteFindFirst.mockResolvedValue({ ...LOTE, siesaImportDoctoRowId: null });
    const res = crearRes();
    await obtenerCosteoSiesaLote(req(), res as never);
    expect(res.body).toEqual({ disponible: true, vinculado: false });
    expect(m.costeo).not.toHaveBeenCalled();
  });

  it("vinculado compara con la compañía del tenant; si Siesa falla responde no disponible", async () => {
    m.loteFindFirst.mockResolvedValue({ ...LOTE, id: "l1", siesaImportDoctoRowId: 496 });
    m.costeo.mockResolvedValue({ cifUsdSiesa: 1, conceptosSiesa: [], comparacion: { filas: [] } });
    const ok = crearRes();
    await obtenerCosteoSiesaLote(req(), ok as never);
    expect(m.costeo).toHaveBeenCalledWith("t1", 1, "l1", 496);
    expect(ok.body).toMatchObject({ disponible: true, vinculado: true });
    m.costeo.mockRejectedValue(new Error("down"));
    const mal = crearRes();
    await obtenerCosteoSiesaLote(req(), mal as never);
    expect(mal.body).toMatchObject({ disponible: false });
  });
});
