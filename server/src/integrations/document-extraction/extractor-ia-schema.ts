import { z } from "zod";

/**
 * Contrato de la extracción con IA (solo PROPONE; nunca escribe pagos, costos ni
 * contenedores; el único hito que puede originar es "En tránsito hacia Ricol", bajo
 * condiciones estrictas, ver importaciones-hito-transito-ia). Versión 4.
 *
 * El JSON Schema que se envía a Gemini se escribe A MANO y debe coincidir con
 * el esquema Zod (lo verifica una prueba). No se genera desde Zod a propósito:
 * un reporte de la comunidad indica que la conversión puede emitir esquemas que
 * Gemini no acepta, y el fallo sería silencioso.
 */
export const VERSION_ESQUEMA_IA = 4;

/** Tipos de documento de transporte que la IA puede identificar: comodato (hito de tránsito) y prueba de entrega (aviso de entrega). */
export const TIPOS_DOCUMENTO_TRANSPORTE_IA = ["comodato_contenedor", "prueba_entrega"] as const;

/**
 * Soportes de la compra que la IA puede reconocer (útil en escaneados, donde las reglas no leen
 * texto). Solo es una PROPUESTA: una persona confirma antes de archivar.
 */
export const TIPOS_DOCUMENTO_SOPORTE_IA = [
  "certificado_origen",
  "certificado_analisis",
  "factura_comercial",
  "lista_empaque",
  "certificado_seguro",
  "certificacion_precios",
] as const;
export type TipoDocumentoSoporteIa = (typeof TIPOS_DOCUMENTO_SOPORTE_IA)[number];

export const CLASIFICACIONES_IA = [
  "hito_logistico",
  "costo",
  "documento",
  "incidencia",
  "otro",
] as const;

/** Campos de atribución de fallo: la IA puede proponerlos, pero siempre van a revisión humana. */
export const CAMPOS_ATRIBUCION = [
  "quien_tenia_el_turno",
  "insumo_nuestro_a_tiempo",
  "fecha_entrega_insumo_interno",
  "fecha_comprometida",
] as const;

const texto = z.string().nullable();

export const ExtraccionIaSchema = z
  .object({
    clasificacion: z.enum(CLASIFICACIONES_IA),
    referencia_operacion: z
      .object({
        orden_o_po: texto,
        bl: texto,
        contenedor: texto,
      })
      .strict(),
    datos_extraidos: z
      .object({
        bl: texto,
        contenedores: z.array(z.string()).nullable(),
        naviera: texto,
        fletes: texto,
        dim: texto,
        pagos: z
          .array(z.object({ concepto: z.string(), valor: z.string(), moneda: texto }).strict())
          .nullable(),
        ubicacion_o_etapa: texto,
        fecha_hito_real: texto,
        tipo_documento_transporte: z.enum(TIPOS_DOCUMENTO_TRANSPORTE_IA).nullable(),
        tipo_documento_soporte: z.enum(TIPOS_DOCUMENTO_SOPORTE_IA).nullable(),
        fecha_documento: texto,
        fecha_comprometida: texto,
        quien_tenia_el_turno: texto,
        insumo_nuestro_a_tiempo: z.boolean().nullable(),
        fecha_entrega_insumo_interno: texto,
        pendientes: z.array(z.string()).nullable(),
        costos: z
          .object({
            ejecutado: texto,
            por_cubrir: texto,
            es_costo_variable: z.boolean().nullable(),
            justificado_previamente: z.boolean().nullable(),
            moneda: texto,
          })
          .strict()
          .nullable(),
      })
      .strict(),
    evidencia_y_confianza: z
      .object({
        confianza: z.number().min(0).max(1),
        requiere_revision_humana: z.boolean(),
        motivo_revision: texto,
      })
      .strict(),
  })
  .strict();

export type ExtraccionIa = z.infer<typeof ExtraccionIaSchema>;

/** Interfaz que consume el módulo de importaciones (el adaptador de Gemini la implementa). */
export interface ExtractorIa {
  readonly modelo: string;
  extraer(pdf: Buffer): Promise<ExtraccionIa>;
}

export type CodigoErrorIa =
  | "api"
  | "cuota"
  | "sobrecarga"
  | "tiempo_agotado"
  | "credenciales"
  | "modelo"
  | "respuesta_vacia"
  | "json_invalido"
  | "esquema_invalido";

/** Fallos que suelen resolverse solos: se reintentan dentro de la misma consulta. */
export const CODIGOS_ERROR_IA_REINTENTABLES: readonly CodigoErrorIa[] = ["cuota", "sobrecarga"];

/** Error con mensaje genérico: nunca incluye la clave ni el contenido del documento. */
export class ExtractorIaError extends Error {
  constructor(readonly codigo: CodigoErrorIa) {
    super(MENSAJES_ERROR_IA[codigo]);
    this.name = "ExtractorIaError";
  }
}

export const MENSAJES_ERROR_IA: Record<CodigoErrorIa, string> = {
  api: "La API de extracción no respondió correctamente.",
  cuota: "La API de extracción limitó temporalmente las consultas (cuota).",
  sobrecarga: "La API de extracción estaba saturada.",
  tiempo_agotado: "La API de extracción tardó demasiado en responder.",
  credenciales: "La API de extracción rechazó las credenciales configuradas.",
  modelo: "El modelo de extracción configurado no existe o no está disponible.",
  respuesta_vacia: "La API de extracción devolvió una respuesta vacía.",
  json_invalido: "La respuesta de la API no es JSON válido.",
  esquema_invalido: "La respuesta no cumple el esquema de extracción.",
};

/**
 * Si la IA propone algún dato de atribución, el resultado nunca se usa solo:
 * se fuerza revisión humana y se deja constancia en el motivo.
 */
export function forzarRevisionAtribucion(e: ExtraccionIa): ExtraccionIa {
  const propuestos = CAMPOS_ATRIBUCION.filter((c) => {
    const v = e.datos_extraidos[c];
    return v !== null && v !== undefined;
  });
  if (propuestos.length === 0) return e;
  const aviso = `Señales de atribución sin confirmar (${propuestos.join(", ")}).`;
  return {
    ...e,
    evidencia_y_confianza: {
      ...e.evidencia_y_confianza,
      requiere_revision_humana: true,
      motivo_revision: e.evidencia_y_confianza.motivo_revision
        ? `${e.evidencia_y_confianza.motivo_revision} ${aviso}`
        : aviso,
    },
  };
}

/** JSON Schema estricto que se pasa a Gemini (responseJsonSchema). Escrito a mano; ver nota arriba. */
const anyOfTexto = { anyOf: [{ type: "string" }, { type: "null" }] };
const anyOfBool = { anyOf: [{ type: "boolean" }, { type: "null" }] };
const anyOfArrTexto = { anyOf: [{ type: "array", items: { type: "string" } }, { type: "null" }] };
const objeto = (props: Record<string, unknown>) => ({
  type: "object",
  properties: props,
  required: Object.keys(props),
  additionalProperties: false,
});

export const ESQUEMA_JSON_EXTRACCION_IA = objeto({
  clasificacion: { type: "string", enum: [...CLASIFICACIONES_IA] },
  referencia_operacion: objeto({ orden_o_po: anyOfTexto, bl: anyOfTexto, contenedor: anyOfTexto }),
  datos_extraidos: objeto({
    bl: anyOfTexto,
    contenedores: anyOfArrTexto,
    naviera: anyOfTexto,
    fletes: anyOfTexto,
    dim: anyOfTexto,
    pagos: {
      anyOf: [
        {
          type: "array",
          items: objeto({
            concepto: { type: "string" },
            valor: { type: "string" },
            moneda: anyOfTexto,
          }),
        },
        { type: "null" },
      ],
    },
    ubicacion_o_etapa: anyOfTexto,
    fecha_hito_real: anyOfTexto,
    tipo_documento_transporte: {
      anyOf: [{ type: "string", enum: [...TIPOS_DOCUMENTO_TRANSPORTE_IA] }, { type: "null" }],
    },
    tipo_documento_soporte: {
      anyOf: [{ type: "string", enum: [...TIPOS_DOCUMENTO_SOPORTE_IA] }, { type: "null" }],
    },
    fecha_documento: anyOfTexto,
    fecha_comprometida: anyOfTexto,
    quien_tenia_el_turno: anyOfTexto,
    insumo_nuestro_a_tiempo: anyOfBool,
    fecha_entrega_insumo_interno: anyOfTexto,
    pendientes: anyOfArrTexto,
    costos: {
      anyOf: [
        objeto({
          ejecutado: anyOfTexto,
          por_cubrir: anyOfTexto,
          es_costo_variable: anyOfBool,
          justificado_previamente: anyOfBool,
          moneda: anyOfTexto,
        }),
        { type: "null" },
      ],
    },
  }),
  evidencia_y_confianza: objeto({
    confianza: { type: "number", minimum: 0, maximum: 1 },
    requiere_revision_humana: { type: "boolean" },
    motivo_revision: anyOfTexto,
  }),
});
