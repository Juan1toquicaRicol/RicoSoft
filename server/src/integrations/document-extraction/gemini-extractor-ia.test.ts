import { describe, expect, it, vi } from "vitest";
import { GeminiExtractorIa, type ClienteGenerativo } from "./gemini-extractor-ia";
import { ExtractorIaError, type ExtraccionIa } from "./extractor-ia-schema";

const CLAVE = "CLAVE-SECRETA-NO-DEBE-APARECER";

const extraccionValida = (): ExtraccionIa => ({
  clasificacion: "documento",
  referencia_operacion: { orden_o_po: null, bl: "MAEU123456", contenedor: null },
  datos_extraidos: {
    bl: "MAEU123456",
    contenedores: null,
    naviera: "Maersk",
    fletes: null,
    dim: null,
    pagos: null,
    ubicacion_o_etapa: null,
    fecha_hito_real: null,
    fecha_comprometida: null,
    quien_tenia_el_turno: null,
    insumo_nuestro_a_tiempo: null,
    fecha_entrega_insumo_interno: null,
    pendientes: null,
    costos: null,
  },
  evidencia_y_confianza: { confianza: 0.8, requiere_revision_humana: false, motivo_revision: null },
});

function clienteQueResponde(respuesta: () => Promise<{ text?: string }>) {
  const generateContent = vi.fn(respuesta);
  const cliente: ClienteGenerativo = { models: { generateContent } };
  return { cliente, generateContent };
}

const pdf = Buffer.from("%PDF-1.4 contenido de prueba");

describe("GeminiExtractorIa", () => {
  it("devuelve la extracción válida y envía PDF en base64 con el esquema y temperatura 0", async () => {
    const { cliente, generateContent } = clienteQueResponde(async () => ({
      text: JSON.stringify(extraccionValida()),
    }));
    const extractor = new GeminiExtractorIa(cliente, { modelo: "modelo-prueba", timeoutMs: 5000 });

    const r = await extractor.extraer(pdf);

    expect(r.datos_extraidos.bl).toBe("MAEU123456");
    const params = generateContent.mock.calls[0][0] as any;
    expect(params.model).toBe("modelo-prueba");
    expect(params.contents[0].parts[0].inlineData.data).toBe(pdf.toString("base64"));
    expect(params.config.temperature).toBe(0);
    expect(params.config.responseMimeType).toBe("application/json");
    expect(params.config.responseJsonSchema).toBeDefined();
    expect(params.config.abortSignal).toBeInstanceOf(AbortSignal);
  });

  it("fuerza revisión humana si la propuesta trae atribución", async () => {
    const e = extraccionValida();
    e.datos_extraidos.quien_tenia_el_turno = "Proveedor";
    const { cliente } = clienteQueResponde(async () => ({ text: JSON.stringify(e) }));
    const r = await new GeminiExtractorIa(cliente, { modelo: "m", timeoutMs: 5000 }).extraer(pdf);
    expect(r.evidencia_y_confianza.requiere_revision_humana).toBe(true);
  });

  it("JSON inválido => error json_invalido", async () => {
    const { cliente } = clienteQueResponde(async () => ({ text: "{no es json" }));
    await expect(new GeminiExtractorIa(cliente, { modelo: "m", timeoutMs: 5000 }).extraer(pdf)).rejects.toMatchObject({
      codigo: "json_invalido",
    });
  });

  it("JSON que no cumple el esquema => error esquema_invalido", async () => {
    const { cliente } = clienteQueResponde(async () => ({ text: JSON.stringify({ clasificacion: "x" }) }));
    await expect(new GeminiExtractorIa(cliente, { modelo: "m", timeoutMs: 5000 }).extraer(pdf)).rejects.toMatchObject({
      codigo: "esquema_invalido",
    });
  });

  it("respuesta vacía => error respuesta_vacia", async () => {
    const { cliente } = clienteQueResponde(async () => ({ text: "   " }));
    await expect(new GeminiExtractorIa(cliente, { modelo: "m", timeoutMs: 5000 }).extraer(pdf)).rejects.toMatchObject({
      codigo: "respuesta_vacia",
    });
  });

  it("error de la API => error api sin filtrar la clave ni el detalle", async () => {
    const { cliente } = clienteQueResponde(async () => {
      throw new Error(`fallo con clave ${CLAVE}`);
    });
    const error = await new GeminiExtractorIa(cliente, { modelo: "m", timeoutMs: 5000 })
      .extraer(pdf)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ExtractorIaError);
    expect((error as ExtractorIaError).codigo).toBe("api");
    expect((error as Error).message).not.toContain(CLAVE);
  });
});
