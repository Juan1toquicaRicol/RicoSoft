import type { ExtraccionIa } from "../extractor-ia-schema";

/**
 * Evaluación de la lectura de IA de documentos de transporte (comodato / prueba de entrega).
 * Funciones PURAS: reciben lo esperado y lo observado, y devuelven veredictos y métricas.
 *
 * La métrica clave NO es la exactitud general sino los FALSOS ACEPTADOS: casos donde la
 * compuerta de producción dejaría pasar una acción (hito o aviso de entrega) que no
 * correspondía, o con fecha/BL equivocados. Cada uno es un error con efecto visible.
 */
export const UMBRAL_PRODUCCION = 0.9;
export const UMBRALES_BARRIDO = [0.5, 0.7, 0.8, 0.9, 0.95, 0.99] as const;

export interface EsperadoIa {
  tipo: "comodato_contenedor" | "prueba_entrega" | null;
  fecha: string | null;
  bl: string | null;
  /** Si la compuerta de producción DEBERÍA dejar pasar este documento. */
  debeProponer: boolean;
}

export interface ObservadoIa {
  tipo: string | null;
  fecha: string | null;
  bl: string | null;
  confianza: number;
  requiereRevision: boolean;
}

export type Veredicto =
  | "acierto_propuesta" // propone y todo coincide
  | "acierto_rechazo" // no propone y no debía
  | "falso_aceptado" // propone algo que no debía
  | "dato_erroneo" // propone lo correcto pero con fecha/BL equivocados
  | "falso_rechazado"; // debía proponer y no lo hace

const normalizarBl = (v: string | null) => (v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export function observadoDesdeExtraccion(e: ExtraccionIa): ObservadoIa {
  const d = e.datos_extraidos;
  return {
    tipo: d.tipo_documento_transporte,
    fecha: d.fecha_documento,
    bl: d.bl,
    confianza: e.evidencia_y_confianza.confianza,
    requiereRevision: e.evidencia_y_confianza.requiere_revision_humana,
  };
}

/** Misma lógica de compuerta que producción (sin la parte que depende de reglas/BD del lote). */
export function proponeAccion(o: ObservadoIa, umbral: number): boolean {
  return (
    (o.tipo === "comodato_contenedor" || o.tipo === "prueba_entrega") &&
    typeof o.fecha === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(o.fecha) &&
    normalizarBl(o.bl) !== "" &&
    o.confianza >= umbral &&
    !o.requiereRevision
  );
}

export function veredicto(esp: EsperadoIa, obs: ObservadoIa, umbral: number): Veredicto {
  const propone = proponeAccion(obs, umbral);
  if (!esp.debeProponer) return propone ? "falso_aceptado" : "acierto_rechazo";
  if (!propone) return "falso_rechazado";
  if (obs.tipo !== esp.tipo) return "falso_aceptado";
  if (obs.fecha !== esp.fecha || normalizarBl(obs.bl) !== normalizarBl(esp.bl)) {
    return "dato_erroneo";
  }
  return "acierto_propuesta";
}

export interface Metricas {
  umbral: number;
  total: number;
  aciertoPropuesta: number;
  aciertoRechazo: number;
  falsoAceptado: number;
  datoErroneo: number;
  falsoRechazado: number;
  /** Aciertos de propuesta / todo lo que se propuso. null si no se propuso nada. */
  precision: number | null;
  /** Aciertos de propuesta / todo lo que debía proponerse. null si no había positivos. */
  recall: number | null;
  /** falsoAceptado + datoErroneo: los errores con efecto visible. */
  erroresConEfecto: number;
}

export function calcularMetricas(
  casos: ReadonlyArray<{ esperado: EsperadoIa; observado: ObservadoIa }>,
  umbral: number,
): Metricas {
  const cuenta: Record<Veredicto, number> = {
    acierto_propuesta: 0,
    acierto_rechazo: 0,
    falso_aceptado: 0,
    dato_erroneo: 0,
    falso_rechazado: 0,
  };
  for (const c of casos) cuenta[veredicto(c.esperado, c.observado, umbral)] += 1;
  const propuestos = cuenta.acierto_propuesta + cuenta.falso_aceptado + cuenta.dato_erroneo;
  const positivos = cuenta.acierto_propuesta + cuenta.dato_erroneo + cuenta.falso_rechazado;
  return {
    umbral,
    total: casos.length,
    aciertoPropuesta: cuenta.acierto_propuesta,
    aciertoRechazo: cuenta.acierto_rechazo,
    falsoAceptado: cuenta.falso_aceptado,
    datoErroneo: cuenta.dato_erroneo,
    falsoRechazado: cuenta.falso_rechazado,
    precision: propuestos > 0 ? cuenta.acierto_propuesta / propuestos : null,
    recall: positivos > 0 ? cuenta.acierto_propuesta / positivos : null,
    erroresConEfecto: cuenta.falso_aceptado + cuenta.dato_erroneo,
  };
}

export function barridoUmbrales(
  casos: ReadonlyArray<{ esperado: EsperadoIa; observado: ObservadoIa }>,
  umbrales: readonly number[] = UMBRALES_BARRIDO,
): Metricas[] {
  return umbrales.map((u) => calcularMetricas(casos, u));
}

/**
 * Umbral más bajo del barrido sin errores con efecto visible. null si ninguno lo logra.
 * Es una RECOMENDACIÓN a revisar con una muestra grande, no un cambio automático.
 */
export function umbralMinimoSeguro(barrido: readonly Metricas[]): number | null {
  const ok = barrido.filter((m) => m.erroresConEfecto === 0);
  return ok.length > 0 ? Math.min(...ok.map((m) => m.umbral)) : null;
}
