import type { Despacho } from "@/hooks/use-despachos";
import type { RemisionDespacho } from "@/hooks/use-comercial";

/** Remisiones vigentes que aún no tienen despacho logístico (puro, probado aparte). */
export function remisionesSinDespacho(
  remisiones: Pick<RemisionDespacho, "remisionRowId" | "anulada">[],
  despachos: Pick<Despacho, "origenTipo" | "siesaDocRowId">[],
): number[] {
  const registradas = new Set(
    despachos.filter((d) => d.origenTipo === "REMISION").map((d) => d.siesaDocRowId),
  );
  return remisiones
    .filter((r) => !r.anulada && !registradas.has(r.remisionRowId))
    .map((r) => r.remisionRowId);
}

/**
 * Un pedido con remisión ya tiene la mercancía en despacho o despachada: la remisión
 * es la salida física. Parcial = en despacho (aún queda por remisionar); completo =
 * despachado. Sin remisiones no se afirma nada.
 */
export function etiquetaPorRemision(estadoRemision: string | null | undefined): string | null {
  if (estadoRemision === "Remisionado completo") return "Remisionado completo: pedido despachado.";
  if (estadoRemision === "Parcialmente remisionado")
    return "Remisión parcial: pedido en despacho (queda cantidad por remisionar).";
  return null;
}
