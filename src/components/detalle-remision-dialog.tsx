import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useDetalleRemision, type LineaRemisionSiesa } from "@/hooks/use-cliente-360";

const ORIGEN_ETIQUETA: Record<LineaRemisionSiesa["origen"], string> = {
  PEDIDO: "Pedido",
  VENTA_DIRECTA: "Venta directa",
  DEVOLUCION: "Devolución",
};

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
  const [motivo, setMotivo] = useState("");
  const rowId = remision?.rowId ?? null;

  useEffect(() => {
    if (rowId === null || clienteRowId === null) return;
    let vigente = true;
    setLineas([]);
    setMotivo("");
    consultar(clienteRowId, rowId)
      .then((data) => {
        if (!vigente) return;
        if (data.disponible) setLineas(data.lineas ?? []);
        else setMotivo(data.motivo ?? "No fue posible consultar la remisión.");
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
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Remisión {remision?.numero ?? remision?.rowId ?? ""}</DialogTitle>
        </DialogHeader>
        {loading ? (
          <p className="text-sm text-slate-500">Cargando...</p>
        ) : motivo ? (
          <p className="text-sm text-slate-500">{motivo}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Producto</TableHead>
                <TableHead>Origen</TableHead>
                <TableHead>Bodega</TableHead>
                <TableHead>Lote</TableHead>
                <TableHead className="text-right">Cantidad</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lineas.map((l) => (
                <TableRow key={l.movtoRowId}>
                  <TableCell>{l.descripcion ?? l.referencia ?? l.itemRowId}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{ORIGEN_ETIQUETA[l.origen]}</Badge>
                  </TableCell>
                  <TableCell>{l.bodegaNombre ?? "—"}</TableCell>
                  <TableCell>{l.lote ?? "—"}</TableCell>
                  <TableCell className="num text-right">
                    {l.cantidad} {l.unidadMedida ?? ""}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </DialogContent>
    </Dialog>
  );
}
