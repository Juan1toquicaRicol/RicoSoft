import fs from "fs";
import path from "path";
import { prisma } from "../../config/prisma";
import { UPLOADS_DIR_ORDENES_COMPRA_INTL } from "../../middleware/upload.middleware";
import { analizarDocumentoImportacion } from "../../integrations/document-extraction/analizador-documentos-importacion";
import { extraerTextoPdf } from "../../integrations/document-extraction/pdf-text";

const SIN_RECONOCER = "Documento de correo";

/**
 * Un PDF se clasifica al llegar; si las reglas aprenden después su formato, quedaría para
 * siempre «sin reconocer». Aquí se releen los archivos guardados y se corrige SOLO su tipo y
 * sus datos: no archiva, no registra pagos ni cambia fechas. Un tipo ya reconocido (o
 * confirmado por una persona) no se toca.
 */
export async function reconocerDocumentosGuardados(
  tenantId: string,
  ordenId: string,
  directorio: string = UPLOADS_DIR_ORDENES_COMPRA_INTL,
): Promise<number> {
  const documentos = await prisma.ordenCompraIntlDocumento.findMany({
    where: {
      tenantId,
      ordenCompraId: ordenId,
      origen: "correo",
      mime: "application/pdf",
      datosExtraidos: { contains: `"clasificacion":"${SIN_RECONOCER}"` },
    },
    select: { id: true, ruta: true, datosExtraidos: true },
  });

  const base = path.resolve(directorio);
  let reconocidos = 0;
  for (const doc of documentos) {
    try {
      const ruta = path.resolve(base, doc.ruta);
      if (!ruta.startsWith(base + path.sep)) continue;
      const { textoCompleto } = await extraerTextoPdf(await fs.promises.readFile(ruta));
      const a = analizarDocumentoImportacion(textoCompleto);
      if (!a.legible || a.clasificacion === SIN_RECONOCER) continue;

      const datos = JSON.parse(doc.datosExtraidos!) as Record<string, unknown>;
      if (datos.clasificacion !== SIN_RECONOCER) continue;
      await prisma.ordenCompraIntlDocumento.updateMany({
        // Si otro proceso lo cambió mientras se leía, no se pisa.
        where: { id: doc.id, tenantId, datosExtraidos: doc.datosExtraidos },
        data: {
          datosExtraidos: JSON.stringify({
            ...datos,
            clasificacion: a.clasificacion,
            legible: true,
            datos: a.datos,
          }),
        },
      });
      reconocidos += 1;
    } catch (error) {
      console.error(`No se pudo releer el documento ${doc.id}:`, (error as Error).message);
    }
  }
  return reconocidos;
}
