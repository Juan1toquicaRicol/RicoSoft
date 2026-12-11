import { ResumenEjecutivoImportacion } from "@/components/importaciones/resumen-importacion-panel";
import { Badge } from "@/components/ui/badge";
import {
  ImportacionResumen,
  ImportacionProgreso,
  ImportacionAccionesPendientes,
} from "@/components/importaciones/orden-detalle";
import { type OrdenCompraIntl } from "@/hooks/use-importaciones";

/** Pestaña Resumen: situación, progreso, pendientes y requisitos del proveedor. */
export function PestanaResumen({ orden }: { orden: OrdenCompraIntl }) {
  return (
    <>
      <ImportacionResumen orden={orden} />
      <ImportacionProgreso orden={orden} />
      <ResumenEjecutivoImportacion orden={orden} />
      <ImportacionAccionesPendientes orden={orden} />

      {orden.proveedor && orden.proveedor.requisitos.length > 0 && (
        <div className="panel bg-white border-slate-200 rounded-lg overflow-hidden shadow-2xs">
          <div className="border-b border-slate-200 p-4 bg-slate-50/80">
            <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
              Requisitos del Proveedor
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Vigentes hoy para {orden.proveedor.nombre} — administrados en Importaciones →
              Proveedores y Requisitos.
            </p>
          </div>
          <ul className="divide-y divide-slate-100">
            {orden.proveedor.requisitos.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
                <Badge
                  variant="outline"
                  className="border-slate-300 bg-slate-50 text-slate-600 text-xs"
                >
                  {r.tipo}
                </Badge>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-800 truncate">{r.nombre}</p>
                  {r.descripcion && (
                    <p className="text-xs text-slate-500 truncate">{r.descripcion}</p>
                  )}
                </div>
                {r.obligatorio && (
                  <Badge
                    variant="outline"
                    className="border-slate-300 bg-slate-900 text-white text-xs shrink-0"
                  >
                    Obligatorio
                  </Badge>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!orden.proveedor && (
        <p className="text-xs text-slate-500">
          Proveedor no vinculado al catálogo — sin requisitos asociados.
        </p>
      )}
    </>
  );
}
