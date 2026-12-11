/** Piezas visuales compartidas por Cartera Siesa y la copia de Conciliación. Solo presentación. */
import { ChevronDown, ChevronLeft, ChevronRight, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { money } from "@/lib/data";
import { cn } from "@/lib/utils";

interface Totales {
  porRecaudar: number;
  vencido: number;
  porVencer: number;
  alDia: number;
  clientesEnMora: number;
}

const TRAMOS = [
  { estado: "Vencido", clave: "vencido", color: "bg-red-600" },
  { estado: "Por vencer", clave: "porVencer", color: "bg-amber-500" },
  { estado: "Al día", clave: "alDia", color: "bg-emerald-600" },
] as const;

const TARJETA =
  "flex cursor-pointer flex-col items-start rounded-xl border bg-white p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-blue-800";
const ACTIVA = "border-blue-800 ring-1 ring-blue-800";
const INACTIVA = "border-slate-200 hover:border-slate-400";

/** Totales de toda la cartera. Cada tarjeta filtra la tabla de clientes por ese estado. */
export function ResumenCartera({
  resumen,
  estado,
  onEstado,
}: {
  resumen: Totales;
  estado: string;
  onEstado: (estado: string) => void;
}) {
  const suma = resumen.vencido + resumen.porVencer + resumen.alDia;
  const pct = (n: number) => (suma > 0 ? (n / suma) * 100 : 0);

  return (
    <div className="space-y-3 p-4">
      <div
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
        role="group"
        aria-label="Filtrar clientes por estado de cartera"
      >
        <button
          type="button"
          onClick={() => onEstado("Todos")}
          aria-pressed={estado === "Todos"}
          className={cn(TARJETA, estado === "Todos" ? ACTIVA : INACTIVA)}
        >
          <span className="text-xs font-semibold text-slate-600">Por recaudar</span>
          <span className="num mt-1 break-all text-xl font-bold text-slate-900">
            {money(resumen.porRecaudar)}
          </span>
          <span className="mt-1 text-xs text-slate-500">
            Clientes en mora: <span className="num font-semibold">{resumen.clientesEnMora}</span>
          </span>
        </button>
        {TRAMOS.map((t) => (
          <button
            key={t.estado}
            type="button"
            onClick={() => onEstado(estado === t.estado ? "Todos" : t.estado)}
            aria-pressed={estado === t.estado}
            className={cn(TARJETA, estado === t.estado ? ACTIVA : INACTIVA)}
          >
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
              <span className={cn("h-2 w-2 rounded-full", t.color)} aria-hidden="true" />
              {t.estado}
            </span>
            <span className="num mt-1 break-all text-xl font-bold text-slate-900">
              {money(resumen[t.clave])}
            </span>
            <span className="mt-1 text-xs text-slate-500">
              {Math.round(pct(resumen[t.clave]))}% del total por recaudar
            </span>
          </button>
        ))}
      </div>

      {suma > 0 && (
        <div
          className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-slate-100"
          aria-hidden="true"
        >
          {TRAMOS.map((t) => (
            <div
              key={t.estado}
              className={cn("h-full", t.color)}
              style={{ width: `${pct(resumen[t.clave])}%` }}
              title={t.estado}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function BuscadorClientes({
  search,
  onSearch,
  estado,
  onQuitarEstado,
}: {
  search: string;
  onSearch: (valor: string) => void;
  estado: string;
  onQuitarEstado: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-y border-slate-200 bg-slate-50/60 px-4 py-2.5">
      <div className="relative w-full max-w-sm">
        <Search
          className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
          aria-hidden="true"
        />
        <Input
          placeholder="Buscar por cliente o NIT..."
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          className="h-9 border-slate-300 bg-white pl-8 text-xs"
          aria-label="Buscar por cliente o NIT"
        />
      </div>
      {estado !== "Todos" && (
        <button
          type="button"
          onClick={onQuitarEstado}
          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-blue-800 px-3 text-xs font-semibold text-white hover:bg-blue-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800"
          aria-label={`Quitar el filtro ${estado}`}
        >
          Solo: {estado} <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
      <p className="ml-auto text-xs text-slate-500">
        El filtro y la búsqueda afectan solo la tabla, no los totales de arriba.
      </p>
    </div>
  );
}

/** Botón que abre y cierra el detalle de una fila (la fila entera también responde al clic). */
export function BotonExpandir({ abierto, nombre }: { abierto: boolean; nombre: string }) {
  return (
    // Sin onClick propio: el clic (y el Enter del teclado) sube a la fila.
    <button
      type="button"
      aria-expanded={abierto}
      aria-label={`${abierto ? "Ocultar" : "Ver"} los documentos de ${nombre}`}
      className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-slate-500 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-800"
    >
      <ChevronDown
        className={cn("h-4 w-4 transition-transform", abierto && "rotate-180")}
        aria-hidden="true"
      />
    </button>
  );
}

export function Paginacion({
  texto,
  page,
  totalPages,
  loading,
  onPagina,
}: {
  texto: string;
  page: number;
  totalPages: number;
  loading: boolean;
  onPagina: (page: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/80 px-4 py-3">
      <p className="text-xs text-slate-500">{texto}</p>
      {totalPages > 1 && (
        <div className="flex items-center gap-2">
          <Button
            size="xs"
            variant="outline"
            disabled={page <= 1 || loading}
            onClick={() => onPagina(page - 1)}
            className="h-8 gap-1 text-xs font-bold"
          >
            <ChevronLeft className="h-3 w-3" aria-hidden="true" /> Anterior
          </Button>
          <span className="num text-xs text-slate-600">
            {page} / {totalPages}
          </span>
          <Button
            size="xs"
            variant="outline"
            disabled={page >= totalPages || loading}
            onClick={() => onPagina(page + 1)}
            className="h-8 gap-1 text-xs font-bold"
          >
            Siguiente <ChevronRight className="h-3 w-3" aria-hidden="true" />
          </Button>
        </div>
      )}
    </div>
  );
}
