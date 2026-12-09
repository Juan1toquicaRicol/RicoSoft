import { describe, expect, it, vi } from "vitest";
import { crearExtractorIa, leerConfigExtractorIa, MODELO_EXTRACTOR_POR_DEFECTO } from "./ia-config";

describe("leerConfigExtractorIa", () => {
  it("apagado por defecto aunque haya clave", () => {
    const c = leerConfigExtractorIa({ GEMINI_API_KEY: "clave-prueba" } as NodeJS.ProcessEnv);
    expect(c.habilitado).toBe(false);
  });

  it("sin clave queda apagado aunque la bandera esté en true", () => {
    const c = leerConfigExtractorIa({
      IMPORTACIONES_IA_EXTRACTOR_ENABLED: "true",
    } as NodeJS.ProcessEnv);
    expect(c.habilitado).toBe(false);
  });

  it("encendido solo con bandera true y clave no vacía", () => {
    const c = leerConfigExtractorIa({
      IMPORTACIONES_IA_EXTRACTOR_ENABLED: "true",
      GEMINI_API_KEY: "  clave-prueba  ",
    } as NodeJS.ProcessEnv);
    expect(c.habilitado).toBe(true);
    expect(c.apiKey).toBe("clave-prueba");
  });

  it("usa valores por defecto y descarta valores no válidos", () => {
    const c = leerConfigExtractorIa({
      GEMINI_EXTRACTOR_TIMEOUT_MS: "-5",
      IMPORTACIONES_IA_MAX_INTENTOS: "abc",
      IMPORTACIONES_IA_MAX_DOCUMENTOS_POR_CICLO: "0",
    } as NodeJS.ProcessEnv);
    expect(c.modelo).toBe(MODELO_EXTRACTOR_POR_DEFECTO);
    expect(c.timeoutMs).toBe(30_000);
    expect(c.maxIntentos).toBe(3);
    expect(c.maxDocumentosPorCiclo).toBe(10);
  });
});

describe("crearExtractorIa", () => {
  it("devuelve null y no construye cliente cuando está apagado", () => {
    const fabricar = vi.fn();
    const config = leerConfigExtractorIa({} as NodeJS.ProcessEnv);
    expect(crearExtractorIa(config, fabricar)).toBeNull();
    expect(fabricar).not.toHaveBeenCalled();
  });

  it("construye el extractor con el modelo configurado cuando está encendido", () => {
    const fabricar = vi.fn(() => ({ models: { generateContent: vi.fn() } }));
    const config = leerConfigExtractorIa({
      IMPORTACIONES_IA_EXTRACTOR_ENABLED: "true",
      GEMINI_API_KEY: "clave-prueba",
      GEMINI_EXTRACTOR_MODEL: "modelo-x",
    } as NodeJS.ProcessEnv);
    const extractor = crearExtractorIa(config, fabricar);
    expect(extractor).not.toBeNull();
    expect(extractor?.modelo).toBe("modelo-x");
    expect(fabricar).toHaveBeenCalledWith("clave-prueba");
  });
});
