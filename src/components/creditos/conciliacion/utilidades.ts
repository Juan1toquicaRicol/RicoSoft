/** Utilidades de presentación compartidas por las vistas de la conciliación. */

export const formatFecha = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("es-CO", { timeZone: "UTC" }) : "—";

export const formatFechaHora = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("es-CO") : "—";

/** Misma clase de encabezado de tabla que Cartera Siesa. */
export const ENCABEZADO =
  "text-[11px] uppercase tracking-wider text-slate-600 font-bold px-4 py-3.5 whitespace-nowrap";

export const formatTamano = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.round(bytes / 1024)} KB`;
