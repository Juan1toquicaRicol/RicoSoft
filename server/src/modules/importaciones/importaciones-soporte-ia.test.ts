import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  doc: vi.fn(),
  update: vi.fn(),
  lotes: vi.fn(),
  auditoria: vi.fn(),
  distribuir: vi.fn(),
}));
vi.mock("../../config/prisma", () => ({
  prisma: {
    ordenCompraIntlDocumento: { findFirst: m.doc, updateMany: m.update },
    loteImportacion: { findMany: m.lotes },
    auditoria: { create: m.auditoria },
    $transaction: (ops: unknown[]) => Promise.all(ops),
  },
}));
vi.mock("./importaciones-distribucion-correo", () => ({
  distribuirDocumentosDeCorreo: m.distribuir,
}));

import { confirmarSoporteIa } from "./importaciones-soporte-ia";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "soporte-ia-"));
fs.writeFileSync(path.join(dir, "a.pdf"), "%PDF-prueba");
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const documento = (
  soporte: string | null = "certificado_origen",
  over: Record<string, unknown> = {},
  bl: string | null = null,
) => ({
  id: "d1",
  ruta: "a.pdf",
  mime: "application/pdf",
  nombreOriginal: "escaneado.pdf",
  hashSha256: "h1",
  origenFecha: null,
  datosExtraidos: JSON.stringify({
    clasificacion: "Documento ilegible (OCR)",
    extraccion_ia: {
      estado: "ok",
      resultado: { datos_extraidos: { tipo_documento_soporte: soporte, bl } },
    },
    ...over,
  }),
});
const confirmar = () =>
  confirmarSoporteIa("t1", "o1", "d1", { id: "u1", nombre: "Ana" }, { directorio: dir });

beforeEach(() => {
  vi.clearAllMocks();
  m.doc.mockResolvedValue(documento());
  m.lotes.mockResolvedValue([{ id: "l1", blAwb: "280000001" }]);
  m.distribuir.mockResolvedValue({
    movimientos: [{ documento: "escaneado.pdf", destino: "Expediente · certificado de origen" }],
    estados: [],
    pendientes: [],
  });
});

describe("confirmarSoporteIa", () => {
  it("archiva con el tipo que leyó la IA, filtrando por tenant, y deja auditoría", async () => {
    const r = await confirmar();
    expect(r).toMatchObject({ estado: "archivado", clasificacion: "Certificado de origen" });
    expect(m.doc.mock.calls[0][0].where).toMatchObject({ tenantId: "t1", ordenCompraId: "o1" });
    expect(m.distribuir.mock.calls[0][0]).toMatchObject({
      tenantId: "t1",
      capacidades: { transito: true, pagos: false },
    });
    expect(m.update.mock.calls[0][0].data.datosExtraidos).toContain("Certificado de origen");
    expect(m.auditoria).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["documento de otro tenant", null],
    ["la IA no propuso tipo", documento(null)],
    ["tipo desconocido", documento("pago")],
    ["ya archivado", documento("certificado_origen", { destinos: ["x"] })],
    ["ya reconocido por reglas", documento("certificado_origen", { clasificacion: "B/L o AWB" })],
    ["BL que no es de la orden", documento("certificado_origen", {}, "999999999")],
  ])("no archiva: %s", async (_caso, doc) => {
    m.doc.mockResolvedValue(doc);
    expect((await confirmar()).estado).toBe("no_confirmable");
    expect(m.distribuir).not.toHaveBeenCalled();
    expect(m.auditoria).not.toHaveBeenCalled();
  });

  it("con varios embarques y sin BL no adivina", async () => {
    m.lotes.mockResolvedValue([
      { id: "l1", blAwb: "A1" },
      { id: "l2", blAwb: "B2" },
    ]);
    expect((await confirmar()).estado).toBe("no_confirmable");
    expect(m.distribuir).not.toHaveBeenCalled();
  });

  it("si la casilla ya está ocupada informa el motivo y no cambia el documento", async () => {
    m.distribuir.mockResolvedValue({
      movimientos: [],
      estados: [],
      pendientes: [{ documento: "x", motivo: "El expediente ya tenía ese documento cargado." }],
    });
    expect(await confirmar()).toEqual({
      estado: "no_confirmable",
      motivo: "El expediente ya tenía ese documento cargado.",
    });
    expect(m.update).not.toHaveBeenCalled();
  });
});
