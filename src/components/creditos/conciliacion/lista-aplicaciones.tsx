/** Pagos enviados a Siesa y su historial: una fila por factura. Solo presentación. */
import { Undo2 } from "lucide-react";

import { EstadoBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AplicacionConciliacion } from "@/hooks/use-conciliacion-extractos";
import { infoAplicacion, infoObservacion, numeroDocumento } from "@/lib/conciliacion-cartera";
import { money } from "@/lib/data";
import { formatFecha, formatFechaHora } from "./utilidades";

interface Props {
  items: AplicacionConciliacion[];
  puedeConciliar: boolean;
  onVerificar: (a: AplicacionConciliacion) => void;
  onDevolver: (a: AplicacionConciliacion) => void;
}

/** Quién dejó la aplicación en su estado actual, y cuándo. */
function Rastro({ a }: { a: AplicacionConciliacion }) {
  if (a.estado === "MARCADA_EN_SIESA") {
    return (
      <>
        Enviado por {a.marcadaPorNombre ?? "—"} el {formatFechaHora(a.marcadaEn)} · saldo en Siesa
        entonces{" "}
        <span className="num">
          {a.saldoSiesaAlMarcar != null ? money(a.saldoSiesaAlMarcar) : "—"}
        </span>
      </>
    );
  }
  if (a.estado === "REFLEJADA") {
    return (
      <>
        Verificada por {a.reflejoVerificadoPorNombre ?? "—"} el{" "}
        {formatFechaHora(a.reflejoVerificadoEn)}
        {a.notaReflejo && <span className="italic"> · «{a.notaReflejo}»</span>}
      </>
    );
  }
  return (
    <>
      Anulada por {a.anuladaPorNombre ?? "—"} el {formatFechaHora(a.anuladaEn)}
      {a.motivoAnulacion && <span className="italic"> · «{a.motivoAnulacion}»</span>}
    </>
  );
}

export function ListaAplicaciones({ items, puedeConciliar, onVerificar, onDevolver }: Props) {
  return (
    <ul className="divide-y divide-slate-100">
      {items.map((a) => {
        const info = infoAplicacion(a.estado);
        const enviada = a.estado === "MARCADA_EN_SIESA";
        const obs = enviada && a.reflejo ? infoObservacion(a.reflejo.observacion) : null;
        const factura =
          `${a.factura.tipoDocto ?? ""} ${numeroDocumento(a.factura.prefijo, a.factura.consecutivo)}`.trim();
        return (
          <li key={a.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3">
            <div className="min-w-64 flex-1 text-xs">
              <p className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-slate-900">
                  {a.factura.terceroNombre ?? "Sin nombre"}
                </span>
                <span className="font-mono font-semibold text-slate-700">{factura}</span>
                <span title={info.descripcion}>
                  <EstadoBadge estado={info.etiqueta} tono={info.tono} />
                </span>
                {obs && (
                  <span title={obs.descripcion}>
                    <EstadoBadge estado={obs.etiqueta} tono={obs.tono} />
                  </span>
                )}
              </p>
              <p className="mt-1 break-words text-slate-600">
                Pago de <span className="num">{money(a.movimiento.valorAbs)}</span> el{" "}
                {formatFecha(a.movimiento.fecha)} ·{" "}
                <span className="capitalize">{a.movimiento.banco}</span> ·{" "}
                {a.movimiento.descripcion || "(sin descripción)"}
              </p>
              <p className="mt-0.5 text-slate-500">
                <Rastro a={a} />
              </p>
              {enviada && a.reflejo?.bajaObservada != null && (
                <p className="mt-0.5 text-estado-warning-fg">
                  En Siesa el saldo bajó{" "}
                  <span className="num">{money(a.reflejo.bajaObservada)}</span> de{" "}
                  <span className="num">{money(a.reflejo.bajaEsperada)}</span> enviados.
                </p>
              )}
            </div>
            <div className="ml-auto text-right">
              <p className="num text-sm font-bold text-slate-900">{money(a.valorAplicado)}</p>
              <p className="text-xs text-slate-500">
                {a.origen === "SUGERIDA" ? "sugerencia" : "manual"}
              </p>
            </div>
            {puedeConciliar && enviada && (
              <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-9 gap-1.5 text-xs font-bold"
                  onClick={() => onDevolver(a)}
                >
                  <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Devolver
                </Button>
                <Button size="sm" className="h-9 text-xs font-bold" onClick={() => onVerificar(a)}>
                  Dar por registrado
                </Button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
