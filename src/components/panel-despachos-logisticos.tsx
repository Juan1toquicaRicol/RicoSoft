import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { EstadoBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  crearDespachoDesdeRemision,
  estaAtrasado,
  useDespachosDePedido,
} from "@/hooks/use-despachos";
import type { RemisionDespacho } from "@/hooks/use-comercial";
import { etiquetaPorRemision, remisionesSinDespacho } from "@/lib/despachos-pedido";
import { BloqueCargando } from "@/components/ui/bloque-cargando";

/**
 * Despachos logísticos del pedido (seguimiento nativo de RicoSoft: preparación,
 * cargue, tránsito y entrega) y acceso para registrar una remisión de Siesa en
 * logística. Una remisión significa que la mercancía sale o ya salió.
 */
export function PanelDespachosLogisticos({
  pedidoId,
  remisiones,
  estadoRemision,
  puedeVer,
  puedeGestionar,
}: {
  pedidoId: string;
  /** Estado de remisión del pedido en Siesa ("Sin remisionar" | "Parcialmente remisionado" | "Remisionado completo"). */
  estadoRemision?: string | null;
  remisiones: RemisionDespacho[];
  puedeVer: boolean;
  puedeGestionar: boolean;
}) {
  const { items, loading, refresh } = useDespachosDePedido(pedidoId, puedeVer);
  const [creando, setCreando] = useState<number | null>(null);
  if (!puedeVer) return null;

  const pendientes = remisionesSinDespacho(remisiones, items);

  const registrar = async (remisionRowId: number) => {
    setCreando(remisionRowId);
    try {
      await crearDespachoDesdeRemision({ pedidoId, remisionRowId });
      toast.success("Remisión registrada en logística.");
      await refresh();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No se pudo registrar la remisión.");
    } finally {
      setCreando(null);
    }
  };

  return (
    <div
      className="mt-4 rounded-lg border border-slate-200 bg-white p-4"
      data-testid="panel-despachos-logisticos"
    >
      <h3 className="text-sm font-semibold text-slate-800">Seguimiento logístico</h3>
      {etiquetaPorRemision(estadoRemision) && (
        <p className="mt-1 text-xs font-medium text-slate-700">
          {etiquetaPorRemision(estadoRemision)}
        </p>
      )}
      {loading && <BloqueCargando className="mt-2" etiqueta="Cargando..." />}
      {!loading && items.length === 0 && (
        <p className="mt-2 text-xs text-slate-500">
          Este pedido aún no tiene despachos: se crean solos cuando Siesa genera una remisión.
        </p>
      )}
      {items.length > 0 && (
        <ul className="mt-2 divide-y divide-slate-100">
          {items.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-2 py-2 text-xs">
              <span className="font-medium text-slate-800">
                {d.siesaDocReferencia ?? d.siesaDocRowId}
              </span>
              <span className="text-xs uppercase text-slate-500">
                {d.origenTipo === "REMISION" ? "Remisión" : "Factura"}
              </span>
              <EstadoBadge estado={d.estado} />
              {estaAtrasado(d) && (
                <span className="rounded bg-estado-danger-bg px-1.5 py-0.5 text-xs font-semibold text-estado-danger-fg">
                  Atrasado
                </span>
              )}
              <Link
                to="/despachos/$id"
                params={{ id: d.id }}
                className="ml-auto font-semibold text-blue-700 hover:underline"
              >
                Ver despacho
              </Link>
            </li>
          ))}
        </ul>
      )}
      {puedeGestionar && pendientes.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          <span>Remisiones sin registrar en logística:</span>
          {pendientes.map((rowId) => {
            const rem = remisiones.find((r) => r.remisionRowId === rowId);
            return (
              <Button
                key={rowId}
                size="sm"
                variant="outline"
                disabled={creando !== null}
                onClick={() => registrar(rowId)}
              >
                {creando === rowId ? "Registrando..." : `Registrar ${rem?.numero ?? rowId}`}
              </Button>
            );
          })}
        </div>
      )}
    </div>
  );
}
