/**
 * Diagnóstico del extractor Gemini: muestra la CAUSA REAL de un fallo (que el extractor
 * oculta tras el código genérico "api"). Envía solo un texto sintético, ningún documento.
 * No imprime la clave (se redacta de cualquier mensaje).
 *
 * Uso: npx tsx scripts/diagnosticar-gemini.ts
 */
import "dotenv/config";
import fs from "fs";
import { GoogleGenAI } from "@google/genai";
import { leerConfigExtractorIa } from "../src/integrations/document-extraction/ia-config";
import {
  ESQUEMA_JSON_EXTRACCION_IA,
  ExtraccionIaSchema,
} from "../src/integrations/document-extraction/extractor-ia-schema";

(async () => {
  const config = leerConfigExtractorIa();
  const redactar = (t: string) => (config.apiKey ? t.split(config.apiKey).join("[CLAVE]") : t);
  console.log(
    `Habilitado: ${config.habilitado} · modelo: ${config.modelo} · timeout: ${config.timeoutMs} ms`,
  );
  if (!config.apiKey) {
    console.error("No hay GEMINI_API_KEY en el entorno de este servidor.");
    process.exit(1);
  }
  const cliente = new GoogleGenAI({ apiKey: config.apiKey });
  // Opcional: ruta de un PDF real para reproducir exactamente el envío del extractor.
  const rutaPdf = process.argv[2];
  const parteDocumento = rutaPdf
    ? {
        inlineData: {
          mimeType: "application/pdf",
          data: fs.readFileSync(rutaPdf).toString("base64"),
        },
      }
    : {
        text: "Documento de prueba. Certificado de fletes. B/L: TEST1234567. Naviera: PRUEBA LINE. Extrae los datos según el esquema.",
      };
  if (rutaPdf) console.log(`Enviando PDF de ${Math.round(fs.statSync(rutaPdf).size / 1024)} KB`);
  const inicio = Date.now();
  try {
    const r = await cliente.models.generateContent({
      model: config.modelo,
      contents: [
        {
          role: "user",
          parts: [
            parteDocumento,
            { text: "Extrae los datos del documento adjunto según el esquema." },
          ],
        },
      ],
      config: {
        temperature: 0,
        responseMimeType: "application/json",
        responseJsonSchema: ESQUEMA_JSON_EXTRACCION_IA,
        httpOptions: { timeout: config.timeoutMs },
        abortSignal: AbortSignal.timeout(config.timeoutMs),
      },
    });
    console.log(`Llamada a la API: OK (${Date.now() - inicio} ms)`);
    const texto = r.text?.trim() ?? "";
    console.log(`Texto devuelto: ${texto.length} caracteres`);
    let json: unknown;
    try {
      json = JSON.parse(texto);
    } catch {
      console.error(
        "Fallo: la respuesta no es JSON válido (json_invalido). Inicio:",
        redactar(texto.slice(0, 300)),
      );
      process.exit(2);
    }
    const v = ExtraccionIaSchema.safeParse(json);
    if (v.success) console.log("Validación Zod: OK");
    else
      console.error(
        "Fallo de validación Zod (esquema_invalido):",
        JSON.stringify(v.error.issues.slice(0, 5), null, 2),
      );
  } catch (error) {
    const e = error as { name?: string; status?: number; message?: string };
    console.error(
      `Fallo en la API (código api) tras ${Date.now() - inicio} ms: ${e.name ?? "Error"} · status ${e.status ?? "?"}`,
    );
    console.error(redactar(String(e.message ?? error)).slice(0, 800));
    process.exit(3);
  }
})();
