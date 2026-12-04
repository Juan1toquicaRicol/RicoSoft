/** Parte numérica de un número de documento del CRM ("PDV-56685" -> 56685); null si no tiene dígitos. */
export function consecutivoDelNumeroErp(erp: string | null | undefined): number | null {
  const digitos = erp?.match(/\d+/g)?.join("");
  return digitos ? Number(digitos) : null;
}

interface DocumentoOrdenable {
  fecha: Date;
  erp: string | null;
}

/**
 * Orden de la pestaña Pedidos: por el consecutivo del CRM (PDV) de mayor a menor,
 * comparado como NÚMERO (como texto "PDV-9" quedaría por encima de "PDV-10"). Los
 * pedidos sin número del CRM van al final, del más reciente al más antiguo.
 */
export function compararPorConsecutivoErpDesc(
  a: DocumentoOrdenable,
  b: DocumentoOrdenable,
): number {
  const ca = consecutivoDelNumeroErp(a.erp);
  const cb = consecutivoDelNumeroErp(b.erp);
  if (ca !== null && cb !== null) return cb - ca;
  if (ca !== null) return -1;
  if (cb !== null) return 1;
  return b.fecha.getTime() - a.fecha.getTime();
}
