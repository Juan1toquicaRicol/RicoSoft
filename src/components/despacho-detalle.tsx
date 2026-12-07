import { Check } from "lucide-react";
import type { ReactNode } from "react";

import {
  ETAPAS_DESPACHO,
  etiquetaEventoDespacho,
  fechaDeEtapa,
  indiceEtapaDespacho,
} from "@/lib/despachos-detalle";
import type { EstadoDespacho, EventoDespacho } from "@/hooks/use-despachos";
import { cn } from "@/lib/utils";

/** Tarjeta contenedora con título, usada por todas las secciones del detalle. */
export function SeccionDespacho({
  titulo,
  accion,
  children,
  className,
}: {
  titulo: string;
  accion?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn("panel rounded-xl border border-slate-200 bg-white shadow-2xs", className)}
    >
      <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">{titulo}</h3>
        {accion}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

/** Lista de pares etiqueta/valor; los valores vacíos se muestran como "—" (nunca se inventan). */
export function DatosDespacho({ filas }: { filas: { etiqueta: string; valor: ReactNode }[] }) {
  return (
    <dl className="space-y-2.5">
      {filas.map((f) => (
        <div key={f.etiqueta} className="grid grid-cols-[110px_1fr] gap-2 text-xs">
          <dt className="text-slate-500">{f.etiqueta}</dt>
          <dd className="min-w-0 break-words font-medium text-slate-800">
            {f.valor === null || f.valor === undefined || f.valor === "" ? (
              <span className="font-normal text-slate-400">—</span>
            ) : (
              f.valor
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Indicador numérico con subtítulo opcional y barra de avance opcional. */
export function IndicadorDespacho({
  etiqueta,
  valor,
  detalle,
  progreso,
  alerta,
}: {
  etiqueta: string;
  valor: ReactNode;
  detalle?: ReactNode;
  progreso?: number;
  alerta?: boolean;
}) {
  return (
    <div
      className={cn(
        "panel rounded-xl border bg-white p-4 shadow-2xs",
        alerta ? "border-slate-900" : "border-slate-200",
      )}
    >
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
        {etiqueta}
      </p>
      <p className="num mt-1 text-lg font-bold text-slate-900">{valor}</p>
      {progreso !== undefined && (
        <div
          className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"
          role="progressbar"
          aria-valuenow={progreso}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={etiqueta}
        >
          <div className="h-full rounded-full bg-blue-600" style={{ width: `${progreso}%` }} />
        </div>
      )}
      {detalle && <p className="mt-1.5 text-[11px] text-slate-500">{detalle}</p>}
    </div>
  );
}

const fechaCorta = (iso: string) =>
  new Date(iso).toLocaleDateString("es-CO", { day: "2-digit", month: "short" });

/** Recorrido horizontal del despacho: etapas cumplidas, etapa actual y pendientes. */
export function RecorridoDespacho({
  estado,
  eventos,
}: {
  estado: EstadoDespacho;
  eventos: EventoDespacho[];
}) {
  const actual = indiceEtapaDespacho(estado);
  const etiquetaFinal: Record<string, string> = {
    ENTREGA_PARCIAL: "Entrega parcial",
    DEVUELTO: "Devuelto",
  };
  return (
    <ol className="flex min-w-[720px] items-start" aria-label="Recorrido del despacho">
      {ETAPAS_DESPACHO.map((etapa, i) => {
        const esUltima = i === ETAPAS_DESPACHO.length - 1;
        const cumplida =
          actual >= 0 && (i < actual || (esUltima && i === actual && estado !== "DEVUELTO"));
        const enCurso = i === actual && !cumplida;
        const label = esUltima && etiquetaFinal[estado] ? etiquetaFinal[estado] : etapa.label;
        const fecha = fechaDeEtapa(
          eventos,
          esUltima && etiquetaFinal[estado] ? estado : etapa.estado,
        );
        return (
          <li key={etapa.estado} className="flex flex-1 flex-col items-center text-center">
            <div className="flex w-full items-center">
              <span
                className={cn(
                  "h-0.5 flex-1",
                  i === 0 ? "bg-transparent" : i <= actual ? "bg-blue-600" : "bg-slate-200",
                )}
              />
              <span
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-bold",
                  cumplida && "border-blue-600 bg-blue-600 text-white",
                  enCurso && "border-blue-600 bg-white text-blue-700 ring-4 ring-blue-100",
                  !cumplida && !enCurso && "border-slate-200 bg-white text-slate-300",
                )}
                aria-current={enCurso ? "step" : undefined}
              >
                {cumplida ? <Check className="h-3.5 w-3.5" /> : i + 1}
              </span>
              <span
                className={cn(
                  "h-0.5 flex-1",
                  esUltima ? "bg-transparent" : i < actual ? "bg-blue-600" : "bg-slate-200",
                )}
              />
            </div>
            <p
              className={cn(
                "mt-1.5 text-[11px] font-semibold",
                cumplida || enCurso ? "text-slate-800" : "text-slate-400",
              )}
            >
              {label}
            </p>
            <p className="text-[10px] text-slate-400">{fecha ? fechaCorta(fecha) : "\u00a0"}</p>
          </li>
        );
      })}
    </ol>
  );
}

/** Historial cronológico (más reciente primero) con actor y detalle de cada evento. */
export function HistorialDespacho({ eventos }: { eventos: EventoDespacho[] }) {
  if (eventos.length === 0) {
    return <p className="text-xs text-slate-500">Sin eventos registrados.</p>;
  }
  const ordenados = [...eventos].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  return (
    <ol className="relative space-y-4 border-l border-slate-200 pl-4">
      {ordenados.map((e) => (
        <li key={e.id} className="relative">
          <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-blue-600 ring-1 ring-slate-200" />
          <p className="text-xs font-semibold text-slate-800">{etiquetaEventoDespacho(e.accion)}</p>
          {e.detalle && <p className="mt-0.5 text-[11px] text-slate-600">{e.detalle}</p>}
          <p className="mt-0.5 text-[10px] text-slate-400">
            {new Date(e.createdAt).toLocaleString("es-CO")}
            {e.usuario?.nombre && <> · {e.usuario.nombre}</>}
          </p>
        </li>
      ))}
    </ol>
  );
}
