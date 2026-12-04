/**
 * Fechas "solo día" (fecha de contratación, permisos): el input type="date"
 * entrega "YYYY-MM-DD", el servidor la guarda como medianoche UTC. Mostrarla
 * con la zona horaria local (UTC-5 en Colombia) la retrocedía un día
 * (06/10 -> 05/10), por eso se formatea siempre en UTC.
 */
export function formatearFechaDia(valor: string | Date): string {
  return new Date(valor).toLocaleDateString("es-CO", { timeZone: "UTC" });
}

/**
 * Fecha de un documento comercial. Siesa entrega la fecha del documento como
 * "solo día" (medianoche UTC): en zona local se vería un día antes. Los
 * documentos creados en RicoSoft traen hora real, y esos sí se formatean en zona
 * local. Un valor exactamente a medianoche UTC se trata como "solo día".
 */
export function formatearFechaDocumento(valor: string | Date): string {
  const fecha = new Date(valor);
  const soloDia =
    fecha.getUTCHours() === 0 &&
    fecha.getUTCMinutes() === 0 &&
    fecha.getUTCSeconds() === 0 &&
    fecha.getUTCMilliseconds() === 0;
  return fecha.toLocaleDateString("es-CO", soloDia ? { timeZone: "UTC" } : undefined);
}

/**
 * Hora de un documento de Siesa. Siesa guarda la hora en Bogotá pero el valor
 * llega marcado como UTC: se lee con la zona UTC para no sumarle 5 horas.
 */
export function formatearHoraDocumento(valor: string | Date): string {
  return new Date(valor).toLocaleTimeString("es-CO", {
    timeZone: "UTC",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/**
 * "Hoy" como YYYY-MM-DD en la zona horaria LOCAL. `toISOString()` devuelve la
 * fecha UTC, que de noche en Colombia ya es el día siguiente.
 */
export function hoyLocalISO(ahora: Date = new Date()): string {
  const y = ahora.getFullYear();
  const m = String(ahora.getMonth() + 1).padStart(2, "0");
  const d = String(ahora.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
