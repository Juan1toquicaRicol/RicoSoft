/** Piezas visuales del detalle de un extracto bancario. Solo presentación. */
import { Check, Link2, type LucideIcon } from "lucide-react";

import { EstadoBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ExtractoConciliacion, MovimientoExtracto } from "@/hooks/use-conciliacion-extractos";
import { INFO_REVISION, infoClasificacion } from "@/lib/conciliacion-cartera";
import { money } from "@/lib/data";
import { cn } from "@/lib/utils";
import { Confianza } from "./sugerencias-relacionar";
import { formatFecha } from "./utilidades";

export function TarjetaExtracto({
  extracto: e,
  activo,
  onElegir,
}: {
  extracto: ExtractoConciliacion;
  activo: boolean;
  onElegir: () => void;
}) {
  const entradas = e.cuadre.abonos.cantidad + e.cuadre.noClasificables.cantidad;
  return (
    <button
      type="button"
      onClick={onElegir}
      aria-pressed={activo}
      className={cn(
        "flex h-full min-h-20 w-60 cursor-pointer flex-col items-start gap-1 rounded-xl border bg-white p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-blue-800",
        activo ? "border-blue-800 shadow-sm" : "border-slate-200 hover:border-slate-400",
      )}
    >
      <span className="flex w-full items-center justify-between gap-2 text-xs">
        <span className="font-bold capitalize text-slate-900">{e.banco}</span>
        {activo && <Check className="h-3.5 w-3.5 text-slate-900" aria-hidden="true" />}
      </span>
      <span className="text-xs text-slate-500">
        {formatFecha(e.periodoDesde)} – {formatFecha(e.periodoHasta)}
      </span>
      <span className="num text-xs font-semibold text-slate-700">{entradas} entradas</span>
    </button>
  );
}

/** Total de una clase de movimientos; al tocarlo filtra la lista. */
export function Resumen({
  icono: Icono,
  titulo,
  cantidad,
  valor,
  tono = "text-slate-900",
  activo,
  onClick,
}: {
  icono: LucideIcon;
  titulo: string;
  cantidad: number;
  valor: number;
  tono?: string;
  activo: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={activo}
      className={cn(
        "cursor-pointer rounded-xl border bg-white p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-blue-800",
        activo
          ? "border-blue-800 bg-slate-50 shadow-sm"
          : "border-slate-200 hover:border-slate-400",
      )}
    >
      <span className="flex items-center justify-between text-xs font-semibold text-slate-600">
        <span className="flex items-center gap-1.5">
          <Icono className={cn("h-3.5 w-3.5", tono)} aria-hidden="true" /> {titulo}
        </span>
        <span className="num rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">{cantidad}</span>
      </span>
      <span className={cn("num mt-1 block text-lg font-bold", tono)}>{money(valor)}</span>
    </button>
  );
}

/** La mejor sugerencia en una línea: confianza, cliente y facturas. */
function Sugerencia({ movimiento: m }: { movimiento: MovimientoExtracto }) {
  const mejor = m.cruce?.mejor;
  if (!mejor) {
    return <span className="text-xs text-slate-500">Sin sugerencia: búscala a mano</span>;
  }
  const otras = (m.cruce?.candidatos ?? 1) - 1;
  const ocultas = mejor.facturas.length - 3;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      <Confianza nivel={mejor.confianza} />
      <span className="font-semibold text-slate-700">{mejor.cliente ?? "Sin nombre"}</span>
      <span className="font-mono text-slate-500">
        {mejor.facturas.slice(0, 3).join(", ")}
        {ocultas > 0 && ` y ${ocultas} más`}
      </span>
      {otras > 0 && (
        <span className="text-slate-500">
          +{otras} {otras === 1 ? "opción" : "opciones"}
        </span>
      )}
    </span>
  );
}

export function FilaMovimiento({
  movimiento: m,
  puedeConciliar,
  procesando,
  onRelacionar,
}: {
  movimiento: MovimientoExtracto;
  puedeConciliar: boolean;
  procesando: boolean;
  onRelacionar: () => void;
}) {
  const esAbono = m.clasificacion === "ABONO_CIERTO";
  const sinClasificar = m.clasificacion === "NO_CLASIFICABLE";
  const info = infoClasificacion(m.clasificacion);
  const aplicado = m.revision === "APLICADO";
  const fecha = new Date(m.fecha);
  const porRelacionar = puedeConciliar && (sinClasificar || (esAbono && m.valorPendiente > 0));

  return (
    <li
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-2 border-l-4 px-4 py-3 transition-colors hover:bg-slate-50",
        aplicado
          ? "border-l-estado-success-fg"
          : sinClasificar
            ? "border-l-estado-warning-border"
            : "border-l-transparent",
      )}
    >
      <time
        dateTime={m.fecha}
        title={`${formatFecha(m.fecha)} · página ${m.paginaPdf} del PDF`}
        className="flex w-11 shrink-0 flex-col items-center rounded-lg bg-slate-100 py-1 leading-tight"
      >
        <span className="num text-base font-bold text-slate-900">{fecha.getUTCDate()}</span>
        <span className="text-[10px] font-semibold uppercase text-slate-500">
          {fecha.toLocaleDateString("es-CO", { month: "short", timeZone: "UTC" }).replace(".", "")}
        </span>
      </time>

      <div className="min-w-48 flex-1">
        <p className="break-words text-xs font-semibold text-slate-900">
          {m.descripcion || "(sin descripción)"}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {!esAbono && (
            <span title={`${info.descripcion} (${m.motivoClasificacion})`}>
              <EstadoBadge estado={info.etiqueta} tono={info.tono} />
            </span>
          )}
          {m.revision && m.revision !== "POR_REVISAR" && (
            <EstadoBadge
              estado={INFO_REVISION[m.revision].etiqueta}
              tono={INFO_REVISION[m.revision].tono}
            />
          )}
          {esAbono && !aplicado && <Sugerencia movimiento={m} />}
          {m.posibleDuplicado && (
            <span className="rounded-full border border-estado-warning-border bg-estado-warning-bg px-2 py-0.5 text-xs text-estado-warning-fg">
              Posible duplicado de otro extracto
            </span>
          )}
          {m.verificadoPorNombre && (
            <span className="text-xs text-slate-500">Verificado por {m.verificadoPorNombre}</span>
          )}
        </div>
      </div>

      <div className="ml-auto text-right">
        <p className="num text-sm font-bold text-slate-900">{money(m.valorAbs)}</p>
        {esAbono && m.valorAplicado > 0 && m.valorPendiente > 0 && (
          <p className="num text-xs text-slate-500">pendiente {money(m.valorPendiente)}</p>
        )}
      </div>

      <div className="flex w-28 justify-end">
        {porRelacionar && (
          <Button
            size="sm"
            variant={sinClasificar ? "outline" : "default"}
            className="h-9 gap-1.5 text-xs font-bold"
            disabled={sinClasificar && procesando}
            onClick={onRelacionar}
          >
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" /> Relacionar
          </Button>
        )}
      </div>
    </li>
  );
}
