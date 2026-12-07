import { Loader2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

/** Esqueleto de la app (barra lateral + encabezado + contenido) mostrado mientras
 * se resuelve la sesión. Replica la estructura de AppShell para evitar saltos de
 * layout cuando llega el contenido real. */
export function AppShellSkeleton() {
  return (
    <div
      className="min-h-screen bg-slate-100 flex text-slate-800"
      role="status"
      aria-busy="true"
      aria-label="Cargando"
    >
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-slate-200 bg-white h-screen sticky top-0">
        <div className="p-5 border-b border-slate-200 flex items-center gap-3">
          <Skeleton className="h-12 w-12" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-3 w-16" />
          </div>
        </div>
        <div className="flex-1 p-4 space-y-2">
          <Skeleton className="h-3 w-28 mb-3" />
          {Array.from({ length: 7 }).map((_, i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 shrink-0 border-b border-slate-200 bg-white px-6 flex items-center justify-between">
          <div className="space-y-2">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-3 w-72 max-w-full" />
          </div>
          <Skeleton className="h-9 w-9 rounded-full" />
        </header>
        <main className="relative flex-1 p-6 space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-24 w-full" />
            ))}
          </div>
          <Skeleton className="h-72 w-full" />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
          </div>
        </main>
      </div>
    </div>
  );
}
