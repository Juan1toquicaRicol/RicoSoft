/**
 * Filtros de la bandeja de Gestión Comercial: buscador, estado y periodo a la vista;
 * lo demás (cliente, vendedor, fechas, valor) en «Más filtros».
 */
import type { ReactNode } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";

import { CampoSugerencias } from "@/components/campo-sugerencias";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { DocumentoBandeja } from "@/hooks/use-comercial";
import { money } from "@/lib/data";
import {
  ESTADOS_FILTRO_PEDIDO,
  ESTADOS_FILTRO_PROFORMA,
  FILTROS_VACIOS,
  PERIODOS,
  contarFiltrosActivos,
  filtrosActivosVisibles,
  periodoDe,
  rangoPeriodo,
  type FiltrosBandeja,
} from "@/lib/filtros-bandeja-comercial";
import { cn } from "@/lib/utils";

const FOCO = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600";

function Campo({ id, etiqueta, children }: { id: string; etiqueta: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs font-semibold text-slate-700">
        {etiqueta}
      </Label>
      {children}
    </div>
  );
}

interface Props {
  tipo: DocumentoBandeja["tipo"] | "todos";
  search: string;
  onSearch: (v: string) => void;
  filtros: FiltrosBandeja;
  onFiltros: (f: FiltrosBandeja) => void;
}

export function BarraFiltrosPedidos({ tipo, search, onSearch, filtros, onFiltros }: Props) {
  const esPedidos = tipo === "pedido";
  const activos = contarFiltrosActivos(filtros);
  const periodo = periodoDe(filtros);
  // El estado y el periodo ya se ven arriba: solo se repite lo que queda escondido.
  const visibles = filtrosActivosVisibles(filtros, money).filter(
    ({ campo }) =>
      campo !== "estado" && (periodo === null || (campo !== "desde" && campo !== "hasta")),
  );
  const estados = esPedidos ? ESTADOS_FILTRO_PEDIDO : ESTADOS_FILTRO_PROFORMA;
  const cambiar = (campo: keyof FiltrosBandeja) => (valor: string) =>
    onFiltros({ ...filtros, [campo]: valor });

  // El número del botón cuenta solo lo que se elige dentro de «Más filtros».
  const dentro =
    [
      filtros.cliente,
      filtros.vendedor,
      filtros.proforma,
      filtros.valorMin,
      filtros.valorMax,
    ].filter((v) => v.trim() !== "").length + (periodo === null ? 1 : 0);

  return (
    <div className="mt-3 space-y-3 rounded-lg border border-slate-200 bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search
            className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
            aria-hidden="true"
          />
          <Input
            placeholder="Buscar por número, cliente o documento ERP…"
            aria-label="Buscar pedidos"
            className={cn("h-10 pl-9", search && "pr-10")}
            value={search}
            onChange={(e) => onSearch(e.target.value)}
          />
          {search && (
            <button
              type="button"
              aria-label="Borrar búsqueda"
              onClick={() => onSearch("")}
              className={cn(
                "absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100",
                FOCO,
              )}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <select
          aria-label="Estado"
          value={filtros.estado}
          onChange={(e) => cambiar("estado")(e.target.value)}
          className={cn(
            "h-10 w-full cursor-pointer rounded-md border bg-white px-3 text-xs sm:w-56",
            filtros.estado
              ? "border-blue-800 font-semibold text-blue-800"
              : "border-slate-300 text-slate-700",
            FOCO,
          )}
        >
          <option value="">Todos los estados</option>
          {estados.map((e) => (
            <option key={e} value={e}>
              {e}
            </option>
          ))}
        </select>

        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" className="h-10 gap-2 text-xs">
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              Más filtros
              {dentro > 0 && (
                <span className="rounded-full bg-blue-600 px-1.5 text-xs font-semibold leading-4 text-white">
                  {dentro}
                </span>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[min(92vw,28rem)] space-y-3 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Campo id="filtro-cliente" etiqueta="Cliente">
                <CampoSugerencias
                  id="filtro-cliente"
                  campo="cliente"
                  tipo={esPedidos ? "pedido" : "proforma"}
                  placeholder="Nombre del cliente"
                  value={filtros.cliente}
                  onChange={cambiar("cliente")}
                />
              </Campo>
              <Campo id="filtro-vendedor" etiqueta="Vendedor">
                <CampoSugerencias
                  id="filtro-vendedor"
                  campo="vendedor"
                  tipo={esPedidos ? "pedido" : "proforma"}
                  placeholder="Nombre del vendedor"
                  value={filtros.vendedor}
                  onChange={cambiar("vendedor")}
                />
              </Campo>
              <Campo id="filtro-desde" etiqueta="Fecha desde">
                <Input
                  id="filtro-desde"
                  type="date"
                  value={filtros.desde}
                  max={filtros.hasta || undefined}
                  onChange={(e) => cambiar("desde")(e.target.value)}
                />
              </Campo>
              <Campo id="filtro-hasta" etiqueta="Fecha hasta">
                <Input
                  id="filtro-hasta"
                  type="date"
                  value={filtros.hasta}
                  min={filtros.desde || undefined}
                  onChange={(e) => cambiar("hasta")(e.target.value)}
                />
              </Campo>
              <Campo id="filtro-valor-min" etiqueta="Valor mínimo">
                <Input
                  id="filtro-valor-min"
                  type="number"
                  min={0}
                  placeholder="0"
                  value={filtros.valorMin}
                  onChange={(e) => cambiar("valorMin")(e.target.value)}
                />
              </Campo>
              <Campo id="filtro-valor-max" etiqueta="Valor máximo">
                <Input
                  id="filtro-valor-max"
                  type="number"
                  min={0}
                  placeholder="Sin tope"
                  value={filtros.valorMax}
                  onChange={(e) => cambiar("valorMax")(e.target.value)}
                />
              </Campo>
              {esPedidos && (
                <Campo id="filtro-proforma" etiqueta="Proforma de origen">
                  <Input
                    id="filtro-proforma"
                    inputMode="numeric"
                    placeholder="N.º de proforma"
                    value={filtros.proforma}
                    onChange={(e) => cambiar("proforma")(e.target.value)}
                  />
                </Campo>
              )}
            </div>
          </PopoverContent>
        </Popover>
      </div>

      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Periodo">
        {PERIODOS.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={periodo === p.id}
            onClick={() => onFiltros({ ...filtros, ...rangoPeriodo(p.id) })}
            className={cn(
              "h-8 rounded-full border px-3 text-xs font-semibold transition-colors",
              periodo === p.id
                ? "border-blue-800 bg-blue-800 text-white"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100",
              FOCO,
            )}
          >
            {p.etiqueta}
          </button>
        ))}
      </div>

      {activos > 0 && (
        <div
          className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3"
          aria-label="Filtros aplicados"
        >
          {visibles.map((f) => (
            <span
              key={f.campo}
              className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-slate-50 py-0.5 pl-2.5 pr-1 text-xs text-slate-700"
            >
              {f.etiqueta}
              <button
                type="button"
                aria-label={`Quitar filtro ${f.etiqueta}`}
                onClick={() => onFiltros({ ...filtros, [f.campo]: "" })}
                className={cn(
                  "flex h-6 w-6 items-center justify-center rounded-full text-slate-500 hover:bg-slate-200 hover:text-slate-900",
                  FOCO,
                )}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={() => onFiltros(FILTROS_VACIOS)}
            className={cn(
              "ml-1 rounded text-xs font-semibold text-slate-900 underline underline-offset-2",
              FOCO,
            )}
          >
            Quitar todos
          </button>
        </div>
      )}
    </div>
  );
}
