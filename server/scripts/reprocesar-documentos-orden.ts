/**
 * Vuelve a leer los documentos de correo YA adjuntados a una orden (p. ej. tras corregir una
 * regla de lectura) y los pasa por la distribución normal: expediente, embarque, pagos y hitos.
 * Reintenta además la lectura de IA de los que fallaron. La distribución nunca pisa datos
 * existentes y omite lo que ya tenía destino.
 *
 *   npx tsx scripts/reprocesar-documentos-orden.ts IMP-2026-020              # simulacro
 *   npx tsx scripts/reprocesar-documentos-orden.ts IMP-2026-020 --aplicar [--respaldo ruta.json]
 */
import "dotenv/config";
import fs from "fs";
import path from "path";
import { prisma } from "../src/config/prisma";
import { UPLOADS_DIR_ORDENES_COMPRA_INTL } from "../src/middleware/upload.middleware";
import { extraerTextoPdf } from "../src/integrations/document-extraction/pdf-text";
import { analizarDocumentoImportacion } from "../src/integrations/document-extraction/analizador-documentos-importacion";
import {
  crearExtractorIa,
  leerConfigExtractorIa,
} from "../src/integrations/document-extraction/ia-config";
import { distribuirDocumentosDeCorreo } from "../src/modules/importaciones/importaciones-distribucion-correo";
import { enriquecerDocumentosConIa } from "../src/modules/importaciones/importaciones-ia-enriquecimiento";
import { registrarHitoTransitoDesdeIa } from "../src/modules/importaciones/importaciones-hito-transito-ia";
import type { AdjuntoCandidato } from "../src/modules/importaciones/importaciones-documentacion-gmail";

(async () => {
  const numeroOrden = process.argv[2];
  const aplicar = process.argv.includes("--aplicar");
  const iRespaldo = process.argv.indexOf("--respaldo");
  const ordenes = await prisma.ordenCompraIntl.findMany({
    where: { numeroOrden, eliminado: false },
    select: { id: true, tenantId: true },
  });
  if (ordenes.length !== 1) {
    console.error(`Se esperaba exactamente una orden ${numeroOrden}; hay ${ordenes.length}.`);
    process.exit(1);
  }
  const { id: ordenId, tenantId } = ordenes[0];
  const docs = await prisma.ordenCompraIntlDocumento.findMany({
    where: { tenantId, ordenCompraId: ordenId, origen: "correo", mime: "application/pdf" },
    orderBy: { createdAt: "asc" },
  });

  if (aplicar && iRespaldo >= 0) {
    const lotes = await prisma.loteImportacion.findMany({
      where: { tenantId, ordenCompraId: ordenId },
      include: { hitos: true, contenedores: true, expediente: true },
    });
    fs.writeFileSync(process.argv[iRespaldo + 1], JSON.stringify({ lotes, docs }, null, 2));
    console.log("Respaldo previo escrito.");
  }

  const base = path.resolve(UPLOADS_DIR_ORDENES_COMPRA_INTL);
  const candidatos: AdjuntoCandidato[] = [];
  for (const d of docs) {
    const ruta = path.resolve(base, d.ruta);
    if (!ruta.startsWith(base + path.sep) || !fs.existsSync(ruta) || !d.hashSha256) continue;
    const contenido = fs.readFileSync(ruta);
    let texto = "";
    try {
      texto = (await extraerTextoPdf(contenido)).textoCompleto.slice(0, 30_000);
    } catch {
      texto = "";
    }
    const analisis = analizarDocumentoImportacion(texto);
    console.log(
      `${d.nombreOriginal.padEnd(40)} ${analisis.clasificacion} ${JSON.stringify(analisis.datos)}`,
    );
    candidatos.push({
      mensajeId: d.origenMensajeId ?? "",
      remitente: d.origenRemitente ?? "",
      asunto: d.origenAsunto ?? "",
      fecha: d.origenFecha?.toISOString() ?? "",
      nombre: d.nombreOriginal,
      mime: d.mime,
      contenido,
      sha256: d.hashSha256,
      analisis,
    });
    if (aplicar) {
      let previo: Record<string, unknown> = {};
      try {
        previo = d.datosExtraidos ? JSON.parse(d.datosExtraidos) : {};
      } catch {
        previo = {};
      }
      await prisma.ordenCompraIntlDocumento.updateMany({
        where: { id: d.id, tenantId },
        data: {
          datosExtraidos: JSON.stringify({
            ...previo,
            clasificacion: analisis.clasificacion,
            legible: analisis.legible,
            datos: analisis.datos,
          }),
        },
      });
    }
  }

  if (!aplicar) {
    console.log("\nSimulacro: no se escribió nada. Repite con --aplicar.");
    await prisma.$disconnect();
    return;
  }

  const distribucion = await distribuirDocumentosDeCorreo({
    tenantId,
    ordenId,
    actorId: null,
    actorNombre: "Sistema (reproceso)",
    candidatos,
    capacidades: { transito: true, pagos: true },
  });
  console.log("\nDistribución:", JSON.stringify(distribucion, null, 2));

  const config = leerConfigExtractorIa();
  const extractor = crearExtractorIa(config);
  if (extractor) {
    const ia = await enriquecerDocumentosConIa(tenantId, ordenId, {
      extractor,
      maxIntentos: config.maxIntentos,
      presupuesto: { restantes: candidatos.length },
    });
    console.log("Lectura IA:", JSON.stringify(ia));
    console.log("Hitos por IA:", await registrarHitoTransitoDesdeIa(tenantId, ordenId));
  }
  await prisma.$disconnect();
})();
