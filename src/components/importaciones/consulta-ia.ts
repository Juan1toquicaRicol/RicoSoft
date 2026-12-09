export interface MensajeConsultaIa {
  id: string;
  rol: "usuario" | "ia";
  texto: string;
  /** Mensaje de error de la consulta (no es una respuesta de la IA: no se reenvía como historial). */
  error?: boolean;
}

export const PREGUNTAS_SUGERIDAS = [
  "¿Qué ha pasado con esta importación hasta hoy?",
  "¿Qué documentos han llegado y dónde quedó cada uno?",
  "¿Qué pagos se han hecho y cuáles siguen pendientes?",
  "¿Hay retrasos, novedades o cosas por revisar?",
  "¿Qué hizo el sistema o la IA y qué hicieron las personas?",
];

/** Mismos topes que valida el servidor (consultaIaSchema). */
export const MAX_CARACTERES_PREGUNTA = 1000;
export const MIN_CARACTERES_PREGUNTA = 3;
const MAX_TURNOS_HISTORIAL = 10;
const MAX_CARACTERES_TURNO = 6000;

export function preguntaValida(texto: string): boolean {
  const n = texto.trim().length;
  return n >= MIN_CARACTERES_PREGUNTA && n <= MAX_CARACTERES_PREGUNTA;
}

/** Charla previa que se envía junto con la pregunta nueva: sin errores, los últimos turnos, con tope de tamaño. */
export function historialParaEnviar(
  mensajes: MensajeConsultaIa[],
): { rol: "usuario" | "ia"; texto: string }[] {
  return mensajes
    .filter((m) => !m.error)
    .slice(-MAX_TURNOS_HISTORIAL)
    .map((m) => ({ rol: m.rol, texto: m.texto.slice(0, MAX_CARACTERES_TURNO) }));
}

export interface ParteTexto {
  texto: string;
  negrita: boolean;
}
export interface BloqueRespuesta {
  tipo: "parrafo" | "item";
  partes: ParteTexto[];
}

function partesDeLinea(linea: string): ParteTexto[] {
  const partes: ParteTexto[] = [];
  linea.split(/(\*\*[^*]+\*\*)/g).forEach((trozo) => {
    if (!trozo) return;
    const negrita = trozo.startsWith("**") && trozo.endsWith("**") && trozo.length > 4;
    partes.push({ texto: negrita ? trozo.slice(2, -2) : trozo, negrita });
  });
  return partes;
}

/**
 * Convierte la respuesta de la IA (texto con **negritas** y viñetas) en bloques simples para
 * mostrarla. No interpreta HTML: el texto se pinta siempre como texto, nunca como marcado.
 */
export function formatearRespuesta(texto: string): BloqueRespuesta[] {
  return texto
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.trim() !== "")
    .map((l): BloqueRespuesta => {
      const viñeta = l.match(/^\s*[*-]\s+(.*)$/);
      return viñeta
        ? { tipo: "item", partes: partesDeLinea(viñeta[1]) }
        : { tipo: "parrafo", partes: partesDeLinea(l.trim()) };
    });
}
