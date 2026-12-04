/**
 * Sugerencias "por similitud de escritura" para los filtros de texto (cliente, vendedor):
 * ignora mayúsculas y tildes, acepta coincidencias parciales (prefijo o dentro del texto)
 * y tolera errores de digitación (distancia de edición). Sin dependencias.
 */

/** minúsculas, sin tildes, solo letras/números separados por un espacio. */
export function normalizarTexto(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function distanciaEdicion(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let anterior = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const actual = [i];
    for (let j = 1; j <= b.length; j++) {
      const costo = a[i - 1] === b[j - 1] ? 0 : 1;
      actual[j] = Math.min(anterior[j] + 1, actual[j - 1] + 1, anterior[j - 1] + costo);
    }
    anterior = actual;
  }
  return anterior[b.length];
}

/** 0..1: qué tan parecida es una palabra escrita a una palabra del candidato. */
function similitudPalabra(escrita: string, palabra: string): number {
  if (palabra.startsWith(escrita)) return 1;
  if (escrita.length > 2 && palabra.includes(escrita)) return 0.9;
  // Con 1–2 letras solo cuenta el prefijo: tolerar errores ahí traería ruido.
  if (escrita.length <= 2) return 0;
  const alPrefijo =
    1 - distanciaEdicion(escrita, palabra.slice(0, escrita.length)) / escrita.length;
  const completa =
    1 - distanciaEdicion(escrita, palabra) / Math.max(escrita.length, palabra.length);
  return Math.max(alPrefijo * 0.95, completa);
}

export const UMBRAL_SIMILITUD = 0.7;

/** 0..1: parecido entre lo escrito y un candidato (promedio por palabra escrita). */
export function puntajeSimilitud(consulta: string, candidato: string): number {
  const q = normalizarTexto(consulta);
  const c = normalizarTexto(candidato);
  if (!q || !c) return 0;
  // Con 1–2 letras solo cuenta el prefijo de una palabra (ver similitudPalabra).
  if (q.length >= 3 && c.includes(q)) return c.startsWith(q) ? 1 : 0.95;
  const palabrasC = c.split(" ");
  const palabrasQ = q.split(" ");
  const total = palabrasQ.reduce(
    (acc, escrita) => acc + Math.max(...palabrasC.map((p) => similitudPalabra(escrita, p))),
    0,
  );
  return total / palabrasQ.length;
}

/** Los `limite` candidatos más parecidos a lo escrito, del más al menos parecido. */
export function sugerirPorSimilitud(
  consulta: string,
  candidatos: Iterable<string>,
  limite = 8,
): string[] {
  const vistos = new Set<string>();
  const puntuados: { texto: string; puntaje: number }[] = [];
  for (const texto of candidatos) {
    const clave = normalizarTexto(texto);
    if (!clave || vistos.has(clave)) continue;
    vistos.add(clave);
    const puntaje = puntajeSimilitud(consulta, texto);
    if (puntaje >= UMBRAL_SIMILITUD) puntuados.push({ texto, puntaje });
  }
  puntuados.sort(
    (a, b) =>
      b.puntaje - a.puntaje ||
      a.texto.length - b.texto.length ||
      a.texto.localeCompare(b.texto, "es"),
  );
  return puntuados.slice(0, limite).map((p) => p.texto);
}
