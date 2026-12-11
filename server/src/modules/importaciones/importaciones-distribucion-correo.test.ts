import fs from "fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalisisDocumento } from "../../integrations/document-extraction/analizador-documentos-importacion";
import type { AdjuntoCandidato } from "./importaciones-documentacion-gmail";

const m = vi.hoisted(() => ({
  base: "",
  fn: {} as Record<string, ReturnType<typeof import("vitest").vi.fn>>,
  enTransaccion: false,
}));

vi.mock("../../middleware/upload.middleware", async () => {
  const nodeFs = await import("fs");
  const nodeOs = await import("os");
  const nodePath = await import("path");
  m.base = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), "distribucion-"));
  return {
    UPLOADS_DIR_EXPEDIENTES: nodePath.join(m.base, "exp"),
    UPLOADS_DIR_LOTES_IMPORTACION: nodePath.join(m.base, "lotes"),
  };
});

vi.mock("./importaciones-uploads", async () => {
  const nodePath = await import("path");
  return { UPLOADS_DIR_PAGOS_IMPORTACION: nodePath.join(m.base, "pagos") };
});

vi.mock("../../config/prisma", () => {
  const f = (name: string) => (m.fn[name] = vi.fn());
  const prisma: Record<string, unknown> = {
    ordenCompraIntl: { findFirst: f("ordenFind") },
    loteImportacion: {
      findFirst: f("loteFindOne"),
      findMany: f("lotesFind"),
      updateMany: f("loteUpdate"),
    },
    ordenCompraIntlDocumento: { findMany: f("ledgerFind"), updateMany: f("ledgerUpdate") },
    expedienteAduanero: {
      findUnique: f("expFind"),
      updateMany: f("expUpdate"),
      create: f("expCreate"),
    },
    loteImportacionDocumento: { findFirst: f("ldFind"), create: f("ldCreate") },
    loteImportacionHito: { create: f("hitoCreate"), findMany: f("hitoFindMany") },
    contenedorLote: { create: f("contCreate") },
    importacionPago: {
      findMany: f("pagoFind"),
      updateMany: f("pagoUpdate"),
      create: f("pagoCreate"),
    },
    importacionHistorial: { create: f("historial") },
    auditoria: { create: f("auditoria") },
    importacionNovedad: { findFirst: f("novedadFind"), create: f("novedadCreate") },
  };
  prisma.$transaction = async (arg: unknown) => {
    m.enTransaccion = true;
    try {
      return await (typeof arg === "function"
        ? (arg as (t: unknown) => unknown)(prisma)
        : Promise.all(arg as unknown[]));
    } finally {
      m.enTransaccion = false;
    }
  };
  return { prisma };
});

import {
  distribuirDocumentosDeCorreo,
  loteDelDocumento,
} from "./importaciones-distribucion-correo";

const T = "t-1";
const O = "o-1";
const ambos = { transito: true, pagos: true };
const HASH = "h".repeat(64);

function cand(
  clasificacion: AnalisisDocumento["clasificacion"],
  datos: Record<string, string>,
  extra: Partial<AnalisisDocumento> = {},
  hash = HASH,
): AdjuntoCandidato {
  return {
    mensajeId: "<m@x>",
    remitente: "a@b.test",
    asunto: "BL",
    fecha: "2026-12-05T10:00:00.000Z",
    nombre: "doc.pdf",
    mime: "application/pdf",
    contenido: Buffer.from("%PDF-1.4 x"),
    sha256: hash,
    analisis: { clasificacion, datos, hallazgos: [], legible: true, ...extra },
  };
}
const lote = (extra = {}) => ({
  id: "l-1",
  blAwb: "100GX21391",
  fechaEmbarque: null,
  fechaLlegadaEstimada: null,
  hitos: [] as Array<{ tipo: string; fecha: Date }>,
  ...extra,
});
const correr = (c: AdjuntoCandidato, capacidades = ambos) =>
  distribuirDocumentosDeCorreo({
    tenantId: T,
    ordenId: O,
    actorId: "u-1",
    actorNombre: "Juan",
    candidatos: [c],
    capacidades,
  });

beforeEach(() => {
  for (const k of Object.keys(m.fn)) m.fn[k].mockReset();
  m.fn.ordenFind.mockResolvedValue({ id: O, estado: "Confirmada" });
  m.fn.lotesFind.mockResolvedValue([lote()]);
  m.fn.ledgerFind.mockResolvedValue([
    { id: "d-1", hashSha256: HASH, datosExtraidos: JSON.stringify({ clasificacion: "x" }) },
  ]);
  m.fn.expFind.mockResolvedValue(null);
  m.fn.ldFind.mockResolvedValue(null);
  m.fn.loteUpdate.mockResolvedValue({ count: 1 });
  m.fn.loteFindOne.mockResolvedValue({ estado: "En tránsito" });
  m.fn.hitoFindMany.mockResolvedValue([]);
  m.fn.expUpdate.mockResolvedValue({ count: 1 });
  m.fn.pagoUpdate.mockResolvedValue({ count: 1 });
  m.fn.pagoFind.mockResolvedValue([]);
  m.fn.ledgerUpdate.mockResolvedValue({ count: 1 });
});
afterAll(() => fs.rmSync(m.base, { recursive: true, force: true }));

describe("loteDelDocumento", () => {
  it("elige el embarque por BL, o el único de la orden; si hay varios sin BL no adivina", () => {
    const a = lote({ id: "a", blAwb: "AAA-111" });
    const b = lote({ id: "b", blAwb: "BBB222" });
    expect(
      loteDelDocumento(
        {
          clasificacion: "Certificado de fletes",
          datos: { BL: "bbb 222" },
          hallazgos: [],
          legible: true,
        },
        [a, b],
      )?.id,
    ).toBe("b");
    expect(
      loteDelDocumento(
        { clasificacion: "Nota de cobro naviera", datos: {}, hallazgos: [], legible: true },
        [a],
      )?.id,
    ).toBe("a");
    expect(
      loteDelDocumento(
        { clasificacion: "Nota de cobro naviera", datos: {}, hallazgos: [], legible: true },
        [a, b],
      ),
    ).toBeNull();
  });
});

describe("DIM y factura comercial → expediente aduanero", () => {
  const dim = () =>
    cand("Declaración de importación", {
      "Documento de transporte (BL)": "100GX21391",
      "Número de aceptación": "123456789",
      "Fecha de aceptación": "2026-12-04",
    });

  it("crea el expediente con el archivo, número y fecha de la DIM, con historial y auditoría", async () => {
    const r = await correr(dim());
    expect(m.fn.expCreate.mock.calls[0][0].data).toMatchObject({
      tenantId: T,
      loteId: "l-1",
      numeroDIM: "123456789",
      dimMime: "application/pdf",
    });
    expect(m.fn.expCreate.mock.calls[0][0].data.fechaDIM.toISOString()).toBe(
      "2026-12-04T00:00:00.000Z",
    );
    expect(m.fn.auditoria.mock.calls[0][0].data.accion).toBe("IMPORTACION_EXPEDIENTE_DESDE_CORREO");
    expect(r.movimientos[0].destino).toContain("Expediente aduanero");
    // El registro del documento queda marcado: no se vuelve a distribuir.
    expect(
      JSON.parse(m.fn.ledgerUpdate.mock.calls[0][0].data.datosExtraidos).destinos,
    ).toHaveLength(1);
  });

  it("con constancia de levante lo registra en el expediente (fechaLevante) si estaba vacío", async () => {
    await correr(
      cand("Declaración de importación", {
        "Documento de transporte (BL)": "100GX21391",
        "Número de aceptación": "123456789",
        "Fecha de aceptación": "2026-12-09",
        "Fecha de levante": "2026-12-09",
      }),
    );
    expect(m.fn.expCreate.mock.calls[0][0].data.fechaLevante.toISOString()).toBe(
      "2026-12-09T00:00:00.000Z",
    );
  });

  it("no pisa una fecha de levante que ya tiene el expediente", async () => {
    m.fn.expFind.mockResolvedValue({
      id: "e-1",
      tenantId: T,
      dimRuta: "l-1/x.pdf",
      numeroDIM: "123456789",
      fechaDIM: new Date("2026-12-09"),
      fechaLevante: new Date("2026-12-08"),
    });
    await correr(
      cand("Declaración de importación", {
        "Documento de transporte (BL)": "100GX21391",
        "Fecha de levante": "2026-12-09",
      }),
    );
    expect(m.fn.expUpdate).not.toHaveBeenCalled();
  });

  it("no reemplaza un DIM ya cargado: solo completa número/fecha vacíos", async () => {
    m.fn.expFind.mockResolvedValue({
      id: "e-1",
      tenantId: T,
      dimRuta: "l-1/x.pdf",
      numeroDIM: null,
      fechaDIM: null,
    });
    await correr(dim());
    const data = m.fn.expUpdate.mock.calls[0][0].data;
    expect(data.numeroDIM).toBe("123456789");
    expect(data.dimRuta).toBeUndefined();
  });

  it("con todo ya cargado no toca nada y lo informa como pendiente", async () => {
    m.fn.expFind.mockResolvedValue({
      id: "e-1",
      tenantId: T,
      dimRuta: "x",
      numeroDIM: "1",
      fechaDIM: new Date(),
    });
    const r = await correr(dim());
    expect(m.fn.expUpdate).not.toHaveBeenCalled();
    expect(r.pendientes[0].motivo).toMatch(/ya tenía/);
    expect(m.fn.ledgerUpdate).not.toHaveBeenCalled();
  });

  it("sin permiso de tránsito no mueve nada", async () => {
    const r = await correr(dim(), { transito: false, pagos: true });
    expect(m.fn.expCreate).not.toHaveBeenCalled();
    expect(r.pendientes[0].motivo).toMatch(/permiso/);
  });

  it("un documento ya distribuido antes no se vuelve a procesar", async () => {
    m.fn.ledgerFind.mockResolvedValue([
      { id: "d-1", hashSha256: HASH, datosExtraidos: JSON.stringify({ destinos: ["ya"] }) },
    ]);
    const r = await correr(dim());
    expect(m.fn.expCreate).not.toHaveBeenCalled();
    expect(r.movimientos).toEqual([]);
  });
});

describe("certificado de fletes → documentos del embarque, hito y ETA", () => {
  const cert = () =>
    cand("Certificado de fletes", {
      BL: "100GX21391",
      "Arribo estimado": "2026-12-07",
      "Arribo real": "2026-12-06",
    });

  it("adjunta al embarque, registra la llegada a puerto con origen Documento de correo y completa la ETA vacía", async () => {
    const r = await correr(cert());
    expect(m.fn.ldCreate.mock.calls[0][0].data).toMatchObject({
      tenantId: T,
      loteId: "l-1",
      tipo: "Certificado de fletes",
    });
    expect(m.fn.hitoCreate.mock.calls[0][0].data).toMatchObject({
      tipo: "LLEGADA_PUERTO",
      origen: "Documento de correo",
      tenantId: T,
    });
    expect(m.fn.loteUpdate.mock.calls[0][0]).toMatchObject({
      where: { id: "l-1", tenantId: T, fechaLlegadaEstimada: null },
    });
    expect(r.estados.join(" ")).toMatch(/Llegada a puerto \(real\): 2026-12-06/);
    expect(r.estados.join(" ")).toMatch(/ETA oficial: 2026-12-07/);
  });

  it("no pisa un hito ni una ETA que ya existen", async () => {
    m.fn.lotesFind.mockResolvedValue([
      lote({
        fechaLlegadaEstimada: new Date("2026-12-20"),
        hitos: [{ tipo: "LLEGADA_PUERTO", fecha: new Date("2026-12-05") }],
      }),
    ]);
    const r = await correr(cert());
    expect(m.fn.hitoCreate).not.toHaveBeenCalled();
    expect(m.fn.loteUpdate).not.toHaveBeenCalled();
    expect(r.estados).toEqual([]);
  });

  it("respeta la cronología de hitos (llegada anterior al embarque real no se registra)", async () => {
    m.fn.lotesFind.mockResolvedValue([
      lote({ hitos: [{ tipo: "EMBARQUE_REAL", fecha: new Date("2026-12-08T00:00:00Z") }] }),
    ]);
    await correr(cert());
    expect(m.fn.hitoCreate).not.toHaveBeenCalled();
  });

  it("sin permiso de tránsito no escribe hitos ni fechas", async () => {
    await correr(cert(), { transito: false, pagos: true });
    expect(m.fn.hitoCreate).not.toHaveBeenCalled();
    expect(m.fn.loteUpdate).not.toHaveBeenCalled();
  });

  it("varios embarques sin BL que coincida: no se asigna a ninguno", async () => {
    m.fn.lotesFind.mockResolvedValue([
      lote({ id: "a", blAwb: "AAA111" }),
      lote({ id: "b", blAwb: "BBB222" }),
    ]);
    const r = await correr(cert());
    expect(m.fn.ldCreate).not.toHaveBeenCalled();
    expect(r.pendientes[0].motivo).toMatch(/embarque/);
  });
});

describe("comprobante de pago → Pagos", () => {
  const pago = (valor = 48400000) =>
    cand(
      "Comprobante de pago",
      {},
      {
        pago: {
          valor,
          moneda: "COP",
          fecha: "2026-12-04",
          destinatario: "Agencia Ejemplo Ag",
          referencia: null,
        },
      },
    );

  it("crea el pago ya Pagado con el comprobante, historial y auditoría", async () => {
    const r = await correr(pago());
    const data = m.fn.pagoCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      tenantId: T,
      ordenCompraId: O,
      concepto: "Pago a Agencia Ejemplo Ag",
      valor: 48400000,
      moneda: "COP",
      estado: "Pagado",
      comprobanteMime: "application/pdf",
    });
    expect(data.fechaPago.toISOString()).toBe("2026-12-04T00:00:00.000Z");
    expect(m.fn.historial.mock.calls[0][0].data).toMatchObject({ etapa: "Pagos" });
    expect(m.fn.auditoria.mock.calls[0][0].data.accion).toBe("IMPORTACION_PAGO_DESDE_CORREO");
    expect(r.movimientos[0].destino).toContain("registrado como Pagado");
  });

  it("marca como Pagada la obligación pendiente del mismo valor en vez de duplicar", async () => {
    m.fn.pagoFind.mockResolvedValue([
      { id: "p-1", estado: "Pendiente", concepto: "Agencia de aduanas", comprobanteRuta: null },
    ]);
    const r = await correr(pago());
    expect(m.fn.pagoCreate).not.toHaveBeenCalled();
    const u = m.fn.pagoUpdate.mock.calls[0][0];
    expect(u.where).toMatchObject({ id: "p-1", tenantId: T, estado: "Pendiente" });
    expect(u.data).toMatchObject({ estado: "Pagado" });
    expect(r.movimientos[0].destino).toContain("marcado como Pagado");
  });

  it("si el pago ya está registrado con comprobante no hace nada nuevo", async () => {
    m.fn.pagoFind.mockResolvedValue([
      { id: "p-1", estado: "Pagado", concepto: "x", comprobanteRuta: "p-1/a.pdf" },
    ]);
    const r = await correr(pago());
    expect(m.fn.pagoCreate).not.toHaveBeenCalled();
    expect(m.fn.pagoUpdate).not.toHaveBeenCalled();
    expect(r.movimientos[0].destino).toContain("ya estaba registrado");
  });

  it("sin permiso de pagos no crea nada; sin valor legible tampoco", async () => {
    const r1 = await correr(pago(), { transito: true, pagos: false });
    expect(m.fn.pagoCreate).not.toHaveBeenCalled();
    expect(r1.pendientes[0].motivo).toMatch(/permiso/);
    const sinValor = cand("Comprobante de pago", {});
    const r2 = await correr(sinValor);
    expect(m.fn.pagoCreate).not.toHaveBeenCalled();
    expect(r2.pendientes[0].motivo).toMatch(/valor legible/);
  });

  it("consulta los pagos solo de la orden y el tenant de la sesión", async () => {
    await correr(pago());
    expect(m.fn.pagoFind.mock.calls[0][0].where).toMatchObject({
      tenantId: T,
      ordenCompraId: O,
      moneda: "COP",
      valor: 48400000,
    });
  });
});

describe("datos del embarque leídos del documento", () => {
  const nota = (datos: Record<string, string> = {}) =>
    cand("Nota de cobro naviera", {
      BL: "100GX21391",
      Contenedores: "FYCU7123098, WHSU0367625, whsu 2896274, XX123",
      ...datos,
    });

  it("registra solo los contenedores válidos que faltan", async () => {
    m.fn.lotesFind.mockResolvedValue([
      lote({ contenedores: [{ numero: "FYCU7123098" }], contenedor: "FYCU7123098" }),
    ]);
    const r = await correr(nota());
    const creados = m.fn.contCreate.mock.calls.map((c) => c[0].data);
    expect(creados).toEqual([
      { loteId: "l-1", numero: "WHSU0367625" },
      { loteId: "l-1", numero: "WHSU2896274" },
    ]);
    expect(
      m.fn.auditoria.mock.calls.some(
        (c) => c[0].data.accion === "IMPORTACION_CONTENEDORES_DESDE_CORREO",
      ),
    ).toBe(true);
    expect(r.estados.join(" ")).toContain("Contenedores registrados: WHSU0367625, WHSU2896274");
  });

  it("es idempotente ante unicidad y no falla si otro proceso lo creó", async () => {
    m.fn.contCreate.mockRejectedValue({ code: "P2002" });
    const r = await correr(nota());
    expect(r.estados.join(" ")).not.toContain("Contenedores registrados");
  });

  it("completa naviera, buque y contenedor solo si están vacíos", async () => {
    await correr(nota({ Naviera: "MSC", Buque: "MSC ANNA" }));
    const campos = m.fn.loteUpdate.mock.calls.map((c) => Object.keys(c[0].data)[0]);
    expect(campos).toEqual(expect.arrayContaining(["naviera", "buqueNombre", "contenedor"]));
    for (const c of m.fn.loteUpdate.mock.calls)
      expect(c[0].where).toMatchObject({ id: "l-1", tenantId: T });
  });

  it("no pisa un dato ya cargado", async () => {
    m.fn.lotesFind.mockResolvedValue([
      lote({ naviera: "Hapag", buqueNombre: "X", contenedor: "AAAA1234567" }),
    ]);
    await correr(nota({ Naviera: "MSC", Buque: "MSC ANNA" }));
    expect(m.fn.loteUpdate).not.toHaveBeenCalled();
  });

  it("sin permiso de tránsito no registra contenedores", async () => {
    await correr(nota(), { transito: false, pagos: true });
    expect(m.fn.contCreate).not.toHaveBeenCalled();
  });
});

describe("estado de tránsito automático", () => {
  it("el hito y el estado del embarque se guardan en la misma transacción", async () => {
    m.fn.hitoFindMany.mockResolvedValue([{ tipo: "LLEGADA_PUERTO" }]);
    const cambiosDeEstado: boolean[] = [];
    m.fn.loteUpdate.mockImplementation(async (args: { data: { estado?: string } }) => {
      if (args.data.estado) cambiosDeEstado.push(m.enTransaccion);
      return { count: 1 };
    });
    await correr(cand("Certificado de fletes", { BL: "100GX21391", "Arribo real": "2026-12-06" }));
    expect(cambiosDeEstado).toEqual([true]);
  });

  it("al registrar la llegada a puerto desde un documento, el embarque pasa a En puerto", async () => {
    m.fn.hitoFindMany.mockResolvedValue([{ tipo: "LLEGADA_PUERTO" }]);
    const r = await correr(
      cand("Certificado de fletes", { BL: "100GX21391", "Arribo real": "2026-12-08" }),
    );
    expect(r.estados.join(" ")).toContain("Estado del embarque: En puerto");
    expect(
      m.fn.loteUpdate.mock.calls.some(
        (c) => c[0].data.estado === "En puerto" && c[0].where.tenantId === T,
      ),
    ).toBe(true);
  });
});

describe("B/L o AWB → archivo del embarque", () => {
  it("el BL se archiva en el embarque con su clasificación, sin crear hitos", async () => {
    await correr(cand("B/L o AWB", { BL: "100GX21391" }));
    expect(m.fn.ldCreate.mock.calls[0][0].data).toMatchObject({
      tenantId: T,
      loteId: "l-1",
      tipo: "B/L o AWB",
    });
    expect(m.fn.hitoCreate).not.toHaveBeenCalled();
  });
});

describe("comodato de contenedor → hito En tránsito hacia Ricol", () => {
  const comodato = (datos: Record<string, string> = {}) =>
    cand(
      "Comodato de contenedor",
      { BL: "100GX21391", Contenedor: "FYCU7123098", "Fecha del comodato": "2026-12-07", ...datos },
      { hallazgos: [{ campo: "bl", valor: "100GX21391", evidencia: null }] },
    );
  const conLevante = (extra = {}) =>
    lote({ expediente: { fechaLevante: new Date("2026-12-09") }, ...extra });

  it("con levante registra el hito con la fecha del documento y origen Documento de correo", async () => {
    m.fn.lotesFind.mockResolvedValue([
      conLevante({ hitos: [{ tipo: "LLEGADA_PUERTO", fecha: new Date("2026-12-06") }] }),
    ]);
    const r = await correr(comodato());
    expect(String(m.fn.hitoCreate.mock.calls[0][0].data.nota)).toBe("Leído de «doc.pdf»");
    expect(m.fn.hitoCreate.mock.calls[0][0].data).toMatchObject({
      tipo: "TRANSITO_HACIA_PLANTA",
      origen: "Documento de correo",
      tenantId: T,
      loteId: "l-1",
    });
    expect(m.fn.hitoCreate.mock.calls[0][0].data.fecha.toISOString().slice(0, 10)).toBe(
      "2026-12-07",
    );
    expect(r.estados.join(" ")).toMatch(/En tránsito hacia Ricol: 2026-12-07/);
  });
  it("sin levante en el expediente no registra el hito", async () => {
    m.fn.lotesFind.mockResolvedValue([lote({ expediente: { fechaLevante: null } })]);
    await correr(comodato());
    expect(m.fn.hitoCreate).not.toHaveBeenCalled();
  });
  it("sin fecha legible en el documento no registra el hito (no inventa la fecha)", async () => {
    m.fn.lotesFind.mockResolvedValue([conLevante()]);
    await correr(comodato({ "Fecha del comodato": "" }));
    expect(m.fn.hitoCreate).not.toHaveBeenCalled();
  });
  it("no pisa un hito existente", async () => {
    m.fn.lotesFind.mockResolvedValue([
      conLevante({ hitos: [{ tipo: "TRANSITO_HACIA_PLANTA", fecha: new Date("2026-12-08") }] }),
    ]);
    await correr(comodato());
    expect(m.fn.hitoCreate).not.toHaveBeenCalled();
  });
  it("no lo registra si la fecha es anterior a la llegada a puerto", async () => {
    m.fn.lotesFind.mockResolvedValue([
      conLevante({ hitos: [{ tipo: "LLEGADA_PUERTO", fecha: new Date("2026-12-10") }] }),
    ]);
    await correr(comodato());
    expect(m.fn.hitoCreate).not.toHaveBeenCalled();
  });
  it("sin permiso de tránsito no registra el hito", async () => {
    m.fn.lotesFind.mockResolvedValue([conLevante()]);
    await correr(comodato(), { transito: false, pagos: true });
    expect(m.fn.hitoCreate).not.toHaveBeenCalled();
  });
});

describe("pago que cubre varios pedidos", () => {
  const compartido = (): AdjuntoCandidato => ({
    ...cand(
      "Comprobante de pago",
      {},
      {
        pago: {
          valor: 48400000,
          moneda: "COP",
          fecha: "2026-12-04",
          destinatario: "Agencia",
          referencia: null,
        },
      },
    ),
    pagoCompartido: true,
  });

  it("no registra el pago: crea una alerta que la sincronización automática no cierra", async () => {
    m.fn.novedadFind.mockResolvedValue(null);
    await correr(compartido());
    expect(m.fn.pagoCreate).not.toHaveBeenCalled();
    expect(m.fn.novedadCreate.mock.calls[0][0].data).toMatchObject({
      tenantId: T,
      ordenCompraId: O,
      automatica: false,
      tipo: "ProblemaFinanciero",
    });
  });

  it("no repite la alerta", async () => {
    m.fn.novedadFind.mockResolvedValue({ id: "n-1" });
    await correr(compartido());
    expect(m.fn.novedadCreate).not.toHaveBeenCalled();
    expect(m.fn.pagoCreate).not.toHaveBeenCalled();
  });
});

describe("loteDelDocumento · BL sin el prefijo de la naviera", () => {
  it("si coincide con dos embarques no elige ninguno", () => {
    const analisis: AnalisisDocumento = {
      clasificacion: "Certificado de fletes",
      datos: { BL: "100GX21391" },
      hallazgos: [],
      legible: true,
    };
    const lotes = [
      lote({ id: "a", blAwb: "MAEU100GX21391" }),
      lote({ id: "b", blAwb: "COSU100GX21391" }),
    ];
    expect(loteDelDocumento(analisis, lotes)).toBeNull();
    expect(loteDelDocumento(analisis, [lotes[0]])?.id).toBe("a");
  });
});
