import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { imprimirFacturaElectronica } from "@/lib/factura-electronica-impresion";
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
import { FacturaDocumento } from "@/components/factura-documento";
import { useDetalleFacturaVenta } from "@/hooks/use-ventas";
import { money, formatCantidadPeso } from "@/lib/data";
import { numeroDocumentoCartera } from "@/lib/estado-cuenta";
import { BloqueCargando } from "@/components/ui/bloque-cargando";

const fechaSiesa = (iso?: string | null) =>
  // Las fechas de Siesa llegan a medianoche UTC: sin timeZone se verían un día antes.
  iso ? new Date(iso).toLocaleDateString("es-CO", { timeZone: "UTC" }) : "—";

const cabecera = "px-3 py-2 text-xs font-bold uppercase tracking-wider text-slate-600";

/** Contenido de la factura (valores, factura electrónica y líneas); sin marco, para usar en diálogo o embebido. */
function CuerpoDetalleFactura({
  numero,
  clienteNombre,
  clienteNit,
  detalle,
  loading,
}: {
  numero?: string | null;
  clienteNombre?: string | null;
  clienteNit?: string | null;
  detalle: DetalleFacturaSiesa | null;
  loading: boolean;
}) {
  const lineas = detalle?.lineas ?? [];
  const fe = detalle?.facturaElectronica ?? null;
  const [qr, setQr] = useState<string | null>(null);
  const urlQr = fe?.urlQr ?? null;
  useEffect(() => {
    let cancelado = false;
    setQr(null);
    if (urlQr) {
      QRCode.toDataURL(urlQr, { margin: 1, width: 220 })
        .then((u) => !cancelado && setQr(u))
        .catch(() => undefined);
    }
    return () => {
      cancelado = true;
    };
  }, [urlQr]);

  return (
    <>
      {loading && <BloqueCargando className="py-6" etiqueta="Cargando detalle..." />}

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
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  {k.label}
                </p>
                <p className="num mt-1 text-sm font-bold text-slate-900">{k.value}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3">
            {fe ? (
              <div className="min-w-0 flex-1 space-y-1 text-xs text-slate-800">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Factura electrónica (DIAN)
                </p>
                <p>
                  <span className="font-semibold">{fe.numero ?? "—"}</span>
                  {fe.fecha ? ` · ${fe.fecha} ${fe.hora ?? ""}` : ""}
                </p>
                <p>
                  Estado:{" "}
                  <span
                    className={
                      fe.rechazada ? "font-semibold text-estado-danger-fg" : "font-semibold"
                    }
                  >
                    {fe.rechazada
                      ? `Rechazada${fe.motivoRechazo ? `: ${fe.motivoRechazo}` : ""}`
                      : (fe.mensaje ?? "—")}
                  </span>
                </p>
                <p className="break-all font-mono text-xs text-slate-600">CUFE: {fe.cufe ?? "—"}</p>
                {fe.urlQr && /^https:\/\/[\w.-]*dian\.gov\.co\//i.test(fe.urlQr) && (
                  <a
                    href={fe.urlQr}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-700 underline"
                  >
                    Verificar en la DIAN
                  </a>
                )}
              </div>
            ) : (
              <p className="flex-1 text-xs text-slate-500">
                Siesa no tiene registro de factura electrónica para este documento.
              </p>
            )}
            {qr && <img src={qr} alt="QR de verificación DIAN" className="h-24 w-24" />}
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() =>
                imprimirFacturaElectronica({
                  detalle,
                  numeroSiesa: numero ?? null,
                  clienteNombre,
                  clienteNit,
                  qrDataUrl: qr,
                })
              }
            >
              <Printer className="h-3.5 w-3.5" /> Imprimir
            </Button>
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
                        {formatCantidadPeso(l.cantidad, l.unidadMedida ?? "KG")}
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
    </>
  );
}

/**
 * Vista de una factura: encabezado (valores) y líneas de producto con su lote. La comparten
 * Cartera (factura abierta) y Ventas (factura de un lote); cada una aporta su lectura.
 */
function VistaDetalleFactura({
  abierto,
  titulo,
  subtitulo,
  numero,
  clienteNombre,
  clienteNit,
  detalle,
  loading,
  onCerrar,
}: {
  abierto: boolean;
  titulo: string;
  subtitulo?: string | null;
  numero?: string | null;
  clienteNombre?: string | null;
  clienteNit?: string | null;
  detalle: DetalleFacturaSiesa | null;
  loading: boolean;
  onCerrar: () => void;
}) {
  return (
    <Dialog open={abierto} onOpenChange={(estaAbierto) => !estaAbierto && onCerrar()}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          {subtitulo && <p className="text-xs text-slate-500">{subtitulo}</p>}
        </DialogHeader>
        <CuerpoDetalleFactura
          numero={numero}
          clienteNombre={clienteNombre}
          clienteNit={clienteNit}
          detalle={detalle}
          loading={loading}
        />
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
      numero={
        documento
          ? `${documento.tipoDocto ?? ""} ${numeroDocumentoCartera(documento)}`.trim()
          : null
      }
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
      numero={numero || null}
      clienteNombre={detalle?.clienteNombre ?? null}
      clienteNit={detalle?.clienteNit ?? null}
      detalle={detalle}
      loading={loading}
      onCerrar={onCerrar}
    />
  );
}

/** Factura de venta de Siesa mostrada dentro de otra página (sin diálogo), por su id de Siesa. */
export function DetalleFacturaVentaEmbebido({
  docRowId,
  titulo,
}: {
  docRowId: number;
  titulo?: string | null;
}) {
  const { detalle, loading } = useDetalleFacturaVenta(docRowId);
  const [formato, setFormato] = useState<"factura" | "detalle">("factura");
  const numero = detalle?.numero ?? titulo ?? "";
  const cliente = [detalle?.clienteNombre, detalle?.clienteNit].filter(Boolean).join(" · ");
  const documento =
    !loading && detalle?.disponible && detalle.encabezado ? detalle.encabezado : null;
  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-800">{`Factura ${numero}`.trim()}</h3>
          {cliente && <p className="text-xs text-slate-500">{cliente}</p>}
        </div>
        {documento && (
          <div className="flex gap-1 print:hidden">
            {(["factura", "detalle"] as const).map((f) => (
              <Button
                key={f}
                size="sm"
                variant={formato === f ? "default" : "outline"}
                onClick={() => setFormato(f)}
              >
                {f === "factura" ? "Formato factura" : "Detalle"}
              </Button>
            ))}
          </div>
        )}
      </div>
      {documento && detalle && formato === "factura" ? (
        <FacturaDocumento numero={numero || null} detalle={detalle} encabezado={documento} />
      ) : (
        <CuerpoDetalleFactura
          numero={numero || null}
          clienteNombre={detalle?.clienteNombre ?? null}
          clienteNit={detalle?.clienteNit ?? null}
          detalle={detalle}
          loading={loading}
        />
      )}
    </div>
  );
}
