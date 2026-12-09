import fs from "fs";
import os from "os";
import path from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  docFind: vi.fn(),
  loteFindMany: vi.fn(),
  loteDocFind: vi.fn(),
  loteDocCreate: vi.fn(),
  historialCreate: vi.fn(),
  auditoriaCreate: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
  prisma: {
    ordenCompraIntlDocumento: { findFirst: m.docFind },
    loteImportacion: { findMany: m.loteFindMany },
    loteImportacionDocumento: { findFirst: m.loteDocFind, create: m.loteDocCreate },
    importacionHistorial: { create: m.historialCreate },
    auditoria: { create: m.auditoriaCreate },
    $transaction: m.transaction,
  },
}));
vi.mock("../../middleware/upload.middleware", () => ({
  UPLOADS_DIR_LOTES_IMPORTACION: "/no-usado-lotes",
  UPLOADS_DIR_ORDENES_COMPRA_INTL: "/no-usado-ordenes",
}));
vi.mock("./importaciones-adjuntos-correo", () => ({ ORIGEN_CORREO: "correo" }));

import { asociarDocumentoAlEmbarque, ACCION_ASOCIACION_IA } from "./importaciones-asociacion-ia";

const TENANT = "tenant-a";
const ORDEN = "orden-1";
let dirOrdenes: string;
let dirLotes: string;

/** Documento de correo con lectura IA y reglas. Los campos se pueden cambiar en cada prueba. */
function documento(
  opts: {
    clasificacion?: string;
    reglasBl?: string | null;
    ia?: Record<string, unknown> | null;
  } = {},
) {
  const ruta = `${ORDEN}/factura.pdf`;
  fs.mkdirSync(path.join(dirOrdenes, ORDEN), { recursive: true });
  fs.writeFileSync(path.join(dirOrdenes, ruta), "%PDF-1.4 factura");
  const datos: Record<string, unknown> = {
    clasificacion: opts.clasificacion ?? "Factura electrónica de venta",
    legible: true,
    datos: opts.reglasBl === null ? {} : { BL: opts.reglasBl ?? "100GX21391" },
  };
  if (opts.ia !== null) {
    datos.extraccion_ia = opts.ia ?? {
      estado: "ok",
      modelo: "falso",
      resultado: {
        datos_extraidos: { bl: "100GX21391" },
        evidencia_y_confianza: {
          confianza: 0.9,
          requiere_revision_humana: false,
          motivo_revision: null,
        },
      },
      discrepancias: [],
    };
  }
  return {
    id: "doc-1",
    ruta,
    mime: "application/pdf",
    tamano: 15,
    nombreOriginal: "factura.pdf",
    datosExtraidos: JSON.stringify(datos),
  };
}

const opcionesAuto = { modo: "automatico" as const, actorId: null, actorNombre: "Sistema" };
const opcionesManual = { modo: "manual" as const, actorId: "u1", actorNombre: "Ana" };
const run = (o = opcionesAuto) =>
  asociarDocumentoAlEmbarque(TENANT, ORDEN, "doc-1", {
    ...o,
    directorioOrdenes: dirOrdenes,
    directorioLotes: dirLotes,
  });

beforeEach(() => {
  vi.clearAllMocks();
  dirOrdenes = fs.mkdtempSync(path.join(os.tmpdir(), "asoc-ord-"));
  dirLotes = fs.mkdtempSync(path.join(os.tmpdir(), "asoc-lot-"));
  m.loteFindMany.mockResolvedValue([{ id: "lote-1", blAwb: "100GX21391" }]);
  m.loteDocFind.mockResolvedValue(null);
  m.transaction.mockResolvedValue([]);
});

describe("asociarDocumentoAlEmbarque", () => {
  it("automático: asocia cuando el BL coincide con un solo embarque y todo concuerda", async () => {
    m.docFind.mockResolvedValue(documento());
    const r = await run();
    expect(r).toEqual({
      estado: "asociado",
      modo: "automatico",
      bl: "100GX21391",
      loteId: "lote-1",
    });
    expect(m.transaction).toHaveBeenCalledTimes(1);
    const creado = m.loteDocCreate.mock.calls[0][0].data;
    expect(creado).toMatchObject({
      tenantId: TENANT,
      loteId: "lote-1",
      tipo: "Factura electrónica de venta",
    });
    expect(m.auditoriaCreate.mock.calls[0][0].data.accion).toBe(ACCION_ASOCIACION_IA);
  });

  it("copia el archivo al embarque sin borrar el original", async () => {
    m.docFind.mockResolvedValue(documento());
    await run();
    const copias = fs.readdirSync(path.join(dirLotes, "lote-1"));
    expect(copias).toHaveLength(1);
    expect(fs.existsSync(path.join(dirOrdenes, ORDEN, "factura.pdf"))).toBe(true);
  });

  it("automático: no asocia si la IA pide revisión (espera confirmación humana)", async () => {
    m.docFind.mockResolvedValue(
      documento({
        ia: {
          estado: "ok",
          resultado: {
            datos_extraidos: { bl: "100GX21391" },
            evidencia_y_confianza: { requiere_revision_humana: true, motivo_revision: "x" },
          },
          discrepancias: [],
        },
      }),
    );
    expect((await run()).estado).toBe("requiere_confirmacion");
    expect(m.transaction).not.toHaveBeenCalled();
  });

  it("manual: asocia aunque la IA pida revisión, porque la persona confirma", async () => {
    m.docFind.mockResolvedValue(
      documento({
        ia: {
          estado: "ok",
          resultado: {
            datos_extraidos: { bl: "100GX21391" },
            evidencia_y_confianza: { requiere_revision_humana: true, motivo_revision: "x" },
          },
          discrepancias: [],
        },
      }),
    );
    const r = await run(opcionesManual);
    expect(r).toMatchObject({ estado: "asociado", modo: "manual" });
    expect(m.historialCreate.mock.calls[0][0].data.accion).toContain("confirmado por una persona");
    expect(m.auditoriaCreate.mock.calls[0][0].data.usuarioId).toBe("u1");
  });

  it("no asocia si el BL de la IA contradice el de las reglas", async () => {
    m.docFind.mockResolvedValue(documento({ reglasBl: "MAEU123456" }));
    expect((await run()).estado).toBe("contradice");
    expect((await run(opcionesManual)).estado).toBe("contradice");
    expect(m.transaction).not.toHaveBeenCalled();
  });

  it("no asocia si hay discrepancia de BL reportada", async () => {
    m.docFind.mockResolvedValue(
      documento({
        ia: {
          estado: "ok",
          resultado: {
            datos_extraidos: { bl: "100GX21391" },
            evidencia_y_confianza: { requiere_revision_humana: false, motivo_revision: null },
          },
          discrepancias: [{ campo: "bl" }],
        },
      }),
    );
    expect((await run()).estado).toBe("contradice");
  });

  it("sin embarque con ese BL: informa sin asociar", async () => {
    m.docFind.mockResolvedValue(documento());
    m.loteFindMany.mockResolvedValue([{ id: "lote-9", blAwb: "OTRO999999" }]);
    expect(await run()).toEqual({ estado: "sin_embarque", bl: "100GX21391" });
  });

  it("varios embarques con el mismo BL: ambiguo, no elige uno", async () => {
    m.docFind.mockResolvedValue(documento());
    m.loteFindMany.mockResolvedValue([
      { id: "a", blAwb: "100GX21391" },
      { id: "b", blAwb: "100gx21391" },
    ]);
    expect((await run()).estado).toBe("ambiguo");
  });

  it("sin lectura IA correcta: no asocia", async () => {
    m.docFind.mockResolvedValue(documento({ ia: { estado: "error", codigo: "api" } }));
    expect((await run()).estado).toBe("sin_lectura_ia");
  });

  it("solo asocia tipos de embarque existentes; el BL no pasa por aquí", async () => {
    m.docFind.mockResolvedValue(documento({ clasificacion: "Documento de correo" }));
    expect((await run()).estado).toBe("no_asociable");
  });

  describe("tipo elegido por la persona", () => {
    const manualOtros = { ...opcionesManual, tipoElegido: "Otros" };

    it("manual: archiva con el tipo elegido un documento que las reglas no clasifican como de embarque", async () => {
      m.docFind.mockResolvedValue(
        documento({ clasificacion: "Documento ilegible (OCR)", reglasBl: null }),
      );
      const r = await run(manualOtros);
      expect(r).toMatchObject({ estado: "asociado", modo: "manual", loteId: "lote-1" });
      expect(m.loteDocCreate.mock.calls[0][0].data.tipo).toBe("Otros");
      expect(m.historialCreate.mock.calls[0][0].data.accion).toContain("(Otros)");
      expect(JSON.parse(m.auditoriaCreate.mock.calls[0][0].data.datosNuevos).tipo).toBe("Otros");
    });

    it("manual: el tipo elegido reemplaza a la clasificación también en documentos de embarque", async () => {
      m.docFind.mockResolvedValue(documento());
      await run({ ...opcionesManual, tipoElegido: "B/L o AWB" });
      expect(m.loteDocCreate.mock.calls[0][0].data.tipo).toBe("B/L o AWB");
    });

    it("sigue exigiendo que la IA haya leído el BL y que cuadre con un embarque", async () => {
      m.docFind.mockResolvedValue(
        documento({
          clasificacion: "Documento ilegible (OCR)",
          ia: { estado: "error", codigo: "api" },
        }),
      );
      expect((await run(manualOtros)).estado).toBe("sin_lectura_ia");
      m.docFind.mockResolvedValue(documento({ clasificacion: "Documento ilegible (OCR)" }));
      m.loteFindMany.mockResolvedValue([{ id: "lote-9", blAwb: "OTRO999999" }]);
      expect((await run(manualOtros)).estado).toBe("sin_embarque");
      expect(m.transaction).not.toHaveBeenCalled();
    });

    it("sigue rechazando si el BL de la IA contradice el de las reglas", async () => {
      m.docFind.mockResolvedValue(
        documento({ clasificacion: "Declaración de importación", reglasBl: "MAEU123456" }),
      );
      expect((await run(manualOtros)).estado).toBe("contradice");
    });

    it("automático: ignora el tipo elegido; un tipo no asociable sigue sin asociarse", async () => {
      m.docFind.mockResolvedValue(documento({ clasificacion: "Documento ilegible (OCR)" }));
      expect(
        (await run({ ...opcionesAuto, tipoElegido: "Otros" } as typeof opcionesAuto)).estado,
      ).toBe("no_asociable");
      expect(m.transaction).not.toHaveBeenCalled();
    });

    it("no duplica si ya está con ese mismo tipo", async () => {
      m.docFind.mockResolvedValue(documento({ clasificacion: "Documento ilegible (OCR)" }));
      m.loteDocFind.mockResolvedValue({ id: "ya" });
      expect((await run(manualOtros)).estado).toBe("ya_estaba");
      expect(m.loteDocFind.mock.calls[0][0].where.tipo).toBe("Otros");
    });
  });

  it("si el documento ya está en el embarque, no lo duplica", async () => {
    m.docFind.mockResolvedValue(documento());
    m.loteDocFind.mockResolvedValue({ id: "ya" });
    expect((await run()).estado).toBe("ya_estaba");
    expect(m.transaction).not.toHaveBeenCalled();
  });

  it("no busca fuera de la orden ni del tenant", async () => {
    m.docFind.mockResolvedValue(null);
    expect((await run()).estado).toBe("no_asociable");
    const where = m.docFind.mock.calls[0][0].where;
    expect(where).toMatchObject({
      id: "doc-1",
      tenantId: TENANT,
      ordenCompraId: ORDEN,
      origen: "correo",
    });
    expect(m.loteFindMany.mock.calls.length).toBe(0);
  });

  it("una ruta que sale del directorio de órdenes se rechaza", async () => {
    const doc = documento();
    doc.ruta = "../../fuera.pdf";
    m.docFind.mockResolvedValue(doc);
    expect((await run()).estado).toBe("no_asociable");
  });
});
