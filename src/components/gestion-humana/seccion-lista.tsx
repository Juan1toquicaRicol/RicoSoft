import type { ReactNode } from "react";
import { Search, X } from "lucide-react";

import { BloqueCargando } from "@/components/ui/bloque-cargando";
import { Input } from "@/components/ui/input";
import { TableCell, TableRow } from "@/components/ui/table";
import { SelectorAgrupacion, type OpcionAgrupacion } from "@/components/ui/selector-agrupacion";

/**
 * Fila única de la tabla cuando no hay filas que mostrar: cargando, error (con
 * reintento) o vacío. Distingue "no hay registros" de "la búsqueda no encontró".
 */
export function FilaSinResultados({
  colSpan,
  cargando,
  error,
  onReintentar,
  hayBusqueda,
  vacio,
}: {
  colSpan: number;
  cargando: boolean;
  error: string;
  onReintentar: () => void;
  hayBusqueda: boolean;
  vacio: ReactNode;
}) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={colSpan} className="p-0">
        {cargando ? (
          <BloqueCargando className="py-12" etiqueta="Cargando..." />
        ) : error ? (
          <div role="alert" className="py-12 text-center text-xs text-estado-danger-fg">
            {error}{" "}
            <button type="button" className="font-semibold underline" onClick={onReintentar}>
              Reintentar
            </button>
          </div>
        ) : hayBusqueda ? (
          <p className="py-12 text-center text-xs text-slate-500">
            Ningún registro coincide con la búsqueda.
          </p>
        ) : (
          vacio
        )}
      </TableCell>
    </TableRow>
  );
}

/** Clase común de las cabeceras de tabla de Gestión Humana. */
export const CABECERA_TABLA = "px-4 py-3 text-xs font-bold tracking-wider text-slate-600 uppercase";

/**
 * Marco común de las listas de Gestión Humana (colaboradores, permisos, faltas):
 * título, búsqueda, agrupación y acción principal en una sola barra.
 */
export function SeccionLista({
  titulo,
  descripcion,
  busqueda,
  onBusqueda,
  placeholderBusqueda,
  agrupacion,
  onAgrupacion,
  opcionesAgrupacion,
  accion,
  children,
}: {
  titulo: string;
  descripcion: string;
  busqueda: string;
  onBusqueda: (v: string) => void;
  placeholderBusqueda: string;
  agrupacion: string;
  onAgrupacion: (v: string) => void;
  opcionesAgrupacion: OpcionAgrupacion[];
  accion?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="panel overflow-hidden rounded-lg border-slate-200 bg-white shadow-2xs">
      <div className="space-y-3 border-b border-slate-200 bg-slate-50/80 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">{titulo}</h2>
            <p className="text-xs text-slate-500">{descripcion}</p>
          </div>
          {accion}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full max-w-sm flex-1">
            <Search
              className="absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
              aria-hidden
            />
            <Input
              value={busqueda}
              onChange={(e) => onBusqueda(e.target.value)}
              placeholder={placeholderBusqueda}
              aria-label={placeholderBusqueda}
              className="h-9 bg-white pr-8 pl-7 text-xs"
            />
            {busqueda && (
              <button
                type="button"
                aria-label="Borrar búsqueda"
                onClick={() => onBusqueda("")}
                className="absolute top-1/2 right-1 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:outline-none"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <SelectorAgrupacion
            value={agrupacion}
            onChange={onAgrupacion}
            opciones={opcionesAgrupacion}
          />
        </div>
      </div>
      <div className="overflow-x-auto">{children}</div>
    </section>
  );
}
