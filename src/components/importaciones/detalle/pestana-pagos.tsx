import { CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { EstadoBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EstadoVacioPestana } from "@/components/importaciones/orden-detalle";
import { money } from "@/lib/data";
import { facturaDelPago } from "@/components/importaciones/resumen-importacion";
import { type OrdenCompraIntl } from "@/hooks/use-importaciones";

/** Pestaña Pagos: obligaciones de la importación y sus comprobantes. */
export function PestanaPagos({
  orden,
  onDescargarComprobante,
}: {
  orden: OrdenCompraIntl;
  onDescargarComprobante: (pagoId: string) => Promise<Blob>;
}) {
  const handleVerComprobante = async (pagoId: string) => {
    try {
      const blob = await onDescargarComprobante(pagoId);
      window.open(URL.createObjectURL(blob), "_blank");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No fue posible abrir el comprobante.");
    }
  };

  return (
    <>
      <div className="panel bg-white border-slate-200 rounded-lg overflow-hidden shadow-2xs">
        <div className="flex items-center justify-between border-b border-slate-200 p-4 bg-slate-50/80">
          <div>
            <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide">Pagos</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Anticipos, saldos, impuestos y demás obligaciones asociadas a esta importación.
            </p>
            <p className="text-xs font-semibold text-slate-600 mt-0.5">
              {orden.pagos.length} pago(s) ·{" "}
              {orden.pagos.filter((p) => p.estado === "Pagado").length} pagado(s) ·{" "}
              {orden.pagos.filter((p) => p.estado === "Pendiente").length} pendiente(s)
            </p>
          </div>
        </div>
        <div className="p-4">
          {orden.pagos.length === 0 ? (
            <EstadoVacioPestana
              titulo="Sin pagos"
              descripcion="No se han registrado pagos u obligaciones para esta importación."
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-100/80">
                  <TableRow className="hover:bg-slate-100/80">
                    <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold">
                      Concepto
                    </TableHead>
                    <TableHead className="text-right text-xs uppercase tracking-wider text-slate-600 font-bold">
                      Valor
                    </TableHead>
                    <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold">
                      Estado
                    </TableHead>
                    <TableHead className="text-right text-xs uppercase tracking-wider text-slate-600 font-bold">
                      Acción
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orden.pagos.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="text-xs font-semibold text-slate-800">
                        {p.concepto}
                        {(() => {
                          const f = facturaDelPago(p.concepto, orden.documentos);
                          return f ? (
                            <span className="block text-xs font-normal text-slate-500">
                              Factura recibida por correo el{" "}
                              {new Date(f.fechaRecepcion).toLocaleDateString("es-CO", {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                                timeZone: "UTC",
                              })}
                            </span>
                          ) : null;
                        })()}
                      </TableCell>
                      <TableCell className="num text-right text-xs text-slate-700">
                        {money(p.valor, p.moneda)}
                      </TableCell>
                      <TableCell>
                        {p.estado === "Pagado" ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-estado-success-border bg-estado-success-bg px-2 py-0.5 text-xs font-bold text-estado-success-fg">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Pagado
                          </span>
                        ) : (
                          <EstadoBadge estado={p.estado} />
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {p.comprobante && (
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => handleVerComprobante(p.id)}
                            className="mr-1 h-7 text-xs"
                            title={p.comprobante.nombre}
                          >
                            Comprobante
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
