import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

const TONOS = {
  error: {
    caja: "border-estado-danger-border bg-estado-danger-bg",
    titulo: "text-estado-danger-fg",
    item: "text-estado-danger-fg",
  },
  advertencia: {
    caja: "border-estado-warning-border bg-estado-warning-bg",
    titulo: "text-estado-warning-fg",
    item: "text-estado-warning-fg",
  },
  recomendacion: { caja: "border-slate-200", titulo: "text-slate-500", item: "text-slate-500" },
} as const;

/**
 * Lista de verificación (errores / advertencias / recomendaciones) compartida
 * entre la etapa "Revisar" y el diálogo de verificación final.
 */
export function BloqueVerificacion<T extends { texto: string }>({
  tono,
  titulo,
  items,
  renderItem,
}: {
  tono: keyof typeof TONOS;
  titulo: string;
  items: T[];
  /** Contenido de cada ítem; por defecto "• texto". */
  renderItem?: (item: T) => ReactNode;
}) {
  if (items.length === 0) return null;
  const t = TONOS[tono];
  return (
    <div className={cn("space-y-1 rounded-md border p-3", t.caja)}>
      <p className={cn("text-xs font-bold", t.titulo)}>{titulo}</p>
      <ul className="space-y-0.5">
        {items.map((it, i) => (
          <li key={i} className={cn("text-xs", t.item)}>
            {renderItem ? renderItem(it) : <>• {it.texto}</>}
          </li>
        ))}
      </ul>
    </div>
  );
}
