/**
 * Lectura controlada de una página HTML de una fuente externa.
 *
 * Guardas (anti-SSRF y anti-abuso):
 * - solo https;
 * - host exactamente en la lista permitida (IMPORTACIONES_ESTADO_HOSTS);
 * - sin seguir redirecciones (cualquier 3xx se trata como fallo);
 * - timeout y tamaño máximo de respuesta;
 * - solo respuestas text/html.
 */
export class FuenteNoPermitidaError extends Error {
  constructor(motivo: string) {
    super(motivo);
    this.name = "FuenteNoPermitidaError";
  }
}

export class FuenteNoDisponibleError extends Error {
  constructor(motivo: string) {
    super(motivo);
    this.name = "FuenteNoDisponibleError";
  }
}

export function validarUrlFuente(url: string, hostsPermitidos: string[]): URL {
  let parseada: URL;
  try {
    parseada = new URL(url);
  } catch {
    throw new FuenteNoPermitidaError("La URL de la fuente no es válida.");
  }
  if (parseada.protocol !== "https:") {
    throw new FuenteNoPermitidaError("Solo se consultan fuentes por https.");
  }
  if (parseada.username || parseada.password) {
    throw new FuenteNoPermitidaError("La URL de la fuente no puede llevar credenciales.");
  }
  if (!hostsPermitidos.includes(parseada.hostname.toLowerCase())) {
    throw new FuenteNoPermitidaError("El host de la fuente no está en la lista permitida.");
  }
  return parseada;
}

export async function leerPaginaFuente(
  url: string,
  opciones: { hostsPermitidos: string[]; timeoutMs: number; maxBytes: number },
): Promise<string> {
  const destino = validarUrlFuente(url, opciones.hostsPermitidos);
  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), opciones.timeoutMs);
  let respuesta: Response;
  try {
    respuesta = await fetch(destino, {
      method: "GET",
      redirect: "manual",
      signal: controlador.signal,
      headers: { Accept: "text/html" },
    });
  } catch {
    throw new FuenteNoDisponibleError("No fue posible conectar con la fuente.");
  } finally {
    clearTimeout(temporizador);
  }

  if (respuesta.status < 200 || respuesta.status >= 300) {
    throw new FuenteNoDisponibleError(`La fuente respondió con estado ${respuesta.status}.`);
  }
  const tipo = respuesta.headers.get("content-type") ?? "";
  if (!tipo.toLowerCase().includes("text/html")) {
    throw new FuenteNoDisponibleError("La fuente no devolvió una página HTML.");
  }
  const declarado = Number(respuesta.headers.get("content-length"));
  if (declarado > opciones.maxBytes) {
    throw new FuenteNoDisponibleError("La página de la fuente excede el tamaño permitido.");
  }
  const buffer = await respuesta.arrayBuffer();
  if (buffer.byteLength > opciones.maxBytes) {
    throw new FuenteNoDisponibleError("La página de la fuente excede el tamaño permitido.");
  }
  return new TextDecoder("utf-8").decode(buffer);
}
