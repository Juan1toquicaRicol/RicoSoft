/** Pagos listos para Siesa: una tarjeta por pago con las facturas que cubre. Solo presentación. */
import { AlertTriangle, Ban, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { AplicacionConciliacion } from "@/hooks/use-conciliacion-extractos";
import { numeroDocumento } from "@/lib/conciliacion-cartera";
import { money } from "@/lib/data";
import { formatFecha, formatFechaHora } from "./utilidades";

interface Props {
  items: AplicacionConciliacion[];
  /** Solo con la lista completa se puede saber si a un pago le falta algo por asignar. */
  listaCompleta: boolean;
  puedeConciliar: boolean;
  onEliminar: (a: AplicacionConciliacion) => void;
  onAnular: (a: AplicacionConciliacion) => void;
}

function agruparPorPago(items: AplicacionConciliacion[]) {
  const grupos = new Map<string, AplicacionConciliacion[]>();
  for (const a of items) grupos.set(a.movimientoId, [...(grupos.get(a.movimientoId) ?? []), a]);
  return [...grupos.values()];
}

const centavos = (valor: number) => Math.round(valor * 100);

export function ListaPorEnviar({
  items,
  listaCompleta,
  puedeConciliar,
  onEliminar,
  onAnular,
}: Props) {
  return (
    <ul className="space-y-3 px-4 pb-4">
      {agruparPorPago(items).map((grupo) => {
        const [primera] = grupo;
        const { movimiento } = primera;
        const asignado = grupo.reduce((acc, a) => acc + centavos(a.valorAplicado), 0);
        const falta = (centavos(movimiento.valorAbs) - asignado) / 100;
        const clientes = [...new Set(grupo.map((a) => a.factura.terceroNombre ?? "Sin nombre"))];
        return (
          <li
            key={primera.movimientoId}
            className="overflow-hidden rounded-xl border border-slate-200 bg-white"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 bg-slate-50/60 px-4 py-3">
              <div className="min-w-0 flex-1">
                <h4 className="text-sm font-bold text-slate-900">{clientes.join(" · ")}</h4>
                <p className="mt-0.5 break-words text-xs text-slate-500">
                  {formatFecha(movimiento.fecha)} ·{" "}
                  <span className="capitalize">{movimiento.banco}</span> ·{" "}
                  {movimiento.descripcion || "(sin descripción)"}
                </p>
              </div>
              <div className="text-right">
                <p className="num text-lg font-bold text-slate-900">{money(movimiento.valorAbs)}</p>
                <p className="text-xs text-slate-500">
                  {grupo.length === 1 ? "1 factura" : `${grupo.length} facturas`}
                </p>
              </div>
            </div>

            <ul className="divide-y divide-slate-100">
              {grupo.map((a) => {
                const factura =
                  `${a.factura.tipoDocto ?? ""} ${numeroDocumento(a.factura.prefijo, a.factura.consecutivo)}`.trim();
                return (
                  <li
                    key={a.id}
                    className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-xs"
                  >
                    <div className="min-w-48 flex-1">
                      <p>
                        <span className="font-mono font-semibold text-slate-900">{factura}</span>
                        <span className="ml-2 text-slate-500">
                          saldo en Siesa <span className="num">{money(a.factura.saldoSiesa)}</span>
                          {a.factura.estadoSiesa !== "ABIERTA" &&
                            ` · ${a.factura.estadoSiesa.toLowerCase().replace(/_/g, " ")}`}
                        </span>
                      </p>
                      <p className="text-slate-500">
                        Confirmó {a.confirmadaPorNombre ?? "—"} el {formatFechaHora(a.creadaEn)}
                        {a.origen === "SUGERIDA" ? " · con sugerencia" : " · a mano"}
                      </p>
                      {a.primeraMarcaEn && (
                        <p className="text-estado-warning-fg">
                          Ya se marcó antes en Siesa: no se puede eliminar, solo anular.
                        </p>
                      )}
                    </div>
                    <span className="num ml-auto text-sm font-semibold text-slate-900">
                      {money(a.valorAplicado)}
                    </span>
                    {puedeConciliar && (
                      <span className="flex w-9 justify-end">
                        {a.puedeEliminar ? (
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-9 w-9 text-slate-500 hover:text-red-600"
                            onClick={() => onEliminar(a)}
                            aria-label={`Eliminar la factura ${factura} de este pago`}
                            title="Eliminar"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        ) : a.puedeAnular ? (
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-9 w-9 text-slate-500 hover:text-slate-900"
                            onClick={() => onAnular(a)}
                            aria-label={`Anular la factura ${factura} de este pago`}
                            title="Anular"
                          >
                            <Ban className="h-4 w-4" />
                          </Button>
                        ) : null}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>

            {listaCompleta && falta > 0 && (
              <p className="flex items-center gap-2 border-t border-estado-warning-border bg-estado-warning-bg px-4 py-2 text-xs text-estado-warning-fg">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Faltan <strong className="num">{money(falta)}</strong> por asignar: este pago no
                  entra en el archivo.
                </span>
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
