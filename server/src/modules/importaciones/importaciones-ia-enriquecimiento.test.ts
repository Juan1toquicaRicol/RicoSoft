import fs from "fs";
import os from "os";
import path from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  findMany: vi.fn(),
  updateMany: vi.fn(),
  auditoriaCreate: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
  prisma: {
    ordenCompraIntlDocumento: { findMany: m.findMany, updateMany: m.updateMany },
    auditoria: { create: m.auditoriaCreate },
  },
}));
vi.mock("./importaciones-adjuntos-correo", () => ({ ORIGEN_CORREO: "correo" }));
vi.mock("./importaciones-asociacion-ia", () => ({
  asociarDocumentoAlEmbarque: vi.fn(async () => ({ estado: "no_asociable" })),
}));
vi.mock("../../middleware/upload.middleware", () => ({
  UPLOADS_DIR_ORDENES_COMPRA_INTL: "/no-usado",
}));

import {
  enriquecerDocumentosConIa,
  ACCION_IA_EXTRACCION_FALLIDA,
} from "./importaciones-ia-enriquecimiento";
import {
  ExtractorIaError,
  type ExtraccionIa,
  type ExtractorIa,
} from "../../integrations/document-extraction/extractor-ia-schema";

const TENANT = "tenant-a";
const ORDEN = "orden-1";
let dir: string;

const extraccion = (over: Partial<ExtraccionIa["datos_extraidos"]> = {}): ExtraccionIa => ({
  clasificacion: "documento",
  referencia_operacion: { orden_o_po: null, bl: null, contenedor: null },
  datos_extraidos: {
    bl: "MAEU123456",
    contenedores: null,
    naviera: null,
    fletes: null,
    dim: null,
    pagos: null,
    ubicacion_o_etapa: null,
    fecha_hito_real: null,
    tipo_documento_transporte: null,
    tipo_documento_soporte: null,
    fecha_documento: null,
    fecha_comprometida: null,
    quien_tenia_el_turno: null,
    insumo_nuestro_a_tiempo: null,
    fecha_entrega_insumo_interno: null,
    pendientes: null,
    costos: null,
    ...over,
  },
  evidencia_y_confianza: { confianza: 0.9, requiere_revision_humana: false, motivo_revision: null },
});

function extractorFalso(impl: (pdf: Buffer) => Promise<ExtraccionIa>): ExtractorIa {
  return { modelo: "modelo-prueba", extraer: vi.fn(impl) };
}

function documento(id: string, datos: unknown, ruta = `${id}.pdf`) {
  // Las rutas con ".." solo sirven para probar el rechazo: no se escribe nada fuera del temporal.
  if (!ruta.includes("..") && !fs.existsSync(path.join(dir, ruta))) {
    fs.writeFileSync(path.join(dir, ruta), "%PDF-1.4 " + id);
  }
  return {
    id,
    ruta,
    datosExtraidos:
      datos === undefined ? null : typeof datos === "string" ? datos : JSON.stringify(datos),
  };
}

const opciones = (extractor: ExtractorIa, presupuesto = 10, maxIntentos = 3) => ({
  extractor,
  maxIntentos,
  presupuesto: { restantes: presupuesto },
  directorio: dir,
});

/** Devuelve el JSON que se escribió para un documento. */
const escrito = (indice: number) =>
  JSON.parse(m.updateMany.mock.calls[indice][0].data.datosExtraidos);

beforeEach(() => {
  vi.clearAllMocks();
  m.updateMany.mockResolvedValue({ count: 1 });
  m.auditoriaCreate.mockResolvedValue({});
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ia-enriq-"));
});

describe("enriquecerDocumentosConIa", () => {
  it("consulta solo documentos de correo PDF del tenant y la orden", async () => {
    m.findMany.mockResolvedValue([]);
    await enriquecerDocumentosConIa(
      TENANT,
      ORDEN,
      opciones(extractorFalso(async () => extraccion())),
    );
    const where = m.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      tenantId: TENANT,
      ordenCompraId: ORDEN,
      origen: "correo",
      mime: "application/pdf",
    });
  });

  it("escribe solo extraccion_ia y conserva clasificacion, datos y destinos", async () => {
    m.findMany.mockResolvedValue([
      documento("d1", {
        clasificacion: "Certificado de fletes",
        legible: true,
        datos: { BL: "MAEU123456" },
        destinos: [{ x: 1 }],
      }),
    ]);
    const r = await enriquecerDocumentosConIa(
      TENANT,
      ORDEN,
      opciones(extractorFalso(async () => extraccion())),
    );

    expect(r).toMatchObject({ procesados: 1, ok: 1, errores: 0 });
    const datos = escrito(0);
    expect(datos.clasificacion).toBe("Certificado de fletes");
    expect(datos.datos).toEqual({ BL: "MAEU123456" });
    expect(datos.destinos).toEqual([{ x: 1 }]);
    expect(datos.extraccion_ia).toMatchObject({
      estado: "ok",
      origen: "ia",
      modelo: "modelo-prueba",
      intentos: 1,
    });
    expect(m.updateMany.mock.calls[0][0].where).toEqual({
      id: "d1",
      tenantId: TENANT,
      ordenCompraId: ORDEN,
    });
  });

  it("omite documentos ya enriquecidos con éxito", async () => {
    m.findMany.mockResolvedValue([
      documento("d1", { datos: {}, extraccion_ia: { estado: "ok", intentos: 1 } }),
    ]);
    const extractor = extractorFalso(async () => extraccion());
    const r = await enriquecerDocumentosConIa(TENANT, ORDEN, opciones(extractor));
    expect(extractor.extraer).not.toHaveBeenCalled();
    expect(r.omitidos).toBe(1);
  });

  it("no reintenta más allá del máximo de intentos", async () => {
    m.findMany.mockResolvedValue([
      documento("d1", { datos: {}, extraccion_ia: { estado: "error", intentos: 3 } }),
    ]);
    const extractor = extractorFalso(async () => extraccion());
    await enriquecerDocumentosConIa(TENANT, ORDEN, opciones(extractor, 10, 3));
    expect(extractor.extraer).not.toHaveBeenCalled();
  });

  it("respeta el presupuesto del ciclo", async () => {
    m.findMany.mockResolvedValue([documento("d1", {}), documento("d2", {}), documento("d3", {})]);
    const presupuesto = { restantes: 2 };
    const extractor = extractorFalso(async () => extraccion());
    await enriquecerDocumentosConIa(TENANT, ORDEN, { ...opciones(extractor), presupuesto });
    expect(extractor.extraer).toHaveBeenCalledTimes(2);
    expect(presupuesto.restantes).toBe(0);
  });

  it("un fallo no detiene los demás documentos y registra el error sin contenido", async () => {
    m.findMany.mockResolvedValue([documento("d1", {}), documento("d2", {})]);
    const extractor = extractorFalso(async (pdf) => {
      if (pdf.toString().includes("d1")) throw new ExtractorIaError("api");
      return extraccion();
    });
    const r = await enriquecerDocumentosConIa(TENANT, ORDEN, opciones(extractor));

    expect(r).toMatchObject({ procesados: 2, ok: 1, errores: 1 });
    expect(escrito(0).extraccion_ia).toMatchObject({ estado: "error", codigo: "api", intentos: 1 });
    expect(escrito(1).extraccion_ia).toMatchObject({ estado: "ok" });
  });

  it("al agotar intentos registra auditoría sin usuario", async () => {
    m.findMany.mockResolvedValue([
      documento("d1", { datos: {}, extraccion_ia: { estado: "error", intentos: 2 } }),
    ]);
    const extractor = extractorFalso(async () => {
      throw new ExtractorIaError("respuesta_vacia");
    });
    await enriquecerDocumentosConIa(TENANT, ORDEN, opciones(extractor, 10, 3));

    expect(m.auditoriaCreate).toHaveBeenCalledTimes(1);
    const data = m.auditoriaCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      tenantId: TENANT,
      usuarioId: null,
      accion: ACCION_IA_EXTRACCION_FALLIDA,
      entidadId: ORDEN,
    });
    expect(data.datosNuevos).not.toMatch(/MAEU|%PDF/);
  });

  it("si la IA contradice el BL de las reglas, fuerza revisión y no reemplaza datos", async () => {
    m.findMany.mockResolvedValue([
      documento("d1", { clasificacion: "x", datos: { BL: "MAEU123456" } }),
    ]);
    const extractor = extractorFalso(async () => extraccion({ bl: "MSCU999999" }));
    await enriquecerDocumentosConIa(TENANT, ORDEN, opciones(extractor));

    const datos = escrito(0);
    expect(datos.datos).toEqual({ BL: "MAEU123456" });
    expect(datos.extraccion_ia.discrepancias).toEqual([
      { campo: "bl", reglas: "MAEU123456", ia: "MSCU999999" },
    ]);
    expect(datos.extraccion_ia.resultado.evidencia_y_confianza.requiere_revision_humana).toBe(true);
  });

  it("no escribe si el JSON existente está dañado", async () => {
    m.findMany.mockResolvedValue([documento("d1", "{no-json")]);
    const r = await enriquecerDocumentosConIa(
      TENANT,
      ORDEN,
      opciones(extractorFalso(async () => extraccion())),
    );
    expect(r.omitidos).toBe(1);
    expect(m.updateMany).not.toHaveBeenCalled();
  });

  it("rechaza rutas que salen del directorio de subidas", async () => {
    m.findMany.mockResolvedValue([documento("d1", {}, "../../fuera.pdf")]);
    const extractor = extractorFalso(async () => extraccion());
    const r = await enriquecerDocumentosConIa(TENANT, ORDEN, opciones(extractor));
    expect(extractor.extraer).not.toHaveBeenCalled();
    expect(r.errores).toBe(1);
  });
});

describe("errores pasajeros de la API (saturación / cuota)", () => {
  const fallido = (codigo: string, intentos: number) =>
    documento("t1", { datos: {}, extraccion_ia: { estado: "error", codigo, intentos } });

  it("no agotan el documento al llegar al tope normal: se vuelve a intentar", async () => {
    m.findMany.mockResolvedValue([fallido("sobrecarga", 3)]);
    const extractor = extractorFalso(async () => extraccion());
    const r = await enriquecerDocumentosConIa(TENANT, ORDEN, opciones(extractor));
    expect(r).toMatchObject({ procesados: 1, ok: 1 });
  });

  it("sí tienen un tope (10 veces el normal) para no reintentar para siempre", async () => {
    m.findMany.mockResolvedValue([fallido("cuota", 30)]);
    const extractor = extractorFalso(async () => extraccion());
    const r = await enriquecerDocumentosConIa(TENANT, ORDEN, opciones(extractor));
    expect(r).toMatchObject({ procesados: 0, omitidos: 1 });
  });

  it("un error que no es pasajero conserva el tope normal", async () => {
    m.findMany.mockResolvedValue([fallido("esquema_invalido", 3)]);
    const extractor = extractorFalso(async () => extraccion());
    const r = await enriquecerDocumentosConIa(TENANT, ORDEN, opciones(extractor));
    expect(r).toMatchObject({ procesados: 0, omitidos: 1 });
  });
});
