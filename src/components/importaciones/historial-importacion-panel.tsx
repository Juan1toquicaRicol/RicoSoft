import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Circle, XCircle } from "lucide-react";
import type { OrdenCompraIntl } from "@/hooks/use-importaciones";
import { cn } from "@/lib/utils";
import {
  construirHistorialImportacion,
  resumirHistorial,
  type NivelHecho,
  type ResponsableHecho,
} from "./historial-importacion";

const ESTILO_NIVEL: Record<NivelHecho, { caja: string; icono: typeof Circle; color: string }> = {
  problema: {
    caja: "border-estado-danger-border bg-estado-danger-bg",
    icono: XCircle,
    color: "text-estado-danger-fg",
  },
  alerta: {
    caja: "border-estado-warning-border bg-estado-warning-bg",
    icono: AlertTriangle,
    color: "text-estado-warning-fg",
  },
  ok: {
    caja: "border-estado-success-border bg-emerald-50/50",
    icono: CheckCircle2,
    color: "text-estado-success-fg",
  },
  info: { caja: "border-slate-200 bg-white", icono: Circle, color: "text-slate-500" },
};

const ESTILO_RESPONSABLE: Record<ResponsableHecho, string> = {
  Ricol: "bg-blue-100 text-blue-800",
  Tercero: "bg-violet-100 text-violet-800",
  "Por determinar": "bg-slate-200 text-slate-700",
  "—": "",
};

const fecha = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("es-CO", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

type Filtro = "todo" | "problemas" | "Ricol" | "Tercero";

/** Todo lo que pasó con la importación, en orden cronológico, con responsable y criterio. */
export function HistorialImportacion({
  orden,
  ahora = new Date(),
}: {
  orden: OrdenCompraIntl;
  ahora?: Date;
}) {
  const [filtro, setFiltro] = useState<Filtro>("todo");
  const hechos = useMemo(() => construirHistorialImportacion(orden, ahora), [orden, ahora]);
  const resumen = useMemo(() => resumirHistorial(hechos), [hechos]);

  const visibles = hechos.filter((h) => {
    if (filtro === "problemas") return h.nivel === "problema" || h.nivel === "alerta";
    if (filtro === "Ricol" || filtro === "Tercero") {
      return h.responsable === filtro && (h.nivel === "problema" || h.nivel === "alerta");
    }
    return true;
  });

  const tarjetas: Array<[string, number, string]> = [
    ["Retrasos", resumen.retrasos, "text-estado-danger-fg"],
    ["Documentos", resumen.documentos, "text-estado-warning-fg"],
    ["Pagos", resumen.pagos, "text-estado-warning-fg"],
    ["Atribuidos a Ricol", resumen.porResponsable.Ricol, "text-blue-700"],
    ["Atribuidos a terceros", resumen.porResponsable.Tercero, "text-violet-700"],
    ["Por determinar", resumen.porResponsable["Por determinar"], "text-slate-700"],
  ];
  const filtros: Array<[Filtro, string]> = [
    ["todo", "Todo"],
    ["problemas", "Solo problemas"],
    ["Ricol", "Ricol"],
    ["Tercero", "Terceros"],
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {tarjetas.map(([titulo, n, color]) => (
          <div key={titulo} className="rounded-lg border border-slate-200 bg-white p-3">
            <p className="text-xs font-semibold text-slate-500">{titulo}</p>
            <p
              className={cn("text-2xl font-bold tabular-nums", n === 0 ? "text-slate-300" : color)}
            >
              {n}
            </p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {filtros.map(([clave, etiqueta]) => (
          <button
            key={clave}
            type="button"
            onClick={() => setFiltro(clave)}
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-semibold",
              filtro === clave
                ? "border-slate-800 bg-slate-800 text-white"
                : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50",
            )}
          >
            {etiqueta}
          </button>
        ))}
      </div>

      {visibles.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          No hay hechos para este filtro.
        </p>
      ) : (
        <ol className="space-y-2">
          {visibles.map((h, i) => {
            const e = ESTILO_NIVEL[h.nivel];
            const Icono = e.icono;
            return (
              <li key={i} className={cn("flex gap-3 rounded-lg border p-3", e.caja)}>
                <Icono className={cn("mt-0.5 h-5 w-5 shrink-0", e.color)} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <p className="text-sm font-bold text-slate-900">{h.titulo}</p>
                    <span className="text-xs font-semibold text-slate-500">
                      {h.fecha ? fecha(h.fecha) : ""}
                    </span>
                    <span className="rounded-full bg-white/70 px-2 py-0.5 text-xs font-semibold text-slate-600">
                      {h.categoria}
                    </span>
                    {h.responsable !== "—" && (
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-xs font-bold",
                          ESTILO_RESPONSABLE[h.responsable],
                        )}
                      >
                        {h.responsable}
                        {h.quien ? ` · ${h.quien}` : ""}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-sm text-slate-700">{h.detalle}</p>
                  {h.responsable !== "—" && (
                    <p className="mt-1 text-xs text-slate-500">Criterio: {h.base}</p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
