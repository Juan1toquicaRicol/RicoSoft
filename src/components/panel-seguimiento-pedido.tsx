import { EstadoBadge } from "@/components/ui/badge";
import { EstadoCarga } from "@/components/ui/empty-state";
import { usePedidoSeguimiento, type EventoSeguimientoPedido } from "@/hooks/use-comercial";
import { CLASES_TONO_ESTADO } from "@/lib/estado-tono";
import { cn } from "@/lib/utils";

/**
 * Seguimiento del pedido comercial: historial de lo que se hizo en RicoSoft
 * (creación, confirmación, listo para ERP, vínculo con Siesa, anulación), en
 * orden cronológico. Sale de GET /comercial/pedidos/:id/seguimiento. El estado
 * operativo en Siesa se ve aparte, en el panel "Estado del Pedido UnoEE".
 */
export function PanelSeguimientoPedido({
  pedidoId,
  version,
}: {
  pedidoId: string;
  version: string;
}) {
  const { eventos, loading, error, refresh } = usePedidoSeguimiento(pedidoId, version);
  return (
    <VistaSeguimientoPedido
      eventos={eventos}
      loading={loading}
      error={error}
      onReintentar={() => void refresh()}
    />
  );
}

/** Vista pura (sin hooks), separada del panel para poder probarla sin red. */
export function VistaSeguimientoPedido({
  eventos,
  loading,
  error,
  onReintentar,
}: {
  eventos: EventoSeguimientoPedido[];
  loading: boolean;
  error: string;
  onReintentar: () => void;
}) {
  return (
    <div
      className="mt-4 rounded-lg border border-slate-200 bg-white p-4"
      data-testid="panel-seguimiento-pedido"
    >
      <h3 className="text-sm font-semibold text-slate-800">Seguimiento del pedido</h3>

      {loading && <EstadoCarga texto="Cargando seguimiento..." />}

      {!loading && error && (
        <p
          role="alert"
          className={cn("mt-3 rounded-md border px-3 py-2 text-xs", CLASES_TONO_ESTADO.danger)}
        >
          {error}{" "}
          <button type="button" className="font-semibold underline" onClick={onReintentar}>
            Reintentar
          </button>
        </p>
      )}

      {!loading && !error && eventos.length === 0 && (
        <p className="mt-3 text-xs text-slate-500">Este pedido aún no tiene eventos registrados.</p>
      )}

      {!loading && !error && eventos.length > 0 && (
        <ol className="mt-3 space-y-3 border-l border-slate-200 pl-4">
          {eventos.map((e) => (
            <li key={e.id} className="relative text-xs">
              <span
                aria-hidden="true"
                className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border border-slate-300 bg-white"
              />
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-800">{e.etiqueta}</span>
                {e.estadoAnterior && e.estadoNuevo && (
                  <span className="flex items-center gap-1 text-slate-500">
                    <EstadoBadge estado={e.estadoAnterior} /> →{" "}
                    <EstadoBadge estado={e.estadoNuevo} />
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-slate-600">{e.detalle}</p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {e.actor} · {new Date(e.fecha).toLocaleString("es-CO")}
              </p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
