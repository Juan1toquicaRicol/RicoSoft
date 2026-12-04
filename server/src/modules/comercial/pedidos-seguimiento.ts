/**
 * Seguimiento de un PedidoComercial: reconstruye su historial a partir de los
 * eventos que ya se guardan en `Auditoria` (entidadTipo = "PedidoComercial").
 * No hay tabla de eventos propia: se reutiliza el mismo mecanismo de trazabilidad
 * que usan Despachos y Servicios.
 */

export const ENTIDAD_AUDITORIA_PEDIDO = "PedidoComercial";

const ETIQUETAS_ACCION: Record<string, string> = {
  PEDIDO_COMERCIAL_CREADO: "Pedido creado",
  PEDIDO_COMERCIAL_SIESA_CREADO: "Pedido creado",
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
  /** Dónde ocurrió: una acción hecha en RicoSoft o un hecho leído de Siesa (solo lectura). */
  origen: "ricosoft" | "siesa";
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
 * Los eventos guardados antes de retirar el consecutivo interno lo traen en el texto
 * ("confirmó el pedido PC-00001."). Se quita al mostrarlo; la auditoría no se modifica.
 */
export function sinConsecutivoInterno(texto: string): string {
  return texto.replace(/\s*PC-\d+/g, "").replace(/\s+([.,;:])/g, "$1");
}

/** Acción de auditoría con la que se registra un pedido traído del CRM (Siesa). */
const ACCION_PEDIDO_DEL_CRM = "PEDIDO_COMERCIAL_SIESA_CREADO";

/**
 * Eventos en orden cronológico. El borrado definitivo no se muestra: el pedido
 * ya no existe, así que su seguimiento tampoco se consulta.
 *
 * Un pedido traído del CRM se muestra como "Pedido creado" · "Desde el CRM", a nombre de
 * quien lo creó allí (el vendedor del pedido). Se resuelve al leer, así cubre también los
 * eventos ya guardados con el texto anterior ("... desde Siesa", con el consecutivo interno).
 * El actor de la auditoría de ese evento es quien abrió la bandeja y disparó la ingesta,
 * no quien creó el pedido; por eso no se usa. Si no hay vendedor, se conserva el actor.
 */
export function construirSeguimiento(
  eventos: EventoAuditoriaPedido[],
  creadorCrm?: string | null,
  creadoEnCrmEl?: Date | null,
): EventoSeguimientoPedido[] {
  return eventos
    .filter((e) => e.accion !== "PEDIDO_COMERCIAL_ELIMINADO")
    .map((e) => {
      const delCrm = e.accion === ACCION_PEDIDO_DEL_CRM;
      return {
        id: e.id,
        origen: "ricosoft" as const,
        // Un pedido del CRM se registra en RicoSoft cuando alguien abre la bandeja, que puede ser
        // mucho después de crearse (incluso tras remisionarse): se usa la fecha real de Siesa.
        fecha: delCrm && creadoEnCrmEl ? instanteDesdeSiesa(creadoEnCrmEl) : e.createdAt,
        accion: e.accion,
        etiqueta: ETIQUETAS_ACCION[e.accion] ?? e.accion,
        detalle: delCrm ? "Desde el CRM" : sinConsecutivoInterno(e.detalle),
        actor: (delCrm ? creadorCrm?.trim() : null) || (e.usuario?.nombre ?? "Sistema"),
        estadoAnterior: estadoDe(e.datosAnteriores),
        estadoNuevo: estadoDe(e.datosNuevos),
      };
    })
    .sort((a, b) => a.fecha.getTime() - b.fecha.getTime());
}

// ---------------------------------------------------------------------------
// Hechos de Siesa (solo lectura): aprobación/compromiso, remisiones y facturas.
// ---------------------------------------------------------------------------

export interface RemisionSiesaPedido {
  rowId: number;
  numero: string | null;
  fecha: Date | null;
  actor: string | null;
  /** Cantidad remisionada de ESTE pedido en esa remisión. */
  cantidad: number;
  facturaRowId: number | null;
  facturaNumero: string | null;
  facturaFecha: Date | null;
  facturaActor: string | null;
}

export interface HechosSiesaPedido {
  /** f430_fecha_ts_creacion: cuándo se creó el pedido en el CRM de Siesa. */
  creadoEl: Date | null;
  aprobadoEl: Date | null;
  aprobadoPor: string | null;
  cantidadPedida: number;
  cantidadComprometida: number;
  motivosRetencion: string[];
  retenidoPor: string | null;
  retenidoEl: Date | null;
  remisiones: RemisionSiesaPedido[];
}

/**
 * Siesa guarda sus marcas de tiempo como hora local de Colombia sin zona horaria y el
 * driver las entrega etiquetadas como UTC. Colombia es UTC-5 todo el año (sin horario de
 * verano): se suman 5 h para obtener el instante real y que el navegador lo muestre bien.
 * Verificado contra una factura creada a las 14:19 locales (Siesa devolvió 14:19Z).
 */
export function instanteDesdeSiesa(fecha: Date): Date {
  return new Date(fecha.getTime() + 5 * 60 * 60 * 1000);
}

const cantidadTexto = (n: number) => n.toLocaleString("es-CO", { maximumFractionDigits: 2 });

/**
 * Eventos que Siesa permite reconstruir para un pedido ya vinculado:
 *  - Aprobado en Siesa (f430_fecha_ts_aprobacion).
 *  - Cantidad comprometida: Siesa NO guarda una fecha propia del compromiso (solo la
 *    cantidad actual en f431_cant1_comprometida); se muestra con la fecha de aprobación
 *    y solo mientras haya cantidad comprometida vigente. NO VERIFICADO que el compromiso
 *    ocurra siempre en el momento de la aprobación.
 *  - Retenido en Siesa, si hoy tiene retención activa.
 *  - Una remisión por documento (con el acumulado remisionado) y una factura por documento.
 */
export function construirEventosSiesa(hechos: HechosSiesaPedido): EventoSeguimientoPedido[] {
  const eventos: EventoSeguimientoPedido[] = [];
  const base = {
    origen: "siesa" as const,
    estadoAnterior: null,
    estadoNuevo: null,
  };

  if (hechos.aprobadoEl) {
    eventos.push({
      ...base,
      id: "siesa-aprobado",
      fecha: instanteDesdeSiesa(hechos.aprobadoEl),
      accion: "SIESA_APROBADO",
      etiqueta: "Aprobado en Siesa",
      detalle: "El pedido fue aprobado en Siesa.",
      actor: hechos.aprobadoPor ?? "Siesa",
    });
    if (hechos.cantidadComprometida > 0) {
      eventos.push({
        ...base,
        id: "siesa-comprometido",
        fecha: instanteDesdeSiesa(hechos.aprobadoEl),
        accion: "SIESA_COMPROMETIDO",
        etiqueta: "Cantidad comprometida",
        detalle: `${cantidadTexto(hechos.cantidadComprometida)} de ${cantidadTexto(hechos.cantidadPedida)} comprometidas en inventario.`,
        actor: "Siesa",
      });
    }
  }

  if (hechos.motivosRetencion.length > 0 && hechos.retenidoEl) {
    eventos.push({
      ...base,
      id: "siesa-retenido",
      fecha: instanteDesdeSiesa(hechos.retenidoEl),
      accion: "SIESA_RETENIDO",
      etiqueta: "Retenido en Siesa",
      detalle: `Motivo: ${hechos.motivosRetencion.join(", ")}.`,
      actor: hechos.retenidoPor ?? "Siesa",
    });
  }

  let acumulado = 0;
  const facturas = new Map<number, { remisiones: string[]; fila: RemisionSiesaPedido }>();
  for (const r of hechos.remisiones) {
    acumulado += r.cantidad;
    const numero = r.numero ?? `Doc. ${r.rowId}`;
    if (r.fecha) {
      eventos.push({
        ...base,
        id: `siesa-remision-${r.rowId}`,
        fecha: instanteDesdeSiesa(r.fecha),
        accion: "SIESA_REMISION",
        etiqueta: `Remisión ${numero}`,
        detalle: `Se remisionaron ${cantidadTexto(r.cantidad)} (acumulado ${cantidadTexto(acumulado)} de ${cantidadTexto(hechos.cantidadPedida)}).`,
        actor: r.actor ?? "Siesa",
      });
    }
    if (r.facturaRowId !== null) {
      const f = facturas.get(r.facturaRowId) ?? { remisiones: [], fila: r };
      f.remisiones.push(numero);
      facturas.set(r.facturaRowId, f);
    }
  }
  for (const [facturaRowId, { remisiones, fila }] of facturas) {
    if (!fila.facturaFecha) continue;
    eventos.push({
      ...base,
      id: `siesa-factura-${facturaRowId}`,
      fecha: instanteDesdeSiesa(fila.facturaFecha),
      accion: "SIESA_FACTURA",
      etiqueta: `Factura ${fila.facturaNumero ?? `Doc. ${facturaRowId}`}`,
      detalle: `Factura de ${remisiones.length > 1 ? "las remisiones" : "la remisión"} ${remisiones.join(", ")}.`,
      actor: fila.facturaActor ?? "Siesa",
    });
  }
  return eventos;
}

/** Une los eventos de RicoSoft y los de Siesa en orden cronológico (estable ante empates). */
export function unirSeguimiento(
  ricosoft: EventoSeguimientoPedido[],
  siesa: EventoSeguimientoPedido[],
): EventoSeguimientoPedido[] {
  return [...ricosoft, ...siesa]
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.fecha.getTime() - b.e.fecha.getTime() || a.i - b.i)
    .map(({ e }) => e);
}
