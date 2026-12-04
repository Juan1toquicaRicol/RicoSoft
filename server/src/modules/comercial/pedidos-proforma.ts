/**
 * Lógica pura de la proforma creada desde un pedido: qué se factura (lo
 * remisionado en Siesa) y qué retenciones aplican (lo que Siesa tiene
 * parametrizado para el cliente, con los porcentajes de la configuración de la
 * empresa).
 */

export interface LineaSiesaRemisionable {
  itemRowId: number | null;
  cantidadRemisionada: number;
}

/**
 * Cantidad remisionada de cada ítem del pedido, en el mismo orden. Las líneas
 * del pedido local y las de Siesa se emparejan por posición, y la posición solo
 * vale si el ítem coincide. Si no cuadran (distinto número de líneas o de ítems)
 * devuelve null: no se adivina.
 */
export function cantidadesRemisionadas(
  itemsPedido: { itemRowId: number | null }[],
  lineasSiesa: LineaSiesaRemisionable[],
): number[] | null {
  if (itemsPedido.length !== lineasSiesa.length) return null;
  const cantidades: number[] = [];
  for (let i = 0; i < lineasSiesa.length; i++) {
    if (itemsPedido[i].itemRowId !== lineasSiesa[i].itemRowId) return null;
    cantidades.push(lineasSiesa[i].cantidadRemisionada);
  }
  return cantidades;
}

/**
 * Lo que factura la proforma: lo remisionado si el pedido ya tiene remisiones;
 * si todavía no hay ninguna (o no está vinculado a Siesa), lo pedido.
 */
export function cantidadesAFacturar(pedidas: number[], remisionadas: number[] | null): number[] {
  if (remisionadas && remisionadas.some((c) => c > 0)) return remisionadas;
  return pedidas;
}

/** Clases de retención de Siesa (t038): Renta, IVA, ICA y su variante de Yumbo. */
export const CLASE_RETENCION = { RENTA: 1, IVA: 2, ICA: 3, ICA_YUMBO: 34 } as const;

export interface ParametrosRetencion {
  aplicaRetencion: boolean;
  retencionPct: number;
  aplicaRetencionIva: boolean;
  retencionIvaPct: number;
  aplicaIca: boolean;
  icaPct: number;
}

export interface PorcentajesRetencion {
  retencionFuentePct: number;
  retencionIvaPct: number;
  retencionIcaPct: number;
}

/**
 * Qué retenciones aplican a un cliente, a partir de su parametrización en Siesa
 * (`aplicaPorClase`: clase -> aplica). Los porcentajes vienen de la configuración
 * de la empresa, no de Siesa. CREE no tiene campo en la proforma y no se toma.
 */
export function retencionesDeCliente(
  aplicaPorClase: Map<number, boolean>,
  porcentajes: PorcentajesRetencion,
): ParametrosRetencion {
  return {
    aplicaRetencion: aplicaPorClase.get(CLASE_RETENCION.RENTA) === true,
    retencionPct: porcentajes.retencionFuentePct,
    aplicaRetencionIva: aplicaPorClase.get(CLASE_RETENCION.IVA) === true,
    retencionIvaPct: porcentajes.retencionIvaPct,
    aplicaIca:
      aplicaPorClase.get(CLASE_RETENCION.ICA) === true ||
      aplicaPorClase.get(CLASE_RETENCION.ICA_YUMBO) === true,
    icaPct: porcentajes.retencionIcaPct,
  };
}
