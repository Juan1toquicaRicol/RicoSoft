import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useDetalleFactura,
  type DetalleFacturaSiesa,
  type DocumentoCarteraSiesa,
} from "@/hooks/use-creditos";
import { useDetalleFacturaVenta } from "@/hooks/use-ventas";
import { money } from "@/lib/data";
import { numeroDocumentoCartera } from "@/lib/estado-cuenta";

const fechaSiesa = (iso?: string | null) =>
  // Las fechas de Siesa llegan a medianoche UTC: sin timeZone se verían un día antes.
  iso ? new Date(iso).toLocaleDateString("es-CO", { timeZone: "UTC" }) : "—";

const cabecera = "px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-600";

/**
 * Vista de una factura: encabezado (valores) y líneas de producto con su lote. La comparten
 * Cartera (factura abierta) y Ventas (factura de un lote); cada una aporta su lectura.
 */
function VistaDetalleFactura({
  abierto,
  titulo,
  subtitulo,
  detalle,
  loading,
  onCerrar,
}: {
  abierto: boolean;
  titulo: string;
  subtitulo?: string | null;
  detalle: DetalleFacturaSiesa | null;
  loading: boolean;
  onCerrar: () => void;
}) {
  const lineas = detalle?.lineas ?? [];

  return (
    <Dialog open={abierto} onOpenChange={(estaAbierto) => !estaAbierto && onCerrar()}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          {subtitulo && <p className="text-xs text-slate-500">{subtitulo}</p>}
        </DialogHeader>

        {loading && <p className="py-6 text-center text-xs text-slate-500">Cargando detalle...</p>}

        {!loading && detalle && !detalle.disponible && (
          <p className="py-6 text-center text-xs text-slate-500">
            {detalle.motivo ?? "No hay detalle disponible para este documento."}
          </p>
        )}

        {!loading && detalle?.disponible && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
              {[
                { label: "Fecha", value: fechaSiesa(detalle.fecha) },
                { label: "Subtotal", value: money(detalle.bruto ?? 0) },
                { label: "Descuento", value: money(detalle.descuento ?? 0) },
                { label: "Impuestos", value: money(detalle.impuestos ?? 0) },
                { label: "Total", value: money(detalle.neto ?? 0) },
                { label: "Retenciones", value: money(detalle.retenciones ?? 0) },
                {
                  label: "Total a cobrar",
                  value: money(
                    detalle.cuentasPorCobrar ?? (detalle.neto ?? 0) - (detalle.retenciones ?? 0),
                  ),
                },
              ].map((k) => (
                <div key={k.label} className="rounded-lg border border-slate-200 bg-white p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {k.label}
                  </p>
                  <p className="num mt-1 text-sm font-bold text-slate-900">{k.value}</p>
                </div>
              ))}
            </div>

            <div className="overflow-auto rounded-md border border-slate-200 bg-white">
              <Table>
                <TableHeader className="bg-slate-100">
                  <TableRow className="hover:bg-slate-100">
                    <TableHead className={cabecera}>Referencia</TableHead>
                    <TableHead className={cabecera}>Descripción</TableHead>
                    <TableHead className={cabecera}>UM</TableHead>
                    <TableHead className={cabecera}>Lote</TableHead>
                    <TableHead className={`${cabecera} text-right`}>Cantidad</TableHead>
                    <TableHead className={`${cabecera} text-right`}>Precio</TableHead>
                    <TableHead className={`${cabecera} text-right`}>Subtotal</TableHead>
                    <TableHead className={`${cabecera} text-right`}>Dscto.</TableHead>
                    <TableHead className={`${cabecera} text-right`}>Impuestos</TableHead>
                    <TableHead className={`${cabecera} text-right`}>Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="text-xs text-slate-800">
                  {lineas.length === 0 ? (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={10} className="py-6 text-center text-slate-500">
                        La factura no tiene líneas de producto.
                      </TableCell>
                    </TableRow>
                  ) : (
                    lineas.map((l, i) => (
                      <TableRow key={`${l.referencia}-${i}`}>
                        <TableCell className="px-3 py-2 font-mono">{l.referencia ?? "—"}</TableCell>
                        <TableCell className="px-3 py-2">{l.descripcion ?? "—"}</TableCell>
                        <TableCell className="px-3 py-2">{l.unidadMedida ?? "—"}</TableCell>
                        <TableCell className="px-3 py-2 font-mono">{l.lote ?? "—"}</TableCell>
                        <TableCell className="num px-3 py-2 text-right">
                          {l.cantidad.toLocaleString("es-CO")}
                        </TableCell>
                        <TableCell className="num px-3 py-2 text-right">
                          {money(l.precioUnitario)}
                        </TableCell>
                        <TableCell className="num px-3 py-2 text-right">{money(l.bruto)}</TableCell>
                        <TableCell className="num px-3 py-2 text-right">
                          {l.descuento > 0 ? money(l.descuento) : "—"}
                        </TableCell>
                        <TableCell className="num px-3 py-2 text-right">
                          {money(l.impuestos)}
                        </TableCell>
                        <TableCell className="num px-3 py-2 text-right font-bold text-slate-900">
                          {money(l.neto)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Detalle de una factura abierta de cartera, leído de Siesa (solo lectura) al abrir el documento. */
export function DetalleFacturaDialog({
  clienteRowId,
  documento,
  onCerrar,
}: {
  clienteRowId: number;
  documento: DocumentoCarteraSiesa | null;
  onCerrar: () => void;
}) {
  const { detalle, loading } = useDetalleFactura(clienteRowId, documento);
  return (
    <VistaDetalleFactura
      abierto={documento !== null}
      titulo={`Factura ${documento ? `${documento.tipoDocto ?? ""} ${numeroDocumentoCartera(documento)}` : ""}`}
      detalle={detalle}
      loading={loading}
      onCerrar={onCerrar}
    />
  );
}

/** Detalle de una factura de venta por su id de Siesa (abierta desde el detalle de lotes de un producto). */
export function DetalleFacturaVentaDialog({
  docRowId,
  titulo,
  onCerrar,
}: {
  docRowId: number | null;
  /** Número ya conocido de la factura (se usa mientras carga el detalle). */
  titulo?: string | null;
  onCerrar: () => void;
}) {
  const { detalle, loading } = useDetalleFacturaVenta(docRowId);
  const numero = detalle?.numero ?? titulo ?? "";
  const cliente = [detalle?.clienteNombre, detalle?.clienteNit].filter(Boolean).join(" · ");
  return (
    <VistaDetalleFactura
      abierto={docRowId !== null}
      titulo={`Factura ${numero}`.trim()}
      subtitulo={cliente || null}
      detalle={detalle}
      loading={loading}
      onCerrar={onCerrar}
    />
  );
}
