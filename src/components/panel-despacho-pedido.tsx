import { Fragment } from "react";

import { EstadoBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EstadoCarga } from "@/components/ui/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { DespachoPedido } from "@/hooks/use-comercial";
import { formatCantidadPeso } from "@/lib/data";
import { CLASES_TONO_ESTADO } from "@/lib/estado-tono";
import { formatearFechaDocumento, formatearHoraDocumento } from "@/lib/fecha-local";
import { cn } from "@/lib/utils";

/**
 * "Despacho del pedido": cuánto del pedido ya salió y con qué remisiones y
 * facturas (solo lectura de Siesa). Una remisión es la salida de la mercancía.
 * Los datos salen de GET /comercial/pedidos/:id/despacho (unión por
 * PedidoComercial.erpRowId; la compañía Siesa la deriva el servidor).
 */
export function PanelDespachoPedido({
  despacho,
  loading,
  error,
  onActualizar,
}: {
  despacho: DespachoPedido | null;
  loading: boolean;
  error: string;
  onActualizar: () => void;
}) {
  return (
    <VistaDespachoPedido
      despacho={despacho}
      loading={loading}
      error={error}
      onActualizar={onActualizar}
    />
  );
}

function Tarjeta({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md border border-slate-200 bg-white px-3 py-2">
      <dt className="text-[11px] font-medium text-slate-500">{etiqueta}</dt>
      <dd className="mt-0.5 text-sm font-medium tabular-nums text-slate-800">{children}</dd>
    </div>
  );
}

/** Vista pura (sin hooks), separada del panel para poder probarla sin red. */
export function VistaDespachoPedido({
  despacho,
  loading,
  error,
  onActualizar,
}: {
  despacho: DespachoPedido | null;
  loading: boolean;
  error: string;
  onActualizar: () => void;
}) {
  return (
    <div
      className="mt-4 rounded-lg border border-slate-200 bg-white p-4"
      data-testid="panel-despacho-pedido"
    >
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-800">Despacho del pedido</h3>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-slate-500">Lectura en vivo de Siesa</span>
          <Button size="sm" variant="ghost" disabled={loading} onClick={onActualizar}>
            Actualizar
          </Button>
        </div>
      </div>

      {loading && <EstadoCarga texto="Consultando Siesa..." />}

      {!loading && error && (
        <p
          role="alert"
          className={cn("mt-3 rounded-md border px-3 py-2 text-xs", CLASES_TONO_ESTADO.danger)}
        >
          {error}{" "}
          <button type="button" className="font-semibold underline" onClick={onActualizar}>
            Reintentar
          </button>
        </p>
      )}

      {!loading && !error && despacho && !despacho.vinculado && (
        <p className="mt-3 text-xs text-slate-500">
          El pedido no tiene documento del CRM vinculado, así que no hay despacho que consultar.
        </p>
      )}

      {!loading && !error && despacho?.vinculado && !despacho.encontradoEnSiesa && (
        <p
          role="status"
          className={cn("mt-3 rounded-md border px-3 py-2 text-xs", CLASES_TONO_ESTADO.warning)}
        >
          El documento vinculado no existe en la compañía Siesa de este tenant.
        </p>
      )}

      {!loading && !error && despacho?.encontradoEnSiesa && despacho.resumen && (
        <div className="mt-3 space-y-4">
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Tarjeta etiqueta="Estado">
              <EstadoBadge estado={despacho.resumen.estado} />
            </Tarjeta>
            <Tarjeta etiqueta="Pedida">
              {formatCantidadPeso(despacho.resumen.cantidadPedida, "KG")}
            </Tarjeta>
            <Tarjeta etiqueta="Remisionada">
              {formatCantidadPeso(despacho.resumen.cantidadRemisionada, "KG")}
            </Tarjeta>
            <Tarjeta etiqueta="Pendiente">
              {formatCantidadPeso(despacho.resumen.cantidadPendiente, "KG")}
            </Tarjeta>
          </dl>

          {despacho.remisiones.length === 0 ? (
            <p className="text-xs text-slate-500">Aún no se ha remisionado nada de este pedido.</p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-slate-200">
              <Table density="compact">
                <TableHeader>
                  <TableRow>
                    <TableHead>Remisión</TableHead>
                    <TableHead>Fecha</TableHead>
                    <TableHead numeric>Cantidad</TableHead>
                    <TableHead>Líneas</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {despacho.remisiones.map((r) => (
                    <Fragment key={r.remisionRowId}>
                      <TableRow>
                        <TableCell className="font-medium">
                          {r.numero ?? `Remisión ${r.remisionRowId}`}{" "}
                          {r.anulada && <EstadoBadge estado="Anulada" />}
                        </TableCell>
                        <TableCell>{formatearFechaDocumento(r.fecha)}</TableCell>
                        <TableCell numeric>{formatCantidadPeso(r.cantidadTotal, "KG")}</TableCell>
                        <TableCell className="text-slate-600">
                          {r.lineas
                            .map(
                              (l) =>
                                `${l.referencia ?? "Sin referencia"} × ${formatCantidadPeso(l.cantidad, "KG")}`,
                            )
                            .join(" · ")}
                        </TableCell>
                      </TableRow>
                      <TableRow className="bg-slate-50/60">
                        <TableCell colSpan={4} className="pl-8 text-xs text-slate-600">
                          {r.factura ? (
                            <>
                              <span className="font-medium text-slate-800">
                                Factura {r.factura.numero ?? r.factura.rowId}
                              </span>
                              {r.factura.fechaEmision && (
                                <> · emitida {formatearFechaDocumento(r.factura.fechaEmision)}</>
                              )}
                              {r.factura.horaEmision && (
                                <> a las {formatearHoraDocumento(r.factura.horaEmision)}</>
                              )}
                            </>
                          ) : (
                            <span className="text-slate-500">Sin facturar</span>
                          )}
                        </TableCell>
                      </TableRow>
                    </Fragment>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
