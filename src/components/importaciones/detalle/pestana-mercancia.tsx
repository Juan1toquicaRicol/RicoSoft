import { VincularItemSiesa } from "@/components/importaciones/asignaciones-embarque";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ImportacionMercanciaResumen } from "@/components/importaciones/orden-detalle";
import { formatCantidad, formatCantidadPeso } from "@/lib/data";
import { type OrdenCompraIntl } from "@/hooks/use-importaciones";

const dineroConCentavos = (valor: number, moneda: string, minimo = 2, maximo = 4) =>
  new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: moneda,
    minimumFractionDigits: minimo,
    maximumFractionDigits: maximo,
  }).format(valor);
/** Pestaña Mercancía: resumen e ítems de la orden. */
export function PestanaMercancia({
  orden,
  puedeCrear,
  onCambio,
}: {
  orden: OrdenCompraIntl;
  puedeCrear: boolean;
  onCambio: () => Promise<void>;
}) {
  return (
    <>
      <ImportacionMercanciaResumen orden={orden} />
      <div className="panel bg-white border-slate-200 rounded-lg overflow-hidden shadow-2xs">
        <div className="border-b border-slate-200 p-4 bg-slate-50/80">
          <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
            Ítems de la Orden
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Cantidad comercial y peso físico son datos distintos del ítem.
          </p>
        </div>
        <Table>
          <TableHeader className="bg-slate-100/80">
            <TableRow className="hover:bg-slate-100/80">
              <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3">
                Descripción
              </TableHead>
              <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3 text-right">
                Cantidad (comercial)
              </TableHead>
              <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3 text-right">
                Peso físico
              </TableHead>
              <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3 text-right">
                Valor FOB unit.
              </TableHead>
              <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3 text-right">
                Subtotal FOB
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="text-slate-800 font-medium">
            {orden.items.map((item) => (
              <TableRow key={item.id}>
                <TableCell className="px-4 py-2.5">
                  {item.descripcion}
                  {puedeCrear &&
                    orden.estado !== "Anulada" &&
                    !item.itemRowId &&
                    item.unidadMedida && <VincularItemSiesa item={item} onGuardado={onCambio} />}
                </TableCell>
                <TableCell className="px-4 py-2.5 text-right font-mono">
                  {formatCantidad(item.cantidad, item.unidadMedida)}
                </TableCell>
                <TableCell className="px-4 py-2.5 text-right font-mono text-slate-500">
                  {item.pesoKg != null ? formatCantidadPeso(item.pesoKg, "KG") : "—"}
                </TableCell>
                <TableCell className="num px-4 py-2.5 text-right">
                  {dineroConCentavos(item.valorUnitarioFob, orden.moneda)}
                </TableCell>
                <TableCell className="num px-4 py-2.5 text-right font-bold">
                  {dineroConCentavos(item.cantidad * item.valorUnitarioFob, orden.moneda, 2, 2)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
