import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  docsFind: vi.fn(),
  lotesFind: vi.fn(),
  hitoCreate: vi.fn(async (a: unknown) => a),
  histCreate: vi.fn(async (a: unknown) => a),
  audCreate: vi.fn(async (a: unknown) => a),
}));

vi.mock("../../config/prisma", () => {
  const prisma = {
    ordenCompraIntlDocumento: { findMany: m.docsFind },
    loteImportacion: { findMany: m.lotesFind, findFirst: async () => null },
    loteImportacionHito: { create: m.hitoCreate },
    importacionHistorial: { create: m.histCreate },
    auditoria: { create: m.audCreate },
    $transaction: async (accion: (tx: unknown) => unknown) => accion(prisma),
  };
  return { prisma };
});
vi.mock("./importaciones-adjuntos-correo", () => ({ ORIGEN_CORREO: "correo" }));

import {
  registrarHitoTransitoDesdeIa,
  ACCION_HITO_TRANSITO_IA,
  ORIGEN_HITO_IA,
} from "./importaciones-hito-transito-ia";

const T = "t-1";
const O = "o-1";
const AHORA = new Date("2026-12-10T12:00:00Z");

const doc = (
  over: {
    bl?: string | null;
    tipo?: string | null;
    fecha?: string | null;
    confianza?: number;
    revision?: boolean;
    estado?: string;
    discrepancias?: unknown[];
  } = {},
) => ({
  nombreOriginal: "COMODATO.pdf",
  datosExtraidos: JSON.stringify({
    clasificacion: "Documento ilegible (OCR)",
    extraccion_ia: {
      estado: over.estado ?? "ok",
      resultado: {
        datos_extraidos: {
          bl: over.bl === undefined ? "100GX21391" : over.bl,
          tipo_documento_soporte: null,
          tipo_documento_transporte: over.tipo === undefined ? "comodato_contenedor" : over.tipo,
          fecha_documento: over.fecha === undefined ? "2026-12-07" : over.fecha,
        },
        evidencia_y_confianza: {
          confianza: over.confianza ?? 0.95,
          requiere_revision_humana: over.revision ?? false,
        },
      },
      discrepancias: over.discrepancias ?? [],
    },
  }),
});
const lote = (over: Record<string, unknown> = {}) => ({
  id: "l-1",
  blAwb: "100GX21391",
  hitos: [{ tipo: "LLEGADA_PUERTO", fecha: new Date("2026-12-06") }],
  expediente: { fechaLevante: new Date("2026-12-07") },
  ...over,
});
const correr = (docs = [doc()], lotes = [lote()]) => {
  m.docsFind.mockResolvedValue(docs);
  m.lotesFind.mockResolvedValue(lotes);
  return registrarHitoTransitoDesdeIa(T, O, AHORA);
};

beforeEach(() => {
  for (const k of Object.keys(m) as (keyof typeof m)[]) m[k].mockClear();
});

describe("registrarHitoTransitoDesdeIa", () => {
  it("con todas las condiciones registra el hito (fecha del documento, origen Lectura IA) con historial y auditoría", async () => {
    expect(await correr()).toBe(1);
    const data = m.hitoCreate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(data.data).toMatchObject({
      tenantId: T,
      loteId: "l-1",
      tipo: "TRANSITO_HACIA_PLANTA",
      origen: ORIGEN_HITO_IA,
      registradoPorId: null,
    });
    expect((data.data.fecha as Date).toISOString().slice(0, 10)).toBe("2026-12-07");
    expect((m.audCreate.mock.calls[0][0] as { data: { accion: string } }).data.accion).toBe(
      ACCION_HITO_TRANSITO_IA,
    );
    expect(m.histCreate).toHaveBeenCalledTimes(1);
    // La nota deja a la vista el documento de origen, pero NUNCA el asunto ni el remitente del correo
    // (esos datos solo los ve quien tiene importaciones.correos_ver).
    expect(String(data.data.nota)).toContain("«COMODATO.pdf»");
    expect(String(data.data.nota)).not.toMatch(/correo|@/i);
  });

  it("filtra los documentos por tenant, orden y origen correo", async () => {
    await correr();
    expect(m.docsFind.mock.calls[0][0].where).toMatchObject({
      tenantId: T,
      ordenCompraId: O,
      origen: "correo",
    });
    expect(m.lotesFind.mock.calls[0][0].where).toEqual({ tenantId: T, ordenCompraId: O });
  });

  const rechazos: Array<[string, Parameters<typeof doc>[0], Record<string, unknown>?]> = [
    ["la lectura de IA no está ok", { estado: "error" }],
    ["la IA no lo identifica como comodato", { tipo: null }],
    ["no trae fecha de documento", { fecha: null }],
    ["la fecha no tiene formato AAAA-MM-DD", { fecha: "07/12/2026" }],
    ["la confianza es menor a 0,9", { confianza: 0.85 }],
    ["la IA pide revisión humana", { revision: true }],
    ["hay discrepancias con las reglas", { discrepancias: [{ campo: "bl" }] }],
    ["la IA no leyó BL", { bl: null }],
    ["el BL no coincide con ningún embarque", { bl: "OTRO123456" }],
    ["la fecha es anterior a la llegada a puerto", { fecha: "2026-12-05" }],
    ["la fecha está en el futuro", { fecha: "2027-01-30" }],
  ];
  it.each(rechazos)("no registra nada si %s", async (_t, d) => {
    expect(await correr([doc(d)])).toBe(0);
    expect(m.hitoCreate).not.toHaveBeenCalled();
  });

  it("no registra si el embarque no tiene levante", async () => {
    expect(await correr([doc()], [lote({ expediente: { fechaLevante: null } })])).toBe(0);
    expect(await correr([doc()], [lote({ expediente: null })])).toBe(0);
    expect(m.hitoCreate).not.toHaveBeenCalled();
  });

  it("no registra un comodato firmado antes del levante: la carga aún no salía del puerto", async () => {
    const l = lote({ expediente: { fechaLevante: new Date("2026-12-09") } });
    expect(await correr([doc()], [l])).toBe(0);
    expect(m.hitoCreate).not.toHaveBeenCalled();
  });

  it("nunca pisa un hito existente", async () => {
    const l = lote({ hitos: [{ tipo: "TRANSITO_HACIA_PLANTA", fecha: new Date("2026-12-08") }] });
    expect(await correr([doc()], [l])).toBe(0);
    expect(m.hitoCreate).not.toHaveBeenCalled();
  });

  it("si el BL coincide con dos embarques no adivina", async () => {
    expect(await correr([doc()], [lote({ id: "a" }), lote({ id: "b" })])).toBe(0);
  });

  it("dos comodatos del mismo embarque registran un solo hito", async () => {
    expect(await correr([doc(), doc({ fecha: "2026-12-08" })])).toBe(1);
    expect(m.hitoCreate).toHaveBeenCalledTimes(1);
  });

  it("un documento con JSON dañado no detiene a los demás", async () => {
    const roto = { nombreOriginal: "x.pdf", datosExtraidos: "{no es json" };
    expect(await correr([roto, doc()])).toBe(1);
  });

  it("si otro proceso ya creó el hito (índice único) no es un error", async () => {
    const { Prisma } = await import("@prisma/client");
    m.hitoCreate.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" }),
    );
    expect(await correr()).toBe(0);
  });
});

describe("BL sin el prefijo de la naviera", () => {
  it("asocia el documento al embarque registrado con prefijo", async () => {
    expect(await correr([doc()], [lote({ blAwb: "MAEU100GX21391" })])).toBe(1);
  });

  it("si coincide con dos embarques no adivina", async () => {
    const lotes = [lote({ blAwb: "MAEU100GX21391" }), lote({ id: "l-2", blAwb: "COSU100GX21391" })];
    expect(await correr([doc()], lotes)).toBe(0);
  });
});
