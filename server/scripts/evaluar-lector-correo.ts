/**
 * Mide el lector de correos con IA (Gemini).
 *
 *   npx tsx scripts/evaluar-lector-correo.ts                          # casos SINTÉTICOS
 *   npx tsx scripts/evaluar-lector-correo.ts --repeticiones 3
 *   npx tsx scripts/evaluar-lector-correo.ts --archivo <casos.json> --confirmo-envio-a-google
 *
 * <casos.json> es una lista con la forma de CasoCorreo (correos reales ya revisados por una
 * persona). Guárdalo en server/uploads/, que no se versiona.
 */
import "dotenv/config";
import fs from "fs";
import {
  crearLectorCorreoIa,
  leerConfigExtractorIa,
} from "../src/integrations/document-extraction/ia-config";
import { ExtractorIaError } from "../src/integrations/document-extraction/extractor-ia-schema";
import {
  CASOS_CORREO,
  type CasoCorreo,
} from "../src/integrations/document-extraction/evals/casos-correo";
import {
  calificarCaso,
  sumarNotas,
  type NotaCaso,
} from "../src/integrations/document-extraction/evals/evaluar-lectura-correo";

const PAUSA_MS = 5_000;
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const args = process.argv.slice(2);
const valor = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};

(async () => {
  const archivo = valor("--archivo");
  if (archivo && !args.includes("--confirmo-envio-a-google")) {
    console.error("--archivo envía correos reales a Google. Repite con --confirmo-envio-a-google.");
    process.exit(1);
  }
  const casos: CasoCorreo[] = archivo ? JSON.parse(fs.readFileSync(archivo, "utf8")) : CASOS_CORREO;
  const config = leerConfigExtractorIa();
  if (!config.apiKey) {
    console.error("No hay GEMINI_API_KEY en el entorno de este servidor.");
    process.exit(1);
  }
  const lector = crearLectorCorreoIa({ ...config, habilitado: true })!;
  const repeticiones = Math.max(1, Number(valor("--repeticiones") ?? 1) || 1);

  const notas: NotaCaso[] = [];
  const modelos = new Map<string, number>();
  let errores = 0;
  const inicio = Date.now();
  for (const c of casos) {
    for (let i = 0; i < repeticiones; i++) {
      // La clave tiene un límite por minuto: se espacia y se reintenta si responde "cuota".
      for (let intento = 1; ; intento++) {
        await esperar(PAUSA_MS);
        try {
          const r = await lector.leer({
            asunto: c.asunto,
            texto: c.texto,
            fecha: new Date(c.fecha),
            contexto: c.contexto,
          });
          modelos.set(r.modelo, (modelos.get(r.modelo) ?? 0) + 1);
          const nota = calificarCaso(c, r.avisos);
          notas.push(nota);
          if (nota.fallas.length) console.log(`✗ ${c.id}: ${nota.fallas.join("; ")}`);
          break;
        } catch (error) {
          const codigo = error instanceof ExtractorIaError ? error.codigo : "api";
          if ((codigo === "cuota" || codigo === "sobrecarga") && intento < 4) {
            await esperar(30_000);
            continue;
          }
          errores += 1;
          console.log(`! ${c.id}: error de la API (${codigo})`);
          break;
        }
      }
    }
  }

  const t = sumarNotas(notas);
  const bien = notas.filter((n) => n.fallas.length === 0).length;
  console.log(`\nCorreos leídos sin ningún error: ${bien}/${notas.length}`);
  console.log(`Avisos encontrados: ${t.encontrados}/${t.esperados} · falsos: ${t.falsos}`);
  console.log(`Fechas correctas: ${t.fechasBien}/${t.fechasEsperadas}`);
  console.log(`Datos sueltos (contenedor, buque, valor): ${t.datosBien}/${t.datosEsperados}`);
  console.log(`Modelos usados: ${[...modelos].map(([m, n]) => `${m} x${n}`).join(", ")}`);
  console.log(`Errores de API: ${errores} · ${Math.round((Date.now() - inicio) / 1000)} s`);
})();
