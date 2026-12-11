/** Sugerencias de facturas para un pago. Solo presentación. */
import { useState } from "react";
import { Check, ChevronDown, CircleCheck, CircleDot, CircleHelp } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { RespuestaSugerencias, SugerenciaCruce } from "@/hooks/use-conciliacion-extractos";
import { numeroDocumento, type ConfianzaCruce } from "@/lib/conciliacion-cartera";
import { money } from "@/lib/data";
import { cn } from "@/lib/utils";
import { formatFecha } from "./utilidades";

const CONFIANZA = {
  ALTA: {
    texto: "Muy probable",
    icono: CircleCheck,
    clase: "border-estado-success-border bg-estado-success-bg text-estado-success-fg",
  },
  MEDIA: {
    texto: "Probable",
    icono: CircleDot,
    clase: "border-estado-info-border bg-estado-info-bg text-estado-info-fg",
  },
  BAJA: {
    texto: "Dudosa",
    icono: CircleHelp,
    clase: "border-estado-warning-border bg-estado-warning-bg text-estado-warning-fg",
  },
} as const;

export function Confianza({ nivel }: { nivel: ConfianzaCruce }) {
  const { texto, icono: Icono, clase } = CONFIANZA[nivel];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold",
        clase,
      )}
    >
      <Icono className="h-3 w-3" aria-hidden="true" />
      {texto}
    </span>
  );
}

const clave = (s: SugerenciaCruce) => s.facturaIds.join("|");

interface Props {
  respuesta: RespuestaSugerencias;
  /** Facturas del reparto actual, para marcar la sugerencia en uso. */
  seleccion: string[];
  onUsar: (s: SugerenciaCruce) => void;
}

export function Sugerencias({ respuesta, seleccion, onUsar }: Props) {
  const [verOtras, setVerOtras] = useState(false);
  const enUso = (s: SugerenciaCruce) =>
    s.facturaIds.length === seleccion.length && s.facturaIds.every((id) => seleccion.includes(id));
  const [recomendada, ...otras] = respuesta.sugerencias;
  if (!recomendada) return null;
  const porId = new Map(respuesta.facturas.map((f) => [f.id, f]));
  const usando = enUso(recomendada);

  return (
    <section aria-label="Sugerencias">
      <div
        className={cn(
          "overflow-hidden rounded-xl border-2 bg-white transition-colors",
          usando ? "border-blue-800" : "border-slate-200",
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-500">Sugerencia</span>
              <Confianza nivel={recomendada.confianza} />
            </div>
            <p className="mt-1 text-sm font-bold text-slate-900">
              {recomendada.terceroNombre ?? "Sin nombre"}
            </p>
            {recomendada.terceroNit && (
              <p className="font-mono text-xs text-slate-500">NIT {recomendada.terceroNit}</p>
            )}
          </div>
          {usando ? (
            <span className="flex h-9 items-center gap-1.5 text-xs font-bold text-slate-900">
              <Check className="h-4 w-4" aria-hidden="true" /> Seleccionada
            </span>
          ) : (
            <Button size="sm" className="h-9 text-xs font-bold" onClick={() => onUsar(recomendada)}>
              Usar sugerencia
            </Button>
          )}
        </div>

        <ul className="mx-4 mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200">
          {recomendada.reparto.map((r) => {
            const f = porId.get(r.facturaId);
            if (!f) return null;
            const parcial = r.valor < f.saldoPorConciliar;
            return (
              <li
                key={r.facturaId}
                className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
              >
                <span>
                  <span className="font-mono font-semibold text-slate-900">
                    {f.tipoDocto} {numeroDocumento(f.prefijo, f.consecutivo)}
                  </span>
                  <span className="ml-2 text-slate-500">
                    vence {formatFecha(f.fechaVencimiento)}
                  </span>
                </span>
                <span className="text-right">
                  <span className="num block font-bold text-slate-900">{money(r.valor)}</span>
                  {parcial && (
                    <span className="num block text-slate-500">
                      de {money(f.saldoPorConciliar)}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>

        <ul className="space-y-1 px-4 py-3">
          {recomendada.senales.map((x) => (
            <li key={x.detalle} className="flex items-start gap-1.5 text-xs text-slate-600">
              <Check className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
              {x.detalle}
            </li>
          ))}
          {!recomendada.conIdentidad && (
            <li className="text-xs font-semibold text-estado-warning-fg">
              Solo coincide el valor: confirma que el cliente es el correcto.
            </li>
          )}
        </ul>
      </div>

      {otras.length > 0 && (
        <div className="mt-2">
          <button
            type="button"
            onClick={() => setVerOtras((v) => !v)}
            aria-expanded={verOtras}
            className="flex cursor-pointer items-center gap-1 rounded py-1 text-xs font-semibold text-slate-600 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-800"
          >
            <ChevronDown
              className={cn("h-3.5 w-3.5 transition-transform", verOtras && "rotate-180")}
              aria-hidden="true"
            />
            {otras.length === 1 ? "Ver otra opción" : `Ver otras ${otras.length} opciones`}
          </button>
          {verOtras && (
            <ul className="mt-1 divide-y divide-slate-100 rounded-lg border border-slate-200">
              {otras.map((s) => (
                <li key={clave(s)}>
                  <button
                    type="button"
                    onClick={() => onUsar(s)}
                    aria-pressed={enUso(s)}
                    className={cn(
                      "flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-800",
                      enUso(s) && "bg-slate-100",
                    )}
                  >
                    <span className="min-w-0">
                      <span className="font-semibold text-slate-900">
                        {s.terceroNombre ?? "Sin nombre"}
                      </span>
                      <span className="ml-2 font-mono text-slate-500">
                        {s.facturaIds
                          .map((id) => {
                            const f = porId.get(id);
                            return f ? numeroDocumento(f.prefijo, f.consecutivo) : "";
                          })
                          .join(", ")}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <Confianza nivel={s.confianza} />
                      <span className="num font-bold text-slate-900">
                        {money(s.reparto.reduce((acc, r) => acc + r.valor, 0))}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
