import crypto from "crypto";
import fs from "fs";
import path from "path";
import { prisma } from "../../config/prisma";
import {
  UPLOADS_DIR_ORDENES_COMPRA_INTL,
  detectarTipoRealPorMagicBytes,
} from "../../middleware/upload.middleware";
import type { AdjuntoCandidato, AdjuntoOmitido } from "./importaciones-documentacion-gmail";

/**
 * Guarda en la orden los adjuntos de correo que PERTENECEN a la importación
 * (ver `buscarHallazgosEnGmail`). Misma política que la subida manual (PDF/PNG/JPG/WEBP por
 * magic bytes) más .xlsx/.docx sin macros, solo desde correo, 10 MB, archivo bajo
 * uploads/ordenes-compra-intl/<ordenId>/ y acceso solo por el endpoint
 * autenticado. El tenant sale de la sesión; nunca de un dato externo.
 *
 * - Idempotente: el mismo contenido (SHA-256) no se adjunta dos veces a la orden
 *   (índice único filtrado en BD; ver migración 20261212100000).
 * - Atómico: documento + historial + auditoría en una sola transacción; si falla,
 *   se borra el archivo escrito.
 */

export const MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const MIME_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const TIPO_DOCUMENTO_CORREO = "Otros"; // tipo existente de la pestaña Documentos
export const ORIGEN_CORREO = "correo";
/** Lápida: un documento de correo eliminado a mano no se vuelve a adjuntar. */
export const ACCION_DOCUMENTO_CORREO_DESCARTADO = "IMPORTACION_DOCUMENTO_CORREO_DESCARTADO";
const EXTENSIONES: Record<string, string> = {
  [MIME_XLSX]: ".xlsx",
  [MIME_DOCX]: ".docx",
  "application/pdf": ".pdf",
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
};

const ETIQUETA_OFFICE: Record<string, string> = {
  [MIME_XLSX]: "Hoja de cálculo de correo",
  [MIME_DOCX]: "Documento Word de correo",
};

/**
 * Detecta un .xlsx/.docx por el contenido (ZIP con las carpetas propias de OOXML).
 * Solo para adjuntos de correo; la subida manual NO cambia. Rechaza cualquier
 * archivo con macros (vbaProject.bin) o con objetos OLE incrustados.
 */
export function detectarOfficeOoxml(buffer: Buffer): string | null {
  if (
    buffer.length < 30 ||
    buffer[0] !== 0x50 ||
    buffer[1] !== 0x4b ||
    buffer[2] !== 3 ||
    buffer[3] !== 4
  ) {
    return null;
  }
  const texto = buffer.toString("latin1");
  if (!texto.includes("[Content_Types].xml")) return null;
  if (/vbaProject\.bin|\/embeddings\/|oleObject/i.test(texto)) return null;
  if (texto.includes("xl/workbook.xml")) return MIME_XLSX;
  if (texto.includes("word/document.xml")) return MIME_DOCX;
  return null;
}

export interface DocumentoAdjuntado {
  id: string;
  nombre: string;
  clasificacion: string;
  datos: Record<string, string>;
  legible: boolean;
}

export interface ResultadoAdjuntos {
  adjuntados: DocumentoAdjuntado[];
  /** Nombres de archivos que la orden ya tenía (mismo contenido). */
  yaExistian: string[];
  omitidos: AdjuntoOmitido[];
}

/** Nombre legible y sin caracteres de ruta. */
export function nombreSeguro(nombre: string): string {
  const limpio = nombre
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  return (limpio || "adjunto").slice(0, 255);
}

const esViolacionUnica = (error: unknown) =>
  typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002";

export async function adjuntarDocumentosDeCorreo(params: {
  tenantId: string;
  ordenId: string;
  actorId: string | null;
  actorNombre: string;
  candidatos: AdjuntoCandidato[];
}): Promise<ResultadoAdjuntos> {
  const { tenantId, ordenId, actorId, actorNombre, candidatos } = params;
  const resultado: ResultadoAdjuntos = { adjuntados: [], yaExistian: [], omitidos: [] };
  if (candidatos.length === 0) return resultado;

  // La orden debe ser del tenant autenticado y seguir vigente.
  const orden = await prisma.ordenCompraIntl.findFirst({
    where: { id: ordenId, tenantId, eliminado: false },
    select: { id: true },
  });
  if (!orden) throw new Error("Orden no encontrada.");

  const hashes = candidatos.map((c) => c.sha256);
  const existentes = await prisma.ordenCompraIntlDocumento.findMany({
    where: { tenantId, ordenCompraId: ordenId, hashSha256: { in: hashes } },
    select: { hashSha256: true },
  });
  const hashesExistentes = new Set(existentes.map((e) => e.hashSha256));

  // Documentos que una persona eliminó de esta orden: no se re-adjuntan.
  const lapidas = await prisma.auditoria.findMany({
    where: {
      tenantId,
      accion: ACCION_DOCUMENTO_CORREO_DESCARTADO,
      entidadTipo: "OrdenCompraIntl",
      entidadId: ordenId,
    },
    select: { datosAnteriores: true },
  });
  const hashesDescartados = new Set<string>();
  for (const l of lapidas) {
    try {
      const h = (JSON.parse(l.datosAnteriores ?? "{}") as { sha256?: unknown }).sha256;
      if (typeof h === "string") hashesDescartados.add(h);
    } catch {
      /* registro ilegible: se ignora */
    }
  }

  const dirOrden = path.join(UPLOADS_DIR_ORDENES_COMPRA_INTL, ordenId);

  for (const c of candidatos) {
    const omitir = (motivo: string) =>
      resultado.omitidos.push({
        nombre: c.nombre,
        asunto: c.asunto,
        remitente: c.remitente,
        motivo,
      });

    if (hashesExistentes.has(c.sha256)) {
      resultado.yaExistian.push(c.nombre);
      continue;
    }
    if (hashesDescartados.has(c.sha256)) {
      omitir("Fue eliminado de la orden y no se vuelve a adjuntar.");
      continue;
    }
    // El contenido real manda: nunca se confía en el tipo declarado por el correo.
    const tipoReal = detectarTipoRealPorMagicBytes(c.contenido) ?? detectarOfficeOoxml(c.contenido);
    if (!tipoReal || !EXTENSIONES[tipoReal]) {
      omitir("El contenido no es un PDF, imagen, Excel o Word válidos (o trae macros).");
      continue;
    }

    const nombreArchivo = `${Date.now()}-${crypto.randomUUID()}${EXTENSIONES[tipoReal]}`;
    const rutaAbsoluta = path.join(dirOrden, nombreArchivo);
    try {
      fs.mkdirSync(dirOrden, { recursive: true });
      fs.writeFileSync(rutaAbsoluta, c.contenido, { flag: "wx" });
    } catch {
      omitir("No fue posible guardar el archivo en el servidor.");
      continue;
    }

    const nombre = nombreSeguro(c.nombre);
    const clasificacion =
      c.analisis?.clasificacion ?? ETIQUETA_OFFICE[tipoReal] ?? "Imagen de correo";
    const datos = c.analisis?.datos ?? {};
    const legible = c.analisis?.legible ?? false;
    try {
      const documento = await prisma.$transaction(async (tx) => {
        const creado = await tx.ordenCompraIntlDocumento.create({
          data: {
            tenantId,
            ordenCompraId: ordenId,
            tipo: TIPO_DOCUMENTO_CORREO,
            nombreOriginal: nombre,
            mime: tipoReal,
            tamano: c.contenido.length,
            ruta: path.join(ordenId, nombreArchivo),
            subidoPorNombre: actorNombre,
            hashSha256: c.sha256,
            origen: ORIGEN_CORREO,
            origenMensajeId: c.mensajeId.slice(0, 500),
            origenRemitente: c.remitente.slice(0, 320),
            origenAsunto: c.asunto.slice(0, 500),
            origenFecha: new Date(c.fecha),
            datosExtraidos: JSON.stringify({ clasificacion, legible, datos }),
          },
        });
        await tx.importacionHistorial.create({
          data: {
            ordenCompraId: ordenId,
            actor: actorNombre,
            accion: `Documento adjuntado desde correo (${clasificacion})`,
            detalle: nombre.slice(0, 500),
          },
        });
        await tx.auditoria.create({
          data: {
            tenantId,
            usuarioId: actorId,
            accion: "IMPORTACION_DOCUMENTO_ADJUNTADO_CORREO",
            entidadTipo: "OrdenCompraIntl",
            entidadId: ordenId,
            detalle: `Documento adjuntado desde correo: ${nombre} (${clasificacion}).`,
            datosNuevos: JSON.stringify({
              documentoId: creado.id,
              nombre,
              clasificacion,
              sha256: c.sha256,
              mensajeId: c.mensajeId,
            }),
          },
        });
        return creado;
      });
      resultado.adjuntados.push({ id: documento.id, nombre, clasificacion, datos, legible });
    } catch (error) {
      fs.unlink(rutaAbsoluta, () => {});
      if (esViolacionUnica(error)) {
        // Otra consulta simultánea ya lo adjuntó.
        resultado.yaExistian.push(c.nombre);
      } else {
        console.error("Error al adjuntar documento de correo a la orden:", error);
        omitir("No fue posible registrar el documento.");
      }
    }
  }
  return resultado;
}
