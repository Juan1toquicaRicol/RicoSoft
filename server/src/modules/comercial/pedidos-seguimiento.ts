/**
 * Seguimiento de un PedidoComercial: reconstruye su historial a partir de los
 * eventos que ya se guardan en `Auditoria` (entidadTipo = "PedidoComercial").
 * No hay tabla de eventos propia: se reutiliza el mismo mecanismo de trazabilidad
 * que usan Despachos y Servicios.
 */

export const ENTIDAD_AUDITORIA_PEDIDO = "PedidoComercial";

const ETIQUETAS_ACCION: Record<string, string> = {
  PEDIDO_COMERCIAL_CREADO: "Pedido creado",
  PEDIDO_COMERCIAL_SIESA_CREADO: "Ingresado desde Siesa",
  PEDIDO_COMERCIAL_PROFORMA_VINCULADA: "Proforma creada",
  PEDIDO_COMERCIAL_PROFORMA_DESVINCULADA: "Proforma eliminada",
  PEDIDO_COMERCIAL_PROFORMA_EDITADA: "Proforma editada",
  PEDIDO_COMERCIAL_CONFIRMADO: "Pedido confirmado",
  PEDIDO_COMERCIAL_LISTO_PARA_ERP: "Marcado listo para ERP",
  PEDIDO_COMERCIAL_ERP_VINCULADO: "Vinculado con Siesa",
  PEDIDO_COMERCIAL_ANULADO: "Pedido anulado",
};

export interface EventoAuditoriaPedido {
  id: string;
  accion: string;
  detalle: string;
  datosAnteriores: string | null;
  datosNuevos: string | null;
  createdAt: Date;
  usuario: { nombre: string } | null;
}

export interface EventoSeguimientoPedido {
  id: string;
  fecha: Date;
  accion: string;
  etiqueta: string;
  detalle: string;
  actor: string;
  estadoAnterior: string | null;
  estadoNuevo: string | null;
}

/** Lee `estado` de un JSON de auditoría; un JSON ilegible o sin estado da null. */
function estadoDe(json: string | null): string | null {
  if (!json) return null;
  try {
    const valor = (JSON.parse(json) as { estado?: unknown }).estado;
    return typeof valor === "string" ? valor : null;
  } catch {
    return null;
  }
}

/**
 * Eventos en orden cronológico. El borrado definitivo no se muestra: el pedido
 * ya no existe, así que su seguimiento tampoco se consulta.
 */
export function construirSeguimiento(eventos: EventoAuditoriaPedido[]): EventoSeguimientoPedido[] {
  return eventos
    .filter((e) => e.accion !== "PEDIDO_COMERCIAL_ELIMINADO")
    .map((e) => ({
      id: e.id,
      fecha: e.createdAt,
      accion: e.accion,
      etiqueta: ETIQUETAS_ACCION[e.accion] ?? e.accion,
      detalle: e.detalle,
      actor: e.usuario?.nombre ?? "Sistema",
      estadoAnterior: estadoDe(e.datosAnteriores),
      estadoNuevo: estadoDe(e.datosNuevos),
    }))
    .sort((a, b) => a.fecha.getTime() - b.fecha.getTime());
}
