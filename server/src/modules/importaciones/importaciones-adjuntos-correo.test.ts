import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdjuntoCandidato } from "./importaciones-documentacion-gmail";

const m = vi.hoisted(() => ({
  dir: "",
  ordenFind: vi.fn(),
  docFindMany: vi.fn(),
  docCreate: vi.fn(),
  historialCreate: vi.fn(),
  auditoriaCreate: vi.fn(),
  auditoriaFindMany: vi.fn(),
}));

vi.mock("../../middleware/upload.middleware", async () => {
  const nodeFs = await import("fs");
  const nodeOs = await import("os");
  const nodePath = await import("path");
  m.dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), "adjuntos-correo-"));
  return {
    UPLOADS_DIR_ORDENES_COMPRA_INTL: m.dir,
    detectarTipoRealPorMagicBytes: (b: Buffer) =>
      b.toString("latin1", 0, 5) === "%PDF-"
        ? "application/pdf"
        : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
          ? "image/jpeg"
          : null,
  };
});

vi.mock("../../config/prisma", () => {
  const tx = {
    ordenCompraIntlDocumento: { create: m.docCreate },
    importacionHistorial: { create: m.historialCreate },
    auditoria: { create: m.auditoriaCreate },
  };
  return {
    prisma: {
      ordenCompraIntl: { findFirst: m.ordenFind },
      ordenCompraIntlDocumento: { findMany: m.docFindMany },
      auditoria: { findMany: m.auditoriaFindMany },
      $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    },
  };
});

import {
  adjuntarDocumentosDeCorreo,
  detectarOfficeOoxml,
  MIME_DOCX,
  MIME_XLSX,
  nombreSeguro,
} from "./importaciones-adjuntos-correo";

const TENANT = "t-1";
const ORDEN = "o-1";
const candidato = (extra: Partial<AdjuntoCandidato> = {}): AdjuntoCandidato => ({
  mensajeId: "<m1@x>",
  remitente: "agente@naviera.test",
  asunto: "BL MAEU123456",
  fecha: "2026-12-01T10:00:00.000Z",
  nombre: "certificado.pdf",
  mime: "application/pdf",
  contenido: Buffer.from("%PDF-1.4 contenido"),
  sha256: "a".repeat(64),
  analisis: {
    clasificacion: "Certificado de fletes",
    datos: { BL: "MAEU123456" },
    hallazgos: [],
    legible: true,
  },
  ...extra,
});
const base = { tenantId: TENANT, ordenId: ORDEN, actorId: "u-1", actorNombre: "Juan" };

beforeEach(() => {
  vi.clearAllMocks();
  m.ordenFind.mockResolvedValue({ id: ORDEN });
  m.docFindMany.mockResolvedValue([]);
  m.auditoriaFindMany.mockResolvedValue([]);
  m.docCreate.mockImplementation(async ({ data }) => ({ id: "d-1", ...data }));
});
afterAll(() => fs.rmSync(m.dir, { recursive: true, force: true }));

const zipOoxml = (...entradas: string[]) =>
  Buffer.from(["PK", "[Content_Types].xml", ...entradas, "x".repeat(40)].join(""), "latin1");

describe("detectarOfficeOoxml", () => {
  it("reconoce xlsx y docx por contenido", () => {
    expect(detectarOfficeOoxml(zipOoxml("xl/workbook.xml"))).toBe(MIME_XLSX);
    expect(detectarOfficeOoxml(zipOoxml("word/document.xml"))).toBe(MIME_DOCX);
  });
  it("rechaza macros, OLE incrustado, ZIP genérico y no-ZIP", () => {
    expect(detectarOfficeOoxml(zipOoxml("xl/workbook.xml", "xl/vbaProject.bin"))).toBeNull();
    expect(detectarOfficeOoxml(zipOoxml("word/document.xml", "word/embeddings/o.bin"))).toBeNull();
    expect(detectarOfficeOoxml(zipOoxml("otro.txt"))).toBeNull();
    expect(detectarOfficeOoxml(Buffer.from("MZ ejecutable".padEnd(60, "x")))).toBeNull();
  });
});

describe("adjuntarDocumentosDeCorreo", () => {
  it("adjunta un Excel de correo sin análisis, con su mime y extensión reales", async () => {
    m.docCreate.mockResolvedValue({ id: "d-9" });
    const r = await adjuntarDocumentosDeCorreo({
      ...base,
      candidatos: [
        candidato({
          nombre: "packing.xlsx",
          mime: MIME_XLSX,
          contenido: zipOoxml("xl/workbook.xml"),
          sha256: "c".repeat(64),
          analisis: null,
        }),
      ],
    });
    expect(r.adjuntados[0].clasificacion).toBe("Hoja de cálculo de correo");
    const data = m.docCreate.mock.calls[0][0].data;
    expect(data.mime).toBe(MIME_XLSX);
    expect(data.ruta).toMatch(/\.xlsx$/);
  });

  it("omite un Excel con macros", async () => {
    const r = await adjuntarDocumentosDeCorreo({
      ...base,
      candidatos: [
        candidato({
          nombre: "x.xlsx",
          mime: MIME_XLSX,
          contenido: zipOoxml("xl/workbook.xml", "xl/vbaProject.bin"),
          analisis: null,
        }),
      ],
    });
    expect(r.adjuntados).toHaveLength(0);
    expect(r.omitidos[0].motivo).toMatch(/macros/);
    expect(m.docCreate).not.toHaveBeenCalled();
  });

  it("guarda el archivo, el documento (tipo Otros, origen correo), el historial y la auditoría", async () => {
    const r = await adjuntarDocumentosDeCorreo({ ...base, candidatos: [candidato()] });
    expect(r.adjuntados).toEqual([
      expect.objectContaining({ id: "d-1", clasificacion: "Certificado de fletes" }),
    ]);
    const data = m.docCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      tenantId: TENANT,
      ordenCompraId: ORDEN,
      tipo: "Otros",
      mime: "application/pdf",
      hashSha256: "a".repeat(64),
      origen: "correo",
      origenMensajeId: "<m1@x>",
      subidoPorNombre: "Juan",
    });
    expect(JSON.parse(data.datosExtraidos)).toMatchObject({
      clasificacion: "Certificado de fletes",
      datos: { BL: "MAEU123456" },
    });
    // El archivo quedó bajo uploads/<orden>/ con nombre propio, no el del remitente.
    const rutaAbsoluta = path.join(m.dir, data.ruta);
    expect(path.dirname(data.ruta)).toBe(ORDEN);
    expect(data.ruta).not.toContain("certificado");
    expect(fs.readFileSync(rutaAbsoluta).toString()).toBe("%PDF-1.4 contenido");
    expect(m.historialCreate.mock.calls[0][0].data).toMatchObject({
      ordenCompraId: ORDEN,
      accion: "Documento adjuntado desde correo (Certificado de fletes)",
    });
    expect(m.auditoriaCreate.mock.calls[0][0].data).toMatchObject({
      tenantId: TENANT,
      usuarioId: "u-1",
      accion: "IMPORTACION_DOCUMENTO_ADJUNTADO_CORREO",
      entidadId: ORDEN,
    });
  });

  it("verifica que la orden sea del tenant autenticado antes de escribir nada", async () => {
    m.ordenFind.mockResolvedValue(null);
    await expect(
      adjuntarDocumentosDeCorreo({ ...base, candidatos: [candidato()] }),
    ).rejects.toThrow();
    expect(m.ordenFind.mock.calls[0][0].where).toMatchObject({
      id: ORDEN,
      tenantId: TENANT,
      eliminado: false,
    });
    expect(m.docCreate).not.toHaveBeenCalled();
  });

  it("no vuelve a adjuntar un archivo que la orden ya tiene (mismo SHA-256)", async () => {
    m.docFindMany.mockResolvedValue([{ hashSha256: "a".repeat(64) }]);
    const r = await adjuntarDocumentosDeCorreo({ ...base, candidatos: [candidato()] });
    expect(r.yaExistian).toEqual(["certificado.pdf"]);
    expect(r.adjuntados).toHaveLength(0);
    expect(m.docCreate).not.toHaveBeenCalled();
    expect(m.docFindMany.mock.calls[0][0].where).toMatchObject({
      tenantId: TENANT,
      ordenCompraId: ORDEN,
    });
  });

  it("no re-adjunta un documento que una persona eliminó (lápida por SHA-256, solo de esa orden y tenant)", async () => {
    m.auditoriaFindMany.mockResolvedValue([
      { datosAnteriores: JSON.stringify({ sha256: "a".repeat(64) }) },
    ]);
    const r = await adjuntarDocumentosDeCorreo({ ...base, candidatos: [candidato()] });
    expect(r.adjuntados).toHaveLength(0);
    expect(r.omitidos[0].motivo).toMatch(/eliminado/i);
    expect(m.docCreate).not.toHaveBeenCalled();
    expect(m.auditoriaFindMany.mock.calls[0][0].where).toMatchObject({
      tenantId: TENANT,
      entidadId: ORDEN,
      accion: "IMPORTACION_DOCUMENTO_CORREO_DESCARTADO",
    });
  });

  it("rechaza un contenido que no es PDF/imagen aunque el correo diga lo contrario", async () => {
    const r = await adjuntarDocumentosDeCorreo({
      ...base,
      candidatos: [candidato({ contenido: Buffer.from("MZ ejecutable") })],
    });
    expect(r.adjuntados).toHaveLength(0);
    expect(r.omitidos[0].motivo).toMatch(/no es un PDF, imagen, Excel o Word válidos/);
    expect(m.docCreate).not.toHaveBeenCalled();
  });

  it("si otra consulta simultánea ya lo adjuntó (índice único), borra el archivo y lo cuenta como existente", async () => {
    m.docCreate.mockRejectedValue(Object.assign(new Error("dup"), { code: "P2002" }));
    const antes = fs.existsSync(path.join(m.dir, ORDEN))
      ? fs.readdirSync(path.join(m.dir, ORDEN)).length
      : 0;
    const r = await adjuntarDocumentosDeCorreo({
      ...base,
      candidatos: [candidato({ sha256: "b".repeat(64) })],
    });
    expect(r.yaExistian).toEqual(["certificado.pdf"]);
    await new Promise((res) => setTimeout(res, 50));
    expect(fs.readdirSync(path.join(m.dir, ORDEN)).length).toBe(antes);
  });

  it("una imagen se guarda sin datos leídos", async () => {
    const r = await adjuntarDocumentosDeCorreo({
      ...base,
      candidatos: [
        candidato({
          nombre: "foto.jpg",
          mime: "image/jpeg",
          contenido: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]),
          sha256: "c".repeat(64),
          analisis: null,
        }),
      ],
    });
    expect(r.adjuntados[0]).toMatchObject({ clasificacion: "Imagen de correo", legible: false });
    expect(m.docCreate.mock.calls[0][0].data.mime).toBe("image/jpeg");
  });
});

describe("nombreSeguro", () => {
  it("quita caracteres de ruta y limita el largo", () => {
    expect(nombreSeguro("..\\..\\a/b:c.pdf")).toBe(".._.._a_b_c.pdf");
    expect(nombreSeguro("")).toBe("adjunto");
    expect(nombreSeguro("x".repeat(400))).toHaveLength(255);
  });
});
