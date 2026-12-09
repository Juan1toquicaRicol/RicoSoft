import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { prisma } from "../../config/prisma";
import {
  UPLOADS_DIR_LOTES_IMPORTACION,
  UPLOADS_DIR_ORDENES_COMPRA_INTL,
} from "../../middleware/upload.middleware";
import { ORIGEN_CORREO } from "./importaciones-adjuntos-correo";

/**
 * Asociación de un documento de correo a un embarque usando el BL que propuso la IA.
 *
 * Modelo MIXTO (decisión del responsable):
 *  - AUTOMÁTICO (sin persona): solo si la lectura IA está OK, su BL coincide EXACTAMENTE
 *    con UN embarque de la orden, no tiene discrepancias con las reglas ni pide revisión,
 *    y las reglas (si leyeron un BL) coinciden.
 *  - MANUAL (con persona, permiso IMPORTACIONES_GESTIONAR_TRANSITO): la persona confirma
 *    el embarque propuesto aunque haya discrepancias o revisión pendiente.
 * El embarque SIEMPRE se determina por el BL del servidor; nunca se acepta un loteId del cliente.
 * Solo se asocian tipos de documento de embarque ya existentes (no el BL, que sigue por reglas).
 */

export const TIPOS_ASOCIABLES_IA = [
  "Certificado de fletes",
  "Nota de cobro naviera",
  "Factura electrónica de venta",
] as const;

export const ACCION_ASOCIACION_IA = "IMPORTACION_DOCUMENTO_ASOCIADO_IA";

export type ResultadoAsociacion =
  | { estado: "asociado"; modo: "automatico" | "manual"; bl: string; loteId: string }
  | { estado: "ya_estaba"; bl: string; loteId: string }
  | { estado: "requiere_confirmacion"; motivo: string; bl: string | null }
  | { estado: "sin_lectura_ia" }
  | { estado: "no_asociable" }
  | { estado: "sin_embarque"; bl: string }
  | { estado: "ambiguo"; bl: string }
  | { estado: "contradice"; bl: string };

const normalizarBl = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");

type ConstanciaIa = {
  estado?: unknown;
  discrepancias?: Array<{ campo?: unknown }>;
  resultado?: {
    datos_extraidos?: { bl?: unknown };
    evidencia_y_confianza?: { requiere_revision_humana?: unknown };
  };
};

function leerDatos(texto: string | null): Record<string, unknown> | null {
  if (!texto) return null;
  try {
    const v = JSON.parse(texto);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function rutaContenida(directorio: string, ruta: string): string | null {
  const base = path.resolve(directorio);
  const absoluta = path.resolve(base, ruta);
  return absoluta.startsWith(base + path.sep) ? absoluta : null;
}

export interface OpcionesAsociacion {
  modo: "automatico" | "manual";
  /** null cuando lo hace el sistema (job). */
  actorId: string | null;
  actorNombre: string;
  /** Directorios; por defecto los reales. Inyectables en pruebas. */
  directorioOrdenes?: string;
  directorioLotes?: string;
  /**
   * Solo modo manual: etiqueta del tipo de documento de embarque que la persona eligió
   * (valor de TIPOS_DOCUMENTO_LOTE, validado por el llamador). Permite archivar documentos
   * que las reglas no clasifican como de embarque (p. ej. el BL escaneado). El embarque
   * sigue determinándose por el BL leído por la IA.
   */
  tipoElegido?: string;
}

export async function asociarDocumentoAlEmbarque(
  tenantId: string,
  ordenId: string,
  documentoId: string,
  opciones: OpcionesAsociacion,
): Promise<ResultadoAsociacion> {
  const doc = await prisma.ordenCompraIntlDocumento.findFirst({
    where: { id: documentoId, tenantId, ordenCompraId: ordenId, origen: ORIGEN_CORREO },
    select: {
      id: true,
      ruta: true,
      mime: true,
      tamano: true,
      nombreOriginal: true,
      datosExtraidos: true,
    },
  });
  if (!doc) return { estado: "no_asociable" };

  const datos = leerDatos(doc.datosExtraidos);
  const clasificacion = typeof datos?.clasificacion === "string" ? datos.clasificacion : "";
  const eligeTipo = opciones.modo === "manual" && Boolean(opciones.tipoElegido);
  const tipoLote = eligeTipo ? (opciones.tipoElegido as string) : clasificacion;
  if (!eligeTipo && !(TIPOS_ASOCIABLES_IA as readonly string[]).includes(clasificacion)) {
    return { estado: "no_asociable" };
  }

  const ia = (datos?.extraccion_ia ?? null) as ConstanciaIa | null;
  if (!ia || ia.estado !== "ok") return { estado: "sin_lectura_ia" };
  const blIa =
    typeof ia.resultado?.datos_extraidos?.bl === "string"
      ? ia.resultado.datos_extraidos.bl.trim()
      : "";
  if (!blIa) return { estado: "sin_lectura_ia" };

  const reglas = (datos?.datos ?? {}) as Record<string, unknown>;
  const blReglas = [reglas["BL"], reglas["Documento de transporte (BL)"]].find(
    (x): x is string => typeof x === "string" && x.trim() !== "",
  );
  const bloqueaPorReglas =
    (blReglas !== undefined && normalizarBl(blReglas) !== normalizarBl(blIa)) ||
    (ia.discrepancias ?? []).some((d) => d.campo === "bl");
  if (bloqueaPorReglas) return { estado: "contradice", bl: blIa };

  const lotes = await prisma.loteImportacion.findMany({
    where: { tenantId, ordenCompraId: ordenId },
    select: { id: true, blAwb: true },
  });
  const coinciden = lotes.filter((l) => normalizarBl(l.blAwb) === normalizarBl(blIa));
  if (coinciden.length === 0) return { estado: "sin_embarque", bl: blIa };
  if (coinciden.length > 1) return { estado: "ambiguo", bl: blIa };
  const lote = coinciden[0];

  if (opciones.modo === "automatico") {
    const revision = ia.resultado?.evidencia_y_confianza?.requiere_revision_humana === true;
    if (revision || (ia.discrepancias ?? []).length > 0) {
      return {
        estado: "requiere_confirmacion",
        motivo: "La IA pide revisión o hay discrepancias.",
        bl: blIa,
      };
    }
  }

  const repetido = await prisma.loteImportacionDocumento.findFirst({
    where: {
      tenantId,
      loteId: lote.id,
      tipo: tipoLote,
      nombreOriginal: doc.nombreOriginal,
      tamano: doc.tamano,
    },
    select: { id: true },
  });
  if (repetido) return { estado: "ya_estaba", bl: blIa, loteId: lote.id };

  const origen = rutaContenida(
    opciones.directorioOrdenes ?? UPLOADS_DIR_ORDENES_COMPRA_INTL,
    doc.ruta,
  );
  if (!origen) return { estado: "no_asociable" };
  const contenido = await fs.promises.readFile(origen);

  const extension = path.extname(doc.ruta) || ".pdf";
  const carpetaLote = path.join(opciones.directorioLotes ?? UPLOADS_DIR_LOTES_IMPORTACION, lote.id);
  const nombreNuevo = `${Date.now()}-${randomUUID()}${extension}`;
  const destino = path.join(carpetaLote, nombreNuevo);
  await fs.promises.mkdir(carpetaLote, { recursive: true });
  await fs.promises.writeFile(destino, contenido, { flag: "wx" });

  const etiquetaModo =
    opciones.modo === "automatico" ? "automáticamente por IA" : "confirmado por una persona";
  try {
    await prisma.$transaction([
      prisma.loteImportacionDocumento.create({
        data: {
          tenantId,
          loteId: lote.id,
          tipo: tipoLote,
          nombreOriginal: doc.nombreOriginal,
          mime: doc.mime,
          tamano: doc.tamano,
          ruta: path.join(lote.id, nombreNuevo),
          subidoPorId: opciones.actorId,
          subidoPorNombre: opciones.actorNombre,
        },
      }),
      prisma.importacionHistorial.create({
        data: {
          ordenCompraId: ordenId,
          actor: opciones.actorNombre,
          accion: `Documento asociado al embarque ${etiquetaModo} (${tipoLote})`,
          detalle: `BL ${lote.blAwb}: ${doc.nombreOriginal}`,
          etapa: "Documentación",
        },
      }),
      prisma.auditoria.create({
        data: {
          tenantId,
          usuarioId: opciones.actorId,
          accion: ACCION_ASOCIACION_IA,
          entidadTipo: "OrdenCompraIntl",
          entidadId: ordenId,
          detalle: `Documento de correo asociado al embarque BL ${lote.blAwb} (${opciones.modo}).`,
          datosNuevos: JSON.stringify({
            documentoId: doc.id,
            loteId: lote.id,
            modo: opciones.modo,
            tipo: tipoLote,
          }),
        },
      }),
    ]);
  } catch (error) {
    fs.unlink(destino, () => {});
    throw error;
  }
  return { estado: "asociado", modo: opciones.modo, bl: blIa, loteId: lote.id };
}
