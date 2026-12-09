import {
  MaritimeTrackingProviderError,
  type ConsultaBuque,
  type ConsultaContenedor,
  type InfoBuque,
  type InfoContenedor,
  type MaritimeTrackingProvider,
} from "./maritime-tracking-provider";

/**
 * Adapter real de posición AIS: API "vessels" de VesselFinder
 * (https://api.vesselfinder.com/docs/vessels.html). Solo consulta por IMO o MMSI
 * (la API no busca por nombre). Un buque no encontrado devuelve una lista vacía
 * (sin cobro); un error llega en el cuerpo como {"error": "..."} con HTTP 200.
 *
 * NO resuelve eventos de contenedor: VesselFinder no los provee. Eso sigue
 * pendiente de una fuente de naviera/forwarder (buscarContenedor → null).
 * La clave nunca se registra en logs ni en mensajes de error.
 */
const URL_BASE = "https://api.vesselfinder.com/vessels";
const TIMEOUT_MS = 15_000;

type Fetcher = typeof fetch;

const numero = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
const texto = (v: unknown): string | null => {
  const t = typeof v === "string" ? v.trim() : "";
  return t ? t : null;
};
/** "YYYY-MM-DD HH:MM:SS[ UTC]" → Date UTC; null si no es válida. */
export function fechaUtc(v: unknown): Date | null {
  const t = texto(v);
  const m = t?.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)));
  return Number.isNaN(d.getTime()) ? null : d;
}

export class VesselFinderMaritimeTrackingProvider implements MaritimeTrackingProvider {
  readonly nombre = "vesselfinder";

  constructor(
    private readonly claveApi: string,
    private readonly fetcher: Fetcher = fetch,
  ) {}

  async buscarBuque(consulta: ConsultaBuque): Promise<InfoBuque | null> {
    const imo = consulta.imo?.replace(/\D/g, "");
    const mmsi = consulta.mmsi?.replace(/\D/g, "");
    if (!imo && !mmsi) return null; // la API no busca por nombre
    const url = new URL(URL_BASE);
    url.searchParams.set("userkey", this.claveApi);
    if (imo) url.searchParams.set("imo", imo);
    else if (mmsi) url.searchParams.set("mmsi", mmsi);

    const controlador = new AbortController();
    const temporizador = setTimeout(() => controlador.abort(), TIMEOUT_MS);
    let cuerpo: unknown;
    try {
      const r = await this.fetcher(url, {
        signal: controlador.signal,
        headers: { Accept: "application/json" },
      });
      if (!r.ok)
        throw new MaritimeTrackingProviderError(`VesselFinder respondió con estado ${r.status}.`);
      cuerpo = await r.json();
    } catch (error) {
      if (error instanceof MaritimeTrackingProviderError) throw error;
      throw new MaritimeTrackingProviderError("No fue posible consultar VesselFinder.");
    } finally {
      clearTimeout(temporizador);
    }

    if (
      cuerpo &&
      !Array.isArray(cuerpo) &&
      typeof (cuerpo as { error?: unknown }).error === "string"
    ) {
      // Sin la clave: el mensaje del proveedor no la contiene, pero se acota por seguridad.
      throw new MaritimeTrackingProviderError(
        `VesselFinder: ${(cuerpo as { error: string }).error.slice(0, 200)}`,
      );
    }
    if (!Array.isArray(cuerpo) || cuerpo.length === 0) return null;
    const ais = (cuerpo[0] as { AIS?: Record<string, unknown> }).AIS;
    if (!ais) return null;

    const lat = numero(ais.LATITUDE);
    const lon = numero(ais.LONGITUDE);
    const marca = fechaUtc(ais.TIMESTAMP);
    if (lat === null || lon === null || !marca) return null;
    const imoLeido = numero(ais.IMO);
    return {
      nombre: texto(ais.NAME),
      imo: imoLeido && imoLeido > 0 ? String(imoLeido) : (imo ?? null),
      mmsi: numero(ais.MMSI) ? String(numero(ais.MMSI)) : (mmsi ?? null),
      latitud: lat,
      longitud: lon,
      velocidadNudos: numero(ais.SPEED),
      rumboGrados: numero(ais.COURSE),
      destino: texto(ais.DESTINATION),
      etaEstimada: fechaUtc(ais.ETA),
      ultimaActualizacion: marca,
    };
  }

  async buscarContenedor(_consulta: ConsultaContenedor): Promise<InfoContenedor | null> {
    return null;
  }
}
