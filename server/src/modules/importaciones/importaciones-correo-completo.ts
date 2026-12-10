import { prisma } from "../../config/prisma";
import { EmailProviderError, type EmailMessage } from "../../integrations/email/email-provider";
import { GoogleWorkspaceEmailProvider } from "../../integrations/email/google-workspace-email-provider";
import { htmlATexto } from "../../integrations/email/html-a-texto";
import { ORIGEN_CORREO } from "./importaciones-adjuntos-correo";
import {
  buscarBuzonAprobado,
  cargarOrdenYResponsable,
  correoEfectivo,
} from "./importaciones-documentacion-correo";

/**
 * Correo completo de un documento que llegó por correo, pedido a Gmail BAJO DEMANDA (solo lectura).
 * No se guarda el cuerpo en la base de datos. Reglas:
 *  - el documento se resuelve por tenant + orden + origen "correo" (nunca por un id de correo del cliente);
 *  - el buzón sale de la orden (correo de seguimiento o responsable) y debe estar aprobado por Sistemas;
 *  - se devuelve SOLO TEXTO: si el correo solo trae HTML se convierte a texto; jamás se envía HTML;
 *  - el mensaje devuelto por Gmail debe tener el mismo Message-ID que el documento guardó.
 */

export { htmlATexto };

export const ACCION_CORREO_CONSULTADO = "IMPORTACION_CORREO_CONSULTADO";
export const MAX_CARACTERES_CUERPO = 60_000;

export interface CorreoCompleto {
  asunto: string;
  de: string;
  para: string[];
  fecha: string;
  texto: string;
  truncado: boolean;
  adjuntos: { nombre: string; mime: string; tamano: number }[];
}

export type ResultadoCorreoCompleto =
  | { estado: "ok"; correo: CorreoCompleto }
  | { estado: "documento_no_encontrado" }
  | { estado: "sin_correo_origen" }
  | { estado: "buzon_no_aprobado" }
  | { estado: "no_disponible" }
  | { estado: "error_proveedor" };

export interface OpcionesCorreoCompleto {
  usuarioId: string | null;
  crearProveedor?: (buzon: string) => Pick<GoogleWorkspaceEmailProvider, "buscarMensajes">;
}

const sinCorchetes = (id: string) => id.trim().replace(/^<|>$/g, "");
/** Un Message-ID real no lleva espacios, comillas ni paréntesis: así no se puede colar sintaxis de búsqueda. */
const MESSAGE_ID_VALIDO = /^[^\s"'()<>{}]{3,500}$/;

export async function obtenerCorreoDeDocumento(
  tenantId: string,
  ordenId: string,
  documentoId: string,
  opciones: OpcionesCorreoCompleto,
): Promise<ResultadoCorreoCompleto> {
  const doc = await prisma.ordenCompraIntlDocumento.findFirst({
    where: { id: documentoId, tenantId, ordenCompraId: ordenId, origen: ORIGEN_CORREO },
    select: { origenMensajeId: true },
  });
  if (!doc) return { estado: "documento_no_encontrado" };
  const idMensaje = sinCorchetes(doc.origenMensajeId ?? "");
  if (!MESSAGE_ID_VALIDO.test(idMensaje)) return { estado: "sin_correo_origen" };

  const orden = await cargarOrdenYResponsable(tenantId, ordenId);
  if (!orden) return { estado: "documento_no_encontrado" };
  const correo = correoEfectivo(orden);
  const buzon = correo ? await buscarBuzonAprobado(tenantId, correo) : null;
  if (!buzon) return { estado: "buzon_no_aprobado" };

  let mensajes: EmailMessage[];
  try {
    const proveedor = (opciones.crearProveedor ?? ((b) => new GoogleWorkspaceEmailProvider(b)))(
      buzon.direccion,
    );
    const controlador = new AbortController();
    const temporizador = setTimeout(() => controlador.abort(), 30_000);
    try {
      mensajes = await proveedor.buscarMensajes(`rfc822msgid:${idMensaje}`, 1, controlador.signal);
    } finally {
      clearTimeout(temporizador);
    }
  } catch (error) {
    if (error instanceof EmailProviderError || (error as Error)?.name === "AbortError") {
      return { estado: "error_proveedor" };
    }
    throw error;
  }

  const m = mensajes.find(
    (x) => sinCorchetes(x.messageId).toLowerCase() === idMensaje.toLowerCase(),
  );
  if (!m) return { estado: "no_disponible" };

  const completo = (m.bodyText ?? "").trim() || htmlATexto(m.bodyHtml ?? "");
  const truncado = completo.length > MAX_CARACTERES_CUERPO;
  const resultado: CorreoCompleto = {
    asunto: m.subject,
    de: m.from,
    para: m.to,
    fecha: m.date.toISOString(),
    texto: truncado ? completo.slice(0, MAX_CARACTERES_CUERPO) : completo,
    truncado,
    adjuntos: m.attachments.map((a) => ({ nombre: a.filename, mime: a.mimeType, tamano: a.size })),
  };

  // Deja constancia de QUIÉN abrió un correo y de qué buzón; nunca el contenido.
  await prisma.auditoria.create({
    data: {
      tenantId,
      usuarioId: opciones.usuarioId,
      accion: ACCION_CORREO_CONSULTADO,
      entidadTipo: "OrdenCompraIntl",
      entidadId: ordenId,
      detalle: `Se abrió el correo completo de un documento de la orden (buzón ${buzon.direccion}).`,
      datosNuevos: JSON.stringify({ documentoId }),
    },
  });
  return { estado: "ok", correo: resultado };
}
