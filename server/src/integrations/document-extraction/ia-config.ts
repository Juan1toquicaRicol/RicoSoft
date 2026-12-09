import { GoogleGenAI } from "@google/genai";
import { GeminiExtractorIa, type ClienteGenerativo } from "./gemini-extractor-ia";
import { GeminiConsultorIa, type ConsultorIa } from "./gemini-consulta-ia";
import type { ExtractorIa } from "./extractor-ia-schema";

/**
 * Configuración del extractor opcional con Gemini (ver plan de importaciones).
 * Apagado por defecto. Sin IMPORTACIONES_IA_EXTRACTOR_ENABLED="true" Y sin
 * GEMINI_API_KEY el sistema se comporta exactamente como antes (solo reglas).
 * La clave se lee del entorno del servidor; nunca se registra ni se expone.
 */
export const MODELO_EXTRACTOR_POR_DEFECTO = "gemini-3.5-flash-lite";

export interface ConfigExtractorIa {
  habilitado: boolean;
  modelo: string;
  timeoutMs: number;
  maxIntentos: number;
  maxDocumentosPorCiclo: number;
  /** Solo para construir el cliente; no se incluye en logs ni respuestas. */
  apiKey: string;
}

const entero = (v: string | undefined, porDefecto: number): number => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : porDefecto;
};

export function leerConfigExtractorIa(env: NodeJS.ProcessEnv = process.env): ConfigExtractorIa {
  const apiKey = (env.GEMINI_API_KEY ?? "").trim();
  return {
    habilitado: env.IMPORTACIONES_IA_EXTRACTOR_ENABLED === "true" && apiKey.length > 0,
    modelo: (env.GEMINI_EXTRACTOR_MODEL ?? "").trim() || MODELO_EXTRACTOR_POR_DEFECTO,
    timeoutMs: entero(env.GEMINI_EXTRACTOR_TIMEOUT_MS, 30_000),
    maxIntentos: entero(env.IMPORTACIONES_IA_MAX_INTENTOS, 3),
    maxDocumentosPorCiclo: entero(env.IMPORTACIONES_IA_MAX_DOCUMENTOS_POR_CICLO, 10),
    apiKey,
  };
}

/**
 * Devuelve el extractor, o null si la función está apagada o sin clave.
 * `fabricarCliente` permite inyectar un cliente en pruebas (sin red).
 */
export function crearExtractorIa(
  config: ConfigExtractorIa,
  fabricarCliente: (apiKey: string) => ClienteGenerativo = (apiKey) =>
    new GoogleGenAI({ apiKey }) as unknown as ClienteGenerativo,
): ExtractorIa | null {
  if (!config.habilitado) return null;
  return new GeminiExtractorIa(fabricarCliente(config.apiKey), {
    modelo: config.modelo,
    timeoutMs: config.timeoutMs,
  });
}

/**
 * Consultor de preguntas sobre una importación. Misma bandera y misma clave que el extractor
 * (IMPORTACIONES_IA_EXTRACTOR_ENABLED + GEMINI_API_KEY): apagado => null. Espera el doble de
 * tiempo que el extractor porque la respuesta es texto libre sobre un contexto largo.
 */
export function crearConsultorIa(
  config: ConfigExtractorIa,
  fabricarCliente: (apiKey: string) => ClienteGenerativo = (apiKey) =>
    new GoogleGenAI({ apiKey }) as unknown as ClienteGenerativo,
): ConsultorIa | null {
  if (!config.habilitado) return null;
  return new GeminiConsultorIa(fabricarCliente(config.apiKey), {
    modelo: config.modelo,
    timeoutMs: config.timeoutMs * 2,
  });
}
