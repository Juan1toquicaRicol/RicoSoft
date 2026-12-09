/**
 * Configuración de las fuentes de "Consultar estado" de un embarque (solo
 * lectura por scraping de páginas). Todo por variables de entorno, mismo
 * patrón que integrations/maritime-tracking/config.ts.
 *
 * Cada plantilla de URL debe contener `{bl}` (y opcionalmente `{contenedor}`),
 * que se reemplaza por el valor codificado del embarque. Sin plantilla, la
 * fuente queda NO_CONFIGURADA: el sistema nunca inventa una URL.
 *
 * Seguridad: solo https y solo hosts listados en IMPORTACIONES_ESTADO_HOSTS
 * (ver fuente-html.ts). Sin host permitido, ninguna fuente se consulta.
 */
export interface FuenteEstadoConfig {
  /** Clave estable usada en la respuesta de la API. */
  clave: "tracking" | "documentos";
  nombre: string;
  plantillaUrl: string | null;
}

export interface ConfigEstadoImportacion {
  fuentes: FuenteEstadoConfig[];
  hostsPermitidos: string[];
  timeoutMs: number;
  maxBytes: number;
}

export function leerConfigEstadoImportacion(): ConfigEstadoImportacion {
  const plantilla = (valor: string | undefined) => {
    const limpia = valor?.trim();
    return limpia ? limpia : null;
  };
  const hostsPermitidos = (process.env.IMPORTACIONES_ESTADO_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return {
    fuentes: [
      {
        clave: "tracking",
        nombre: "Tracking",
        plantillaUrl: plantilla(process.env.IMPORTACIONES_ESTADO_TRACKING_URL),
      },
      {
        clave: "documentos",
        nombre: "Documentos",
        plantillaUrl: plantilla(process.env.IMPORTACIONES_ESTADO_DOCUMENTOS_URL),
      },
    ],
    hostsPermitidos,
    timeoutMs: Number(process.env.IMPORTACIONES_ESTADO_TIMEOUT_MS) || 10_000,
    maxBytes: Number(process.env.IMPORTACIONES_ESTADO_MAX_BYTES) || 2_000_000,
  };
}
