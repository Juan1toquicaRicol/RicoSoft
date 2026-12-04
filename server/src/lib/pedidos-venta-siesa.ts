/**
 * Estado legible de una línea de pedido de venta de Siesa (t431_cm_pv_movto
 * + t430_cm_pv_docto) — traducción determinística de los flags/estado
 * crudos confirmados en vivo (ver auditoría cerrada del módulo
 * "Comprometido (estimado)"). Función pura, sin acceso a datos, para poder
 * testear cada combinación de flags de forma aislada.
 *
 * Reglas — en este orden de precedencia (la primera que aplique gana):
 * 1. "Pendiente de aprobación": `indUltEstadoAprobado === false`.
 * 2. "Backorder": `indBackorderDocto === true` o `indBackorderLinea === true`.
 * 3. "Remisionado/Facturado completo": `indFacturado === true`.
 * 4. "Parcialmente facturado": `cantFacturada > 0` y `cantFacturada <
 *    cantPedida`.
 * 5. "Parcialmente remisionado": `indRemisionado === true` o
 *    (`cantRemisionada > 0` y `cantRemisionada < cantPedida`), sin
 *    facturación registrada.
 * 6. "Retenido": cualquiera de `indRetenidoMargen`, `indRetenidoCupo`,
 *    `indRetenidoMora`, `indRetenidoBloqueo`, `indRetenidoAnticipo` es true.
 *    La retención va ANTES de remisión/facturación en el flujo y NO bloquea el
 *    proceso: solo aplica mientras el pedido no tiene avance. Un pedido retenido
 *    que ya se remisionó o facturó muestra ese avance (el motivo se muestra aparte,
 *    ver motivosRetencionSiesa).
 * 7. "Aprobado": `indUltEstadoAprobado === true` y ninguna de las
 *    condiciones anteriores aplica (pedido aprobado, sin remisión/factura
 *    todavía, sin retención ni backorder).
 * 8. "En proceso": fallback neutral — combinación de flags no cubierta por
 *    las reglas anteriores (ej. datos incompletos/nulos). No se inventa
 *    ninguna regla de negocio no verificada en la auditoría.
 */
export interface FlagsPedidoVentaSiesa {
  indUltEstadoAprobado: boolean | null;
  indBackorderDocto: boolean | null;
  indBackorderLinea: boolean | null;
  indRetenidoMargen: boolean | null;
  indRetenidoCupo: boolean | null;
  indRetenidoMora: boolean | null;
  indRetenidoBloqueo: boolean | null;
  indRetenidoAnticipo: boolean | null;
  indRemisionado: boolean | null;
  indFacturado: boolean | null;
  cantPedida: number;
  cantRemisionada: number;
  cantFacturada: number;
}

export type EstadoPedidoVentaSiesa =
  | "Pendiente de aprobación"
  | "Backorder"
  | "Retenido"
  | "Remisionado/Facturado completo"
  | "Parcialmente facturado"
  | "Parcialmente remisionado"
  | "Aprobado"
  | "En proceso";

/**
 * Interpreta f430_ind_ult_estado_aprobado, que en Siesa NO es booleana. Datos reales
 * (Ricol, 30 días): 2 en ~517 PDV, y son los únicos con fecha y usuario de aprobación
 * (f430_fecha_ts_aprobacion / f430_usuario_aprobacion); 0 y 1 no tienen ninguno.
 * Por eso 2 = aprobado y 0/1 = no aprobado. Los booleanos true/false se aceptan
 * tal cual. Cualquier otro valor (o null) es desconocido: el llamador decide.
 * Interpretación inferida de los datos, pendiente de confirmar con UnoEE.
 */
export function aprobadoDesdeSiesa(valor: unknown): boolean | null {
  if (valor === true || valor === 2) return true;
  if (valor === false || valor === 0 || valor === 1) return false;
  return null;
}

/** Motivos de retención activos, con el nombre de cada bandera (ver t430 en el diseño). */
export function motivosRetencionSiesa(
  flags: Pick<
    FlagsPedidoVentaSiesa,
    | "indRetenidoMargen"
    | "indRetenidoCupo"
    | "indRetenidoMora"
    | "indRetenidoBloqueo"
    | "indRetenidoAnticipo"
  >,
): string[] {
  const motivos: string[] = [];
  if (flags.indRetenidoCupo === true) motivos.push("Cupo de crédito");
  if (flags.indRetenidoMora === true) motivos.push("Mora");
  if (flags.indRetenidoMargen === true) motivos.push("Margen");
  if (flags.indRetenidoBloqueo === true) motivos.push("Bloqueo");
  if (flags.indRetenidoAnticipo === true) motivos.push("Anticipo");
  return motivos;
}

export function determinarEstadoPedidoVentaSiesa(
  flags: FlagsPedidoVentaSiesa,
): EstadoPedidoVentaSiesa {
  if (flags.indUltEstadoAprobado === false) return "Pendiente de aprobación";

  if (flags.indBackorderDocto === true || flags.indBackorderLinea === true) return "Backorder";

  if (flags.indFacturado === true) return "Remisionado/Facturado completo";

  if (flags.cantFacturada > 0 && flags.cantFacturada < flags.cantPedida) {
    return "Parcialmente facturado";
  }

  if (
    flags.indRemisionado === true ||
    (flags.cantRemisionada > 0 && flags.cantRemisionada < flags.cantPedida)
  ) {
    return "Parcialmente remisionado";
  }

  if (motivosRetencionSiesa(flags).length > 0) return "Retenido";

  if (flags.indUltEstadoAprobado === true) return "Aprobado";

  return "En proceso";
}
