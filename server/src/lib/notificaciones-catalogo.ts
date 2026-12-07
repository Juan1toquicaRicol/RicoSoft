/**
 * Catálogo central de tipos de notificación. Los `tipo` ya persistidos son
 * texto libre (mezcla de mayúsculas y minúsculas); este catálogo NO los
 * reescribe: los clasifica para que la campana pueda agrupar/filtrar y para
 * decidir qué canales externos (correo, WhatsApp) aplican en el futuro.
 *
 *  - ACCION:  requiere que el usuario haga algo (suele tener InboxItem).
 *  - ALERTA:  situación que merece atención pero no es una tarea.
 *  - INFO:    aviso informativo del resultado de algo que el usuario inició.
 */
export type CategoriaNotificacion = "ACCION" | "ALERTA" | "INFO";

export const CATALOGO_NOTIFICACIONES: Readonly<Record<string, CategoriaNotificacion>> = {
  SOLICITUD_COMPRA_PENDIENTE: "ACCION",
  FACTURA_PENDIENTE: "ACCION",
  IMPORTACION_REVISION: "ACCION",
  despacho_novedad: "ALERTA",
  SERVICIO_RENOVACION_PROXIMA: "ALERTA",
  IMPORTACION_EMBARQUE_ALERTA: "ALERTA",
  IMPORTACION_NOVEDAD_ALTA: "ALERTA",
  IMPORTACION_SIESA_ALERTA: "ALERTA",
  SOLICITUD_COMPRA_RESUELTA: "INFO",
  SOLICITUD_COMPRA_FACTURADA: "INFO",
  despacho: "INFO",
  IMPORTACION_ORDEN_ANULADA: "INFO",
  IMPORTACION_ORDEN_CERRADA: "INFO",
  IMPORTACION_LOTE_NACIONALIZADO: "INFO",
  IMPORTACION_SIESA_ESTADO: "INFO",
};

/** Un tipo desconocido es INFO: nunca se promueve a ACCION por defecto. */
export function categoriaDeNotificacion(tipo: string): CategoriaNotificacion {
  return CATALOGO_NOTIFICACIONES[tipo] ?? "INFO";
}
