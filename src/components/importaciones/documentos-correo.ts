import type { DatosExtraidosDocumento } from "@/hooks/use-importaciones";

/** Documento de la orden tal como llega del servidor (solo lo que esta vista necesita). */
export interface DocumentoCorreoEntrada {
  id: string;
  nombreOriginal: string;
  mime: string;
  tamano: number;
  createdAt: string;
  origenFecha?: string | null;
  datosExtraidos?: DatosExtraidosDocumento | null;
}

export type GrupoDocumentoCorreo = "embarque" | "aduana" | "pagos" | "por_revisar" | "imagenes";

export const GRUPOS_DOCUMENTO_CORREO: {
  id: GrupoDocumentoCorreo;
  titulo: string;
  descripcion: string;
}[] = [
  {
    id: "embarque",
    titulo: "Embarque",
    descripcion: "BL, reserva, COA, lista de empaque, seguro, fletes y cobros de la naviera",
  },
  {
    id: "aduana",
    titulo: "Aduana y compra",
    descripcion: "Declaración y sus borradores, factura comercial, precios y anticipos",
  },
  { id: "pagos", titulo: "Pagos", descripcion: "Comprobantes, pagos a terceros y datos bancarios" },
  {
    id: "por_revisar",
    titulo: "Por revisar",
    descripcion: "Necesitan que alguien los abra: escaneados o formatos no reconocidos",
  },
  { id: "imagenes", titulo: "Imágenes del correo", descripcion: "Firmas y capturas pegadas" },
];

const GRUPO_POR_CLASIFICACION: Record<string, GrupoDocumentoCorreo> = {
  "B/L o AWB": "embarque",
  "Certificado de fletes": "embarque",
  "Nota de cobro naviera": "embarque",
  "Factura electrónica de venta": "embarque",
  "Certificado de análisis (COA)": "embarque",
  "Lista de empaque": "embarque",
  "Certificado de seguro": "embarque",
  "Certificación de precios": "aduana",
  "Certificado de origen": "aduana",
  "Declaración de importación": "aduana",
  "Factura comercial": "aduana",
  "Comprobante de pago": "pagos",
  "Factura de naviera": "embarque",
  "Reserva de naviera (booking)": "embarque",
  "Comodato de contenedor": "embarque",
  "Borrador de declaración": "aduana",
  "Solicitud de anticipo": "aduana",
  "Soporte de pago a terceros": "pagos",
  "Certificación de pagos a terceros": "pagos",
  "Certificación bancaria": "pagos",
  "Imagen de correo": "imagenes",
};

const SOPORTES_IA: Record<string, string> = {
  certificado_origen: "Certificado de origen",
  certificado_analisis: "Certificado de análisis (COA)",
  factura_comercial: "Factura comercial",
  lista_empaque: "Lista de empaque",
  certificado_seguro: "Certificado de seguro",
  certificacion_precios: "Certificación de precios",
};

const SIN_RECONOCER = ["Documento ilegible (OCR)", "Documento de correo"];

const TRANSPORTE_IA: Record<string, string> = {
  comodato_contenedor: "Comodato de contenedor",
  prueba_entrega: "Prueba de entrega",
};

/** Escaneado de transporte que solo la IA pudo leer: sirve para agruparlo, no lo archiva. */
function transporteSegunIa(
  clasificacion: string,
  ia: DatosExtraidosDocumento["extraccion_ia"],
): string | null {
  if (!SIN_RECONOCER.includes(clasificacion) || ia?.estado !== "ok") return null;
  const tipo = ia.resultado?.datos_extraidos?.tipo_documento_transporte;
  return typeof tipo === "string" ? (TRANSPORTE_IA[tipo] ?? null) : null;
}

/** Tipo que propone la IA para un documento que las reglas no reconocieron; null si no hay nada que confirmar. */
export function soporteSugeridoPorIa(
  v: Pick<VistaDocumentoCorreo, "archivado" | "clasificacion" | "extraccionIa">,
): string | null {
  if (v.archivado) return null;
  if (!SIN_RECONOCER.includes(v.clasificacion)) return null;
  if (v.extraccionIa?.estado !== "ok") return null;
  const tipo = v.extraccionIa.resultado?.datos_extraidos?.tipo_documento_soporte;
  return typeof tipo === "string" ? (SOPORTES_IA[tipo] ?? null) : null;
}

/** Los «Estados: N actualización(es)» son un resumen, no un lugar donde quedó archivado el documento. */
const esLugarDeArchivo = (destino: string) => !destino.startsWith("Estados:");

export interface VistaDocumentoCorreo {
  id: string;
  nombre: string;
  clasificacion: string;
  /** Nombre que se muestra; indica cuando el tipo lo dedujo la IA. */
  etiqueta: string;
  grupo: GrupoDocumentoCorreo;
  /** Fecha del correo (o de la carga si no se conoce), en ISO. */
  fecha: string;
  /** Lugares donde quedó archivado (expediente, embarque, pagos). */
  archivadoEn: string[];
  /** Resumen de lo que hizo el sistema al leerlo (p. ej. hitos registrados). */
  novedades: string[];
  archivado: boolean;
  /** PDF sin capa de texto: las reglas no pudieron leerlo. */
  escaneado: boolean;
  datos: { campo: string; valor: string }[];
  extraccionIa: DatosExtraidosDocumento["extraccion_ia"];
}

export function vistaDocumentoCorreo(d: DocumentoCorreoEntrada): VistaDocumentoCorreo {
  const extraido = d.datosExtraidos ?? null;
  const clasificacion = extraido?.clasificacion ?? "Documento de correo";
  const destinos = extraido?.destinos ?? [];
  const archivadoEn = destinos.filter(esLugarDeArchivo);
  const segunIa = transporteSegunIa(clasificacion, extraido?.extraccion_ia);
  return {
    id: d.id,
    nombre: d.nombreOriginal,
    clasificacion,
    etiqueta: segunIa ? `${segunIa} · según la IA` : clasificacion,
    grupo: segunIa ? "embarque" : (GRUPO_POR_CLASIFICACION[clasificacion] ?? "por_revisar"),
    fecha: d.origenFecha ?? d.createdAt,
    archivadoEn,
    novedades: destinos.filter((x) => !esLugarDeArchivo(x)),
    archivado: archivadoEn.length > 0,
    escaneado: Boolean(extraido && !extraido.legible && d.mime === "application/pdf"),
    datos: Object.entries(extraido?.datos ?? {}).map(([campo, valor]) => ({ campo, valor })),
    extraccionIa: extraido?.extraccion_ia,
  };
}

export interface GrupoVistaDocumentos {
  id: GrupoDocumentoCorreo;
  titulo: string;
  descripcion: string;
  documentos: VistaDocumentoCorreo[];
}

/** Agrupa por tipo, en orden fijo; omite grupos vacíos y ordena cada uno del más reciente al más antiguo. */
export function agruparDocumentosCorreo(
  documentos: DocumentoCorreoEntrada[],
): GrupoVistaDocumentos[] {
  const vistas = documentos.map(vistaDocumentoCorreo);
  return GRUPOS_DOCUMENTO_CORREO.map((g) => ({
    ...g,
    documentos: vistas
      .filter((v) => v.grupo === g.id)
      .sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime()),
  })).filter((g) => g.documentos.length > 0);
}

export function resumenDocumentosCorreo(documentos: DocumentoCorreoEntrada[]): {
  total: number;
  archivados: number;
  sinArchivar: number;
} {
  const vistas = documentos.map(vistaDocumentoCorreo);
  const archivados = vistas.filter((v) => v.archivado).length;
  return { total: vistas.length, archivados, sinArchivar: vistas.length - archivados };
}
