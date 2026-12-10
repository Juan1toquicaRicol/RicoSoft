/**
 * Evaluación de la lectura de IA (Gemini) de documentos de transporte.
 *
 *   npx tsx scripts/evaluar-extractor-ia.ts                       # casos SINTÉTICOS (sin datos reales)
 *   npx tsx scripts/evaluar-extractor-ia.ts --repeticiones 3       # mide estabilidad
 *   npx tsx scripts/evaluar-extractor-ia.ts --orden <id> --confirmo-envio-a-google [--esperados f.json]
 *
 * El modo --orden envía a Google los PDF de correo de esa orden (los mismos que ya procesa el
 * extractor en producción): exige la bandera explícita. Cada documento se espera NEGATIVO
 * ("no debe proponerse nada") salvo los que --esperados mapee por nombre de archivo:
 *   { "COMODATO.pdf": { "tipo": "comodato_contenedor", "fecha": "2026-12-07", "bl": "…", "debeProponer": true } }
 *
 * No imprime la clave ni el contenido de los documentos; solo clasificación, fecha, BL y confianza.
 * Las métricas salen del MISMO barrido de umbrales para decidir si 0.9 es adecuado.
 */
import "dotenv/config";
import fs from "fs";
import path from "path";
import { prisma } from "../src/config/prisma";
import {
  crearExtractorIa,
  leerConfigExtractorIa,
} from "../src/integrations/document-extraction/ia-config";
import { ExtractorIaError } from "../src/integrations/document-extraction/extractor-ia-schema";
import { CASOS_SINTETICOS } from "../src/integrations/document-extraction/evals/casos-sinteticos";
import { crearPdfSintetico } from "../src/integrations/document-extraction/evals/pdf-sintetico";
import {
  UMBRAL_PRODUCCION,
  barridoUmbrales,
  observadoDesdeExtraccion,
  umbralMinimoSeguro,
  veredicto,
  type EsperadoIa,
  type ObservadoIa,
} from "../src/integrations/document-extraction/evals/evaluar-extraccion-ia";
import { UPLOADS_DIR_ORDENES_COMPRA_INTL } from "../src/middleware/upload.middleware";

const args = process.argv.slice(2);
const valor = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const NEG: EsperadoIa = { tipo: null, fecha: null, bl: null, debeProponer: false };

interface Entrada {
  id: string;
  pdf: Buffer;
  esperado: EsperadoIa;
  soporte?: string | null;
}

async function cargarEntradas(): Promise<Entrada[]> {
  const ordenId = valor("--orden");
  if (!ordenId) {
    return CASOS_SINTETICOS.map((c) => ({
      id: c.id,
      pdf: crearPdfSintetico(c.lineas),
      esperado: c.esperado,
      soporte: c.soporte,
    }));
  }
  if (!args.includes("--confirmo-envio-a-google")) {
    console.error(
      "El modo --orden envía PDF reales a Google. Repite con --confirmo-envio-a-google.",
    );
    process.exit(1);
  }
  const esperados: Record<string, EsperadoIa> = valor("--esperados")
    ? JSON.parse(fs.readFileSync(valor("--esperados")!, "utf8"))
    : {};
  const docs = await prisma.ordenCompraIntlDocumento.findMany({
    where: { ordenCompraId: ordenId, origen: "correo", mime: "application/pdf" },
    select: { nombreOriginal: true, ruta: true },
    orderBy: { createdAt: "asc" },
  });
  const base = path.resolve(UPLOADS_DIR_ORDENES_COMPRA_INTL);
  const salida: Entrada[] = [];
  for (const d of docs) {
    const ruta = path.resolve(base, d.ruta);
    if (!ruta.startsWith(base + path.sep)) continue; // nunca fuera del directorio de adjuntos
    if (!fs.existsSync(ruta)) continue;
    salida.push({
      id: d.nombreOriginal,
      pdf: fs.readFileSync(ruta),
      esperado: esperados[d.nombreOriginal] ?? NEG,
    });
  }
  return salida;
}

(async () => {
  const config = leerConfigExtractorIa();
  if (!config.apiKey) {
    console.error("No hay GEMINI_API_KEY en el entorno de este servidor.");
    process.exit(1);
  }
  // La evaluación fuerza el extractor encendido sin depender de la bandera de producción.
  const extractor = crearExtractorIa({ ...config, habilitado: true });
  if (!extractor) process.exit(1);

  const repeticiones = Math.max(1, Number(valor("--repeticiones") ?? 1) || 1);
  const entradas = await cargarEntradas();
  console.log(
    `Modelo: ${extractor.modelo} · casos: ${entradas.length} · repeticiones: ${repeticiones}\n`,
  );

  const medidos: Array<{ esperado: EsperadoIa; observado: ObservadoIa }> = [];
  let errores = 0;
  let soportesMal = 0;
  for (const e of entradas) {
    const lecturas: ObservadoIa[] = [];
    for (let i = 0; i < repeticiones; i++) {
      try {
        const extraccion = await extractor.extraer(e.pdf);
        const obs = observadoDesdeExtraccion(extraccion);
        if (e.soporte !== undefined) {
          const leido = extraccion.datos_extraidos.tipo_documento_soporte;
          if (leido !== e.soporte) soportesMal += 1;
          console.log(
            `${leido === e.soporte ? "soporte_ok" : "soporte_MAL"}  ${e.id}: ${leido ?? "null"}`,
          );
        }
        lecturas.push(obs);
        medidos.push({ esperado: e.esperado, observado: obs });
      } catch (error) {
        errores += 1;
        const codigo = error instanceof ExtractorIaError ? error.codigo : "api";
        console.log(`  ! ${e.id}: error de la API (${codigo})`);
      }
    }
    for (const o of lecturas) {
      console.log(
        `${veredicto(e.esperado, o, UMBRAL_PRODUCCION).padEnd(18)} ${e.id.padEnd(34)} ` +
          `tipo=${o.tipo ?? "null"} fecha=${o.fecha ?? "null"} conf=${o.confianza} revision=${o.requiereRevision}`,
      );
    }
    const distintos = new Set(lecturas.map((o) => `${o.tipo}|${o.fecha}|${o.bl}`));
    if (distintos.size > 1) console.log(`  ~ ${e.id}: resultados INESTABLES entre repeticiones`);
  }

  const barrido = barridoUmbrales(medidos);
  console.log(
    "\numbral  propone-ok  rechazo-ok  falso-aceptado  dato-erroneo  falso-rechazado  precision  recall",
  );
  for (const m of barrido) {
    const p = (n: number | null) => (n === null ? "  n/a" : n.toFixed(2));
    console.log(
      `${String(m.umbral).padEnd(8)}${String(m.aciertoPropuesta).padEnd(12)}${String(m.aciertoRechazo).padEnd(12)}` +
        `${String(m.falsoAceptado).padEnd(16)}${String(m.datoErroneo).padEnd(14)}${String(m.falsoRechazado).padEnd(17)}${p(m.precision)}       ${p(m.recall)}`,
    );
  }
  console.log(
    `\nUmbral mínimo sin errores con efecto: ${umbralMinimoSeguro(barrido) ?? "ninguno"}`,
  );
  console.log(`Tipos de soporte equivocados: ${soportesMal}.`);
  console.log(`Umbral actual de producción: ${UMBRAL_PRODUCCION}. Errores de API: ${errores}.`);
  console.log("Nota: muestra pequeña; es una señal para decidir, no una calibración definitiva.");
  await prisma.$disconnect();
  process.exit(errores > 0 ? 2 : 0);
})();
