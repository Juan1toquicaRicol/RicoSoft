import { beforeEach, describe, expect, it, vi } from "vitest";
import { ExtractorIaError } from "../../integrations/document-extraction/extractor-ia-schema";
import type { ConsultorIa } from "../../integrations/document-extraction/gemini-consulta-ia";

const m = vi.hoisted(() => ({
  ordenFind: vi.fn(),
  audFind: vi.fn(),
  audCreate: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
  prisma: {
    ordenCompraIntl: { findFirst: m.ordenFind },
    auditoria: { findMany: m.audFind, create: m.audCreate },
  },
}));

import {
  ACCION_CONSULTA_IA,
  consultarConIa,
  mensajeErrorConsultaIa,
} from "./importaciones-consulta-ia";

const TENANT = "tenant-a";
const ORDEN = "orden-1";

const filaOrden = () => ({
  numeroOrden: "IMP-2026-018",
  codigo: null,
  estado: "Confirmada",
  fechaOrden: new Date("2026-10-01"),
  incoterm: "FOB",
  lugarPactado: null,
  proveedorExtranjero: "MEGA PLAST",
  paisOrigen: "Vietnam",
  moneda: "USD",
  formaPago: null,
  condicionPago: null,
  valorEstimadoTotal: "100.50",
  fechaRequeridaLlegada: null,
  fechaEstimadaCierre: null,
  fechaCierre: null,
  observaciones: null,
  responsableUsuario: { nombre: "Ana" },
  items: [],
  lotes: [],
  actividades: [],
  novedades: [],
  pagos: [
    {
      concepto: "Pago",
      valor: "53.55",
      moneda: "USD",
      estado: "Pagado",
      fechaVencimiento: null,
      fechaPago: null,
      observaciones: null,
    },
  ],
  documentos: [
    {
      nombreOriginal: "a.pdf",
      tipo: "Otros",
      origen: "correo",
      origenFecha: null,
      createdAt: new Date("2026-12-09"),
      datosExtraidos: JSON.stringify({
        clasificacion: "Certificado de fletes",
        datos: { BL: "100GX21391" },
        destinos: ["Embarque"],
        extraccion_ia: {
          estado: "ok",
          resultado: {
            datos_extraidos: { bl: "100GX21391" },
            evidencia_y_confianza: {
              confianza: 0.9,
              requiere_revision_humana: false,
              motivo_revision: null,
            },
          },
          discrepancias: [],
        },
      }),
    },
  ],
  historial: [
    {
      createdAt: new Date("2026-12-02"),
      actor: "Sistema",
      accion: "Segundo",
      detalle: null,
      etapa: null,
      origen: "Sistema",
      responsable: null,
    },
    {
      createdAt: new Date("2026-12-01"),
      actor: "Ana",
      accion: "Primero",
      detalle: null,
      etapa: null,
      origen: "Manual",
      responsable: null,
    },
  ],
});

const consultorOk = (
  texto = "Respuesta de prueba",
): ConsultorIa & { responder: ReturnType<typeof vi.fn> } => ({
  modelo: "falso",
  responder: vi.fn(async () => texto),
});

const entrada = { pregunta: "¿Qué pasó con el BL?", historial: [] };
const opts = (consultor: ConsultorIa | null) => ({
  actorId: "u1",
  consultor,
  ahora: new Date("2026-12-10T12:00:00Z"),
});

beforeEach(() => {
  vi.clearAllMocks();
  m.ordenFind.mockResolvedValue(filaOrden());
  m.audFind.mockResolvedValue([{ createdAt: new Date("2026-12-09"), accion: "X", detalle: "y" }]);
  m.audCreate.mockResolvedValue({});
});

describe("consultarConIa", () => {
  it("responde con el contexto de la orden y deja la pregunta al final", async () => {
    const c = consultorOk();
    const r = await consultarConIa(TENANT, ORDEN, entrada, opts(c));
    expect(r).toEqual({ estado: "ok", respuesta: "Respuesta de prueba", modelo: "falso" });
    const sol = c.responder.mock.calls[0][0];
    expect(sol.pregunta).toBe("¿Qué pasó con el BL?");
    expect(sol.contexto).toContain("IMP-2026-018");
    expect(sol.contexto).toContain("100GX21391");
    expect(sol.contexto).toContain("Pago: 53.55 USD · Pagado");
    // El historial llega en orden cronológico aunque se consulte del más reciente al más antiguo.
    expect(sol.contexto.indexOf("Primero")).toBeLessThan(sol.contexto.indexOf("Segundo"));
  });

  it("aísla por tenant: la orden y la auditoría se consultan con el tenant autenticado", async () => {
    await consultarConIa(TENANT, ORDEN, entrada, opts(consultorOk()));
    expect(m.ordenFind.mock.calls[0][0].where).toMatchObject({
      id: ORDEN,
      tenantId: TENANT,
      eliminado: false,
    });
    expect(m.audFind.mock.calls[0][0].where).toMatchObject({
      tenantId: TENANT,
      entidadTipo: "OrdenCompraIntl",
      entidadId: ORDEN,
    });
  });

  it("no pide a la base de datos rutas de archivos ni evidencias", async () => {
    await consultarConIa(TENANT, ORDEN, entrada, opts(consultorOk()));
    const texto = JSON.stringify(m.ordenFind.mock.calls[0][0].select);
    expect(texto).not.toMatch(/evidencia|comprobante|"ruta"|"nit"/i);
  });

  it("orden de otro tenant o inexistente: sin_orden, no llama a la IA y no audita", async () => {
    m.ordenFind.mockResolvedValue(null);
    const c = consultorOk();
    expect(await consultarConIa("tenant-b", ORDEN, entrada, opts(c))).toEqual({
      estado: "sin_orden",
    });
    expect(c.responder).not.toHaveBeenCalled();
    expect(m.audCreate).not.toHaveBeenCalled();
  });

  it("apagada: responde apagada sin llamar a nadie", async () => {
    expect(await consultarConIa(TENANT, ORDEN, entrada, opts(null))).toEqual({ estado: "apagada" });
    expect(m.audCreate).not.toHaveBeenCalled();
  });

  it("falla del proveedor: devuelve el código, sin auditar como enviado", async () => {
    const c = consultorOk();
    c.responder.mockRejectedValue(new ExtractorIaError("cuota"));
    expect(await consultarConIa(TENANT, ORDEN, entrada, opts(c))).toEqual({
      estado: "error",
      codigo: "cuota",
    });
    expect(m.audCreate).not.toHaveBeenCalled();
  });

  it("audita quién consultó, pero NO guarda la pregunta ni la respuesta", async () => {
    const pregunta = "dato secreto de la pregunta";
    await consultarConIa(
      TENANT,
      ORDEN,
      { pregunta, historial: [] },
      opts(consultorOk("respuesta secreta")),
    );
    const data = m.audCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      tenantId: TENANT,
      usuarioId: "u1",
      accion: ACCION_CONSULTA_IA,
      entidadId: ORDEN,
    });
    expect(JSON.stringify(data)).not.toContain("dato secreto");
    expect(JSON.stringify(data)).not.toContain("respuesta secreta");
    expect(JSON.parse(data.datosNuevos)).toEqual({
      modelo: "falso",
      caracteresPregunta: pregunta.length,
    });
  });

  it("si falla la auditoría, la persona igual recibe su respuesta", async () => {
    m.audCreate.mockRejectedValue(new Error("bd caída"));
    expect((await consultarConIa(TENANT, ORDEN, entrada, opts(consultorOk()))).estado).toBe("ok");
  });
});

describe("mensajeErrorConsultaIa", () => {
  it("da un texto claro por causa y uno genérico si es desconocida, sin detalle técnico", () => {
    expect(mensajeErrorConsultaIa("cuota")).toContain("limitó");
    expect(mensajeErrorConsultaIa("credenciales")).toContain("administrador");
    expect(mensajeErrorConsultaIa("lo-que-sea")).toBe(
      "No se pudo consultar a la IA. Intenta de nuevo.",
    );
  });
});
