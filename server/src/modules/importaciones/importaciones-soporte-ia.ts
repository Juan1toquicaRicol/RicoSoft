import fs from "fs";
import path from "path";
import { prisma } from "../../config/prisma";
import { UPLOADS_DIR_ORDENES_COMPRA_INTL } from "../../middleware/upload.middleware";
import type { ClasificacionDocumento } from "../../integrations/document-extraction/analizador-documentos-importacion";
import {
  TIPOS_DOCUMENTO_SOPORTE_IA,
  type TipoDocumentoSoporteIa,
} from "../../integrations/document-extraction/extractor-ia-schema";
import { ORIGEN_CORREO } from "./importaciones-adjuntos-correo";
import { distribuirDocumentosDeCorreo } from "./importaciones-distribucion-correo";

/**
 * Confirmación por una persona del tipo que la IA propuso para un documento que las reglas no
 * pudieron reconocer (normalmente un escaneado). El cliente solo dice "confirmo": el tipo sale de
 * la lectura de IA guardada y el embarque lo decide el servidor (por el BL leído, o el único de
 * la orden). El archivado es el mismo de los documentos reconocidos por reglas.
 */
export const ACCION_SOPORTE_CONFIRMADO = "IMPORTACION_DOCUMENTO_SOPORTE_CONFIRMADO";

const CLASIFICACION_POR_SOPORTE: Record<TipoDocumentoSoporteIa, ClasificacionDocumento> = {
  certificado_origen: "Certificado de origen",
  certificado_analisis: "Certificado de análisis (COA)",
  factura_comercial: "Factura comercial",
  lista_empaque: "Lista de empaque",
  certificado_seguro: "Certificado de seguro",
  certificacion_precios: "Certificación de precios",
};

/** Solo se confirma lo que las reglas dejaron sin reconocer. */
const SIN_RECONOCER = ["Documento ilegible (OCR)", "Documento de correo"];

export type ResultadoConfirmacionSoporte =
  | { estado: "archivado"; clasificacion: string; destino: string }
  | { estado: "no_confirmable"; motivo: string };

const rechazo = (motivo: string): ResultadoConfirmacionSoporte => ({
  estado: "no_confirmable",
  motivo,
});
const normalizarBl = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");

function leerJson(texto: string | null): Record<string, unknown> {
  try {
    const v = texto ? JSON.parse(texto) : {};
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

type ConstanciaIa = {
  estado?: string;
  resultado?: { datos_extraidos?: { tipo_documento_soporte?: unknown; bl?: unknown } };
};

export async function confirmarSoporteIa(
  tenantId: string,
  ordenId: string,
  documentoId: string,
  actor: { id: string; nombre: string },
  opciones: { directorio?: string } = {},
): Promise<ResultadoConfirmacionSoporte> {
  const doc = await prisma.ordenCompraIntlDocumento.findFirst({
    where: { id: documentoId, tenantId, ordenCompraId: ordenId, origen: ORIGEN_CORREO },
    select: {
      id: true,
      ruta: true,
      mime: true,
      nombreOriginal: true,
      hashSha256: true,
      datosExtraidos: true,
      origenFecha: true,
    },
  });
  if (!doc?.hashSha256) return rechazo("Documento no encontrado.");

  const datos = leerJson(doc.datosExtraidos);
  if (Array.isArray(datos.destinos) && datos.destinos.length > 0)
    return rechazo("El documento ya está archivado.");
  if (!SIN_RECONOCER.includes(String(datos.clasificacion ?? "Documento de correo")))
    return rechazo("El documento ya fue reconocido por las reglas.");

  const ia = datos.extraccion_ia as ConstanciaIa | undefined;
  const leido = ia?.estado === "ok" ? ia.resultado?.datos_extraidos : undefined;
  const tipo = TIPOS_DOCUMENTO_SOPORTE_IA.find((t) => t === leido?.tipo_documento_soporte);
  if (!tipo) return rechazo("La IA no propuso un tipo para este documento.");
  const clasificacion = CLASIFICACION_POR_SOPORTE[tipo];

  const lotes = await prisma.loteImportacion.findMany({
    where: { tenantId, ordenCompraId: ordenId },
    select: { id: true, blAwb: true },
  });
  const blIa = typeof leido?.bl === "string" ? normalizarBl(leido.bl) : "";
  const candidatos = blIa ? lotes.filter((l) => normalizarBl(l.blAwb) === blIa) : lotes;
  if (candidatos.length !== 1) {
    return rechazo(
      blIa && candidatos.length === 0
        ? "El BL que se lee en el documento no coincide con ningún embarque de la orden."
        : "No se puede saber a qué embarque pertenece; súbelo a mano en el embarque correcto.",
    );
  }

  const base = path.resolve(opciones.directorio ?? UPLOADS_DIR_ORDENES_COMPRA_INTL);
  const ruta = path.resolve(base, doc.ruta);
  if (!ruta.startsWith(base + path.sep)) return rechazo("Archivo no disponible.");
  const contenido = await fs.promises.readFile(ruta);

  const distribucion = await distribuirDocumentosDeCorreo({
    tenantId,
    ordenId,
    actorId: actor.id,
    actorNombre: actor.nombre,
    candidatos: [
      {
        mensajeId: "",
        remitente: "",
        asunto: "",
        fecha: doc.origenFecha?.toISOString() ?? "",
        nombre: doc.nombreOriginal,
        mime: doc.mime,
        contenido,
        sha256: doc.hashSha256,
        analisis: {
          clasificacion,
          datos: { BL: candidatos[0].blAwb },
          hallazgos: [],
          legible: true,
        },
      },
    ],
    capacidades: { transito: true, pagos: false },
  });
  const destino = distribucion.movimientos.find((m) => !m.destino.startsWith("Estados:"))?.destino;
  if (!destino) {
    return rechazo(distribucion.pendientes[0]?.motivo ?? "No fue posible archivarlo.");
  }

  const actual = await prisma.ordenCompraIntlDocumento.findFirst({
    where: { id: doc.id, tenantId },
    select: { datosExtraidos: true },
  });
  await prisma.$transaction([
    prisma.ordenCompraIntlDocumento.updateMany({
      where: { id: doc.id, tenantId },
      data: {
        datosExtraidos: JSON.stringify({
          ...leerJson(actual?.datosExtraidos ?? null),
          clasificacion,
          tipo_confirmado_por: actor.nombre,
        }),
      },
    }),
    prisma.auditoria.create({
      data: {
        tenantId,
        usuarioId: actor.id,
        accion: ACCION_SOPORTE_CONFIRMADO,
        entidadTipo: "OrdenCompraIntl",
        entidadId: ordenId,
        detalle: `Tipo propuesto por IA confirmado: ${clasificacion}.`,
        datosNuevos: JSON.stringify({ documentoId: doc.id, loteId: candidatos[0].id, tipo }),
      },
    }),
  ]);
  return { estado: "archivado", clasificacion, destino };
}
