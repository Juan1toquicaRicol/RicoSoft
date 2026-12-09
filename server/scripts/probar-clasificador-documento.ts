/**
 * Prueba el clasificador de documentos de correo con un PDF real, SIN base de datos
 * y SIN enviar nada fuera. Muestra la clasificación y los datos que leería el sistema.
 *
 * Uso:
 *   npx tsx scripts/probar-clasificador-documento.ts ruta\al\archivo.pdf
 */
import fs from "fs";
import path from "path";
import { extraerTextoPdf } from "../src/integrations/document-extraction/pdf-text";
import { analizarDocumentoImportacion } from "../src/integrations/document-extraction/analizador-documentos-importacion";

(async () => {
  const ruta = process.argv[2];
  if (!ruta) {
    console.error(
      "Indica la ruta de un PDF. Ejemplo: npx tsx scripts/probar-clasificador-documento.ts C:\\docs\\bl.pdf",
    );
    process.exit(1);
  }
  const archivo = path.resolve(ruta);
  if (!fs.existsSync(archivo)) {
    console.error(`No existe el archivo: ${archivo}`);
    process.exit(1);
  }

  const { textoCompleto } = await extraerTextoPdf(fs.readFileSync(archivo));
  const analisis = analizarDocumentoImportacion(textoCompleto);

  console.log(`Archivo: ${path.basename(archivo)}`);
  console.log(`Caracteres de texto extraído: ${textoCompleto.length}`);
  console.log(`Clasificación: ${analisis.clasificacion}`);
  console.log(`Legible: ${analisis.legible ? "sí" : "no"}`);
  console.log("Datos leídos:", JSON.stringify(analisis.datos, null, 2));
  if (analisis.clasificacion === "Documento de correo") {
    console.log(
      "\nNota: el texto no coincide con ningún tipo conocido. Si es un BL, revisa que el PDF tenga capa de texto y que el título diga BILL OF LADING o similar.",
    );
  }
  if (analisis.clasificacion === "Documento ilegible (OCR)") {
    console.log(
      "\nNota: el PDF no tiene texto legible (escaneado). El sistema no lo puede leer sin OCR.",
    );
  }
})().catch((error) => {
  console.error("Error al analizar el PDF:", error instanceof Error ? error.message : error);
  process.exit(1);
});
