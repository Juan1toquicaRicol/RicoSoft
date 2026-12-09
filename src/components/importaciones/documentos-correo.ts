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

export type GrupoDocumentoCorreo = "embarque" | "aduana" | "pagos" | "por_revisar";

export const GRUPOS_DOCUMENTO_CORREO: {
  id: GrupoDocumentoCorreo;
  titulo: string;
  descripcion: string;
}[] = [
  {
    id: "embarque",
    titulo: "Embarque",
    descripcion: "BL, fletes, nota de cobro y factura de la naviera",
  },
  {
    id: "aduana",
    titulo: "Aduana y compra",
    descripcion: "Declaración de importación y factura comercial",
  },
  { id: "pagos", titulo: "Pagos", descripcion: "Comprobantes de pago" },
  {
    id: "por_revisar",
    titulo: "Por revisar",
    descripcion: "No se reconoció el tipo o no tiene texto legible",
  },
];

const GRUPO_POR_CLASIFICACION: Record<string, GrupoDocumentoCorreo> = {
  "B/L o AWB": "embarque",
  "Certificado de fletes": "embarque",
  "Nota de cobro naviera": "embarque",
  "Factura electrónica de venta": "embarque",
  "Declaración de importación": "aduana",
  "Factura comercial": "aduana",
  "Comprobante de pago": "pagos",
};

/** Los «Estados: N actualización(es)» son un resumen, no un lugar donde quedó archivado el documento. */
const esLugarDeArchivo = (destino: string) => !destino.startsWith("Estados:");

export interface VistaDocumentoCorreo {
  id: string;
  nombre: string;
  clasificacion: string;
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
  return {
    id: d.id,
    nombre: d.nombreOriginal,
    clasificacion,
    grupo: GRUPO_POR_CLASIFICACION[clasificacion] ?? "por_revisar",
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
