import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const ANCHOS = ["w-3/4", "w-full", "w-5/6", "w-2/3", "w-11/12", "w-1/2"];

/**
 * Silueta de carga para el lugar donde aparecerá el contenido (tabla, lista,
 * ficha). Evita que la pantalla "salte" cuando llegan los datos. El texto
 * queda disponible para lectores de pantalla.
 */
export function BloqueCargando({
  etiqueta = "Cargando…",
  lineas = 3,
  className,
}: {
  etiqueta?: string;
  lineas?: number;
  className?: string;
}) {
  return (
    <div role="status" aria-live="polite" className={cn("w-full space-y-2", className)}>
      <span className="sr-only">{etiqueta}</span>
      {Array.from({ length: lineas }, (_, i) => (
        <Skeleton key={i} className={cn("h-4 bg-slate-200/70", ANCHOS[i % ANCHOS.length])} />
      ))}
    </div>
  );
}
