import { Link } from "@tanstack/react-router";
import { ExternalLink, Route as RouteIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LineaPedidoSiesa, useTrazabilidadPedido } from "@/hooks/use-cliente-360";
import { formatCantidadPeso } from "@/lib/data";
import { formatearFechaDocumento } from "@/lib/fecha-local";
import { BloqueCargando } from "@/components/ui/bloque-cargando";

const formatFecha = (iso: string | null | undefined) =>
  // Las fechas de Siesa llegan a medianoche UTC: evita el corrimiento de un día en Colombia.
  iso ? formatearFechaDocumento(iso) : "—";

/**
 * Detalle de un pedido de Siesa: líneas con lo pedido, remisionado, facturado y pendiente, y las
 * remisiones parciales de cada línea (trazabilidad Pedido → Línea → Remisión → Factura). Se carga
 * al abrir. Solo lectura; el cliente y el pedido se validan en el servidor contra la compañía del
 * tenant. Si el pedido ya existe en RicoSoft (`pedidoComercialId`) ofrece abrirlo.
 */
export function DetallePedidoTrazabilidadDialog({
  clienteRowId,
  pedidoRowId,
  titulo,
  pedidoComercialId,
  onClose,
}: {
  clienteRowId: number | null;
  /** Abierto cuando no es null. */
  pedidoRowId: number | null;
  titulo?: string;
  pedidoComercialId?: string | null;
  onClose: () => void;
}) {
  const { consultar, loading } = useTrazabilidadPedido();
  const [lineas, setLineas] = useState<LineaPedidoSiesa[]>([]);
  const [motivo, setMotivo] = useState("");

  useEffect(() => {
    if (pedidoRowId === null || clienteRowId === null) return;
    let activo = true;
    setLineas([]);
    setMotivo("");
    consultar(clienteRowId, pedidoRowId)
      .then((data) => {
        if (!activo) return;
        setLineas(data.lineas ?? []);
        setMotivo(data.disponible ? "" : (data.motivo ?? ""));
      })
      .catch(() => {
        if (activo) setLineas([]);
      });
    return () => {
      activo = false;
    };
  }, [clienteRowId, pedidoRowId, consultar]);

  return (
    <Dialog open={pedidoRowId !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <RouteIcon className="h-4 w-4" /> {titulo ?? "Trazabilidad del pedido"}
          </DialogTitle>
        </DialogHeader>
        {pedidoComercialId && (
          <div>
            <Button asChild size="sm" variant="outline" className="gap-1.5">
              <Link to="/comercial/pedidos/$id" params={{ id: pedidoComercialId }}>
                <ExternalLink className="h-3.5 w-3.5" /> Abrir el pedido en Comercial
              </Link>
            </Button>
          </div>
        )}
        {loading ? (
          <BloqueCargando etiqueta="Cargando..." />
        ) : lineas.length === 0 ? (
          <p className="text-sm text-slate-500">{motivo || "Sin líneas para este pedido."}</p>
        ) : (
          <div className="space-y-4">
            {lineas.map((linea) => (
              <div key={linea.lineaRowId} className="rounded-lg border border-slate-200 p-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-slate-900">
                    {linea.descripcion ?? linea.referencia ?? `Ítem ${linea.itemRowId}`}
                  </p>
                  <p className="text-xs text-slate-500">
                    Pedida {formatCantidadPeso(linea.cantidadPedida, "KG")} · Remisionada{" "}
                    {formatCantidadPeso(linea.cantidadRemisionada, "KG")} · Facturada{" "}
                    {formatCantidadPeso(linea.cantidadFacturada, "KG")} · Pendiente{" "}
                    <span className="font-semibold text-slate-800">
                      {formatCantidadPeso(linea.cantidadPendiente, "KG")}
                    </span>
                  </p>
                </div>
                {linea.remisiones.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">Sin remisiones todavía.</p>
                ) : (
                  <table className="mt-2 w-full text-xs">
                    <thead>
                      <tr className="text-left text-slate-500">
                        <th className="pr-4 py-1">Remisión</th>
                        <th className="pr-4 py-1">Fecha</th>
                        <th className="pr-4 py-1">Cantidad</th>
                        <th className="pr-4 py-1">Factura</th>
                      </tr>
                    </thead>
                    <tbody>
                      {linea.remisiones.map((r, i) => (
                        <tr key={i}>
                          <td className="pr-4 py-1 font-mono">{r.remisionRowId}</td>
                          <td className="pr-4 py-1">{formatFecha(r.fechaRemision)}</td>
                          <td className="pr-4 py-1">{formatCantidadPeso(r.cantidad ?? 0, "KG")}</td>
                          <td className="pr-4 py-1">{r.facturaRowId ?? "Sin facturar"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
