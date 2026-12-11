import { useEffect, useState } from "react";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RemisionDocumento } from "@/components/remision-documento";
import {
  useDetalleRemision,
  type EncabezadoRemisionSiesa,
  type LineaRemisionSiesa,
} from "@/hooks/use-cliente-360";
import { BloqueCargando } from "@/components/ui/bloque-cargando";

/**
 * Líneas de una remisión (producto, origen, bodega, lote, cantidad), bajo demanda. Reutiliza
 * GET /ventas/clientes/:clienteRowId/remisiones/:remisionRowId (ventas.ver; Siesa de solo
 * lectura, acotado a la compañía del tenant y al cliente).
 */
export function DetalleRemisionDialog({
  clienteRowId,
  remision,
  onCerrar,
}: {
  clienteRowId: number | null;
  remision: { rowId: number; numero: string | null } | null;
  onCerrar: () => void;
}) {
  const { consultar, loading } = useDetalleRemision();
  const [lineas, setLineas] = useState<LineaRemisionSiesa[]>([]);
  const [encabezado, setEncabezado] = useState<EncabezadoRemisionSiesa | null>(null);
  const [motivo, setMotivo] = useState("");
  const rowId = remision?.rowId ?? null;

  useEffect(() => {
    if (rowId === null || clienteRowId === null) return;
    let vigente = true;
    setLineas([]);
    setEncabezado(null);
    setMotivo("");
    consultar(clienteRowId, rowId)
      .then((data) => {
        if (!vigente) return;
        if (data.disponible) {
          setLineas(data.lineas ?? []);
          setEncabezado(data.encabezado ?? null);
        } else setMotivo(data.motivo ?? "No fue posible consultar la remisión.");
      })
      .catch(() => {
        if (vigente) setMotivo("No fue posible consultar la remisión.");
      });
    return () => {
      vigente = false;
    };
  }, [rowId, clienteRowId, consultar]);

  return (
    <Dialog open={remision !== null} onOpenChange={(abierto) => !abierto && onCerrar()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto bg-slate-50 sm:max-w-[900px]">
        <DialogHeader>
          <DialogTitle>Remisión {remision?.numero ?? remision?.rowId ?? ""}</DialogTitle>
        </DialogHeader>
        {loading ? (
          <BloqueCargando etiqueta="Cargando..." />
        ) : motivo ? (
          <p className="text-sm text-slate-500">{motivo}</p>
        ) : (
          encabezado && <RemisionDocumento encabezado={encabezado} lineas={lineas} />
        )}
      </DialogContent>
    </Dialog>
  );
}
