/**
 * Regla pura: ¿este pedido del CRM debe generar su proforma automáticamente?
 * Sin acceso a datos ni a Siesa, para testear cada caso de forma aislada.
 *
 * La condición que dispara la proforma es un código de t208 que depende de la
 * compañía Siesa (verificado: en Ricol "CON" = CREDITO A 1 DIA; en Flexipack
 * "CON" = CONTADO). Por eso el código llega desde la configuración del tenant
 * y nunca se asume aquí.
 */

export interface PedidoParaProformaAutomatica {
  /** f430_id_cond_pago del PDV en Siesa (código de t208). */
  condicionPagoCodigo: string | null;
  /** Estado comercial local del pedido. */
  estado: string;
  /** Proforma ya creada para el pedido (si existe, no se vuelve a generar). */
  proformaId: string | null;
}

export type MotivoNoAutomatica =
  "SIN_CONDICION_DISPARADORA" | "CONDICION_NO_COINCIDE" | "YA_TIENE_PROFORMA" | "PEDIDO_ANULADO";

export type DecisionProformaAutomatica =
  { generar: true } | { generar: false; motivo: MotivoNoAutomatica };

export function decidirProformaAutomatica(
  pedido: PedidoParaProformaAutomatica,
  condicionDisparadora: string | null,
): DecisionProformaAutomatica {
  if (!condicionDisparadora) return { generar: false, motivo: "SIN_CONDICION_DISPARADORA" };
  if (pedido.estado === "ANULADO") return { generar: false, motivo: "PEDIDO_ANULADO" };
  if (pedido.proformaId) return { generar: false, motivo: "YA_TIENE_PROFORMA" };
  if (pedido.condicionPagoCodigo?.trim() !== condicionDisparadora.trim()) {
    return { generar: false, motivo: "CONDICION_NO_COINCIDE" };
  }
  return { generar: true };
}
