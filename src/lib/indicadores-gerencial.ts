import type { IndicadorGerencial, NivelIndicador } from "@/hooks/use-gerencial";

/** Más grave primero: lo que requiere acción aparece arriba en cada grupo. */
const ORDEN_NIVEL: Record<NivelIndicador, number> = {
  critico: 0,
  alto: 1,
  medio: 2,
  bajo: 3,
  informativo: 4,
};

/** Ordena de más a menos grave sin alterar el orden original entre iguales. */
export function ordenarPorGravedad<T extends Pick<IndicadorGerencial, "nivel">>(
  indicadores: T[],
): T[] {
  return [...indicadores].sort((a, b) => ORDEN_NIVEL[a.nivel] - ORDEN_NIVEL[b.nivel]);
}
