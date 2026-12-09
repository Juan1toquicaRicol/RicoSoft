/** Respuesta de POST /importaciones/:id/documentos-correo/:docId/asociar-embarque (ver importaciones-asociacion-ia.ts). */
export type ResultadoAsociacionEmbarque =
  | { estado: "asociado"; modo: "automatico" | "manual"; bl: string; loteId: string }
  | { estado: "ya_estaba"; bl: string; loteId: string }
  | { estado: "requiere_confirmacion"; motivo: string; bl: string | null }
  | { estado: "sin_lectura_ia" }
  | { estado: "no_asociable" }
  | { estado: "sin_embarque"; bl: string }
  | { estado: "ambiguo"; bl: string }
  | { estado: "contradice"; bl: string };

/**
 * Tipo que se preselecciona al asociar: el que coincide con la clasificación del documento
 * (p. ej. «Certificado de fletes») o, si las reglas no lo reconocen como de embarque, «otros».
 * La persona puede cambiarlo antes de confirmar.
 */
export function tipoSugeridoParaAsociar(
  clasificacion: string | null | undefined,
  tipos: readonly { tipo: string; etiqueta: string }[],
): string {
  return tipos.find((t) => t.etiqueta === clasificacion)?.tipo ?? "otros";
}

export interface MensajeAsociacion {
  tono: "ok" | "aviso" | "error";
  mensaje: string;
}

/** Convierte el resultado del servidor en un mensaje para la persona. Sin lógica de negocio. */
export function mensajeAsociacionEmbarque(r: ResultadoAsociacionEmbarque): MensajeAsociacion {
  switch (r.estado) {
    case "asociado":
      return { tono: "ok", mensaje: `Documento asociado al embarque con BL ${r.bl}.` };
    case "ya_estaba":
      return { tono: "ok", mensaje: `Este documento ya estaba en el embarque con BL ${r.bl}.` };
    case "requiere_confirmacion":
      return { tono: "aviso", mensaje: `Falta tu confirmación: ${r.motivo}` };
    case "sin_lectura_ia":
      return {
        tono: "error",
        mensaje: "La IA no pudo leer este documento, así que no se puede asociar.",
      };
    case "no_asociable":
      return { tono: "error", mensaje: "Este tipo de documento no se asocia a un embarque." };
    case "sin_embarque":
      return {
        tono: "aviso",
        mensaje: `No hay un embarque con BL ${r.bl}. Créalo primero y vuelve a intentar.`,
      };
    case "ambiguo":
      return {
        tono: "aviso",
        mensaje: `Hay varios embarques con BL ${r.bl}; no se puede elegir uno automáticamente.`,
      };
    case "contradice":
      return {
        tono: "aviso",
        mensaje: `El BL que propone la IA (${r.bl}) no coincide con el de las reglas o tiene discrepancias. Revisa el documento.`,
      };
  }
}
