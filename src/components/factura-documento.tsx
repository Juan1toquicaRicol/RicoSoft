import { Printer } from "lucide-react";
import { useEffect, useState } from "react";
import QRCode from "qrcode";

import { Button } from "@/components/ui/button";
import type { DetalleFacturaSiesa } from "@/hooks/use-creditos";
import type { EncabezadoFacturaVenta } from "@/hooks/use-ventas";
import { formatCantidadPeso, money } from "@/lib/data";
import { useSession } from "@/lib/session-context";
import { empresaIdDeTenant, LogoEmpresa } from "@/lib/tenant-context";
import { valorEnLetrasCOP } from "@/lib/valor-en-letras";

const fecha = (iso?: string | null) => (iso ? iso.slice(0, 10).replaceAll("-", "/") : "—");

function Dato({ etiqueta, valor }: { etiqueta: string; valor?: string | null }) {
  if (!valor) return null;
  return (
    <div className="flex gap-2 text-[13px] leading-5">
      <span className="w-20 shrink-0 text-slate-500">{etiqueta}</span>
      <span className="font-medium">{valor}</span>
    </div>
  );
}

/**
 * Factura de venta legible/imprimible, con el formato de Siesa. Solo lectura: la empresa sale de
 * la compañía Siesa del tenant y el logo del mecanismo por tenant existente.
 */
export function FacturaDocumento({
  numero,
  detalle,
  encabezado,
}: {
  numero: string | null;
  detalle: DetalleFacturaSiesa;
  encabezado: EncabezadoFacturaVenta;
}) {
  const { user } = useSession();
  const empresaId = empresaIdDeTenant(user?.tenantNombre);
  const e = encabezado;
  const fe = detalle.facturaElectronica ?? null;
  const lineas = detalle.lineas ?? [];
  const moneda = e.moneda ?? "COP";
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
  const nitEmpresa = e.empresa.nit
    ? `${e.empresa.nit}${e.empresa.dv ? `-${e.empresa.dv}` : ""}`
    : null;
  const total = detalle.cuentasPorCobrar ?? (detalle.neto ?? 0) - (detalle.retenciones ?? 0);

  return (
    <div className="space-y-3">
      <div className="flex justify-end print:hidden">
        <Button size="sm" variant="outline" className="gap-1.5" onClick={() => window.print()}>
          <Printer className="size-4" /> Imprimir
        </Button>
      </div>
      <article
        className="mx-auto max-w-[900px] overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-2xs print:rounded-none print:border-0 print:shadow-none"
        data-testid="factura-documento"
      >
        <header className="flex items-start justify-between gap-4 border-b-4 border-slate-900 p-5">
          <div className="flex items-start gap-3">
            <LogoEmpresa empresaId={empresaId} alto={44} className="shrink-0 overflow-hidden" />
            <div className="text-xs leading-5 text-slate-600">
              <p className="text-sm font-semibold text-slate-900">{e.empresa.razonSocial}</p>
              {nitEmpresa && <p>NIT {nitEmpresa}</p>}
              {e.empresa.notas && <p className="whitespace-pre-line">{e.empresa.notas}</p>}
            </div>
          </div>
          <div className="flex shrink-0 items-start gap-3">
            {qr && <img src={qr} alt="QR de verificación DIAN" className="size-20" />}
            <div className="rounded-lg border-2 border-slate-900 px-4 py-3 text-right">
              <p className="text-[11px] tracking-widest text-slate-600 uppercase">
                Factura electrónica de venta
              </p>
              <p className="num text-xl font-semibold">{fe?.numero ?? numero ?? "—"}</p>
              <p className="text-xs text-slate-600">
                {fecha(detalle.fecha)}
                {fe?.hora ? ` · ${fe.hora}` : ""}
              </p>
            </div>
          </div>
        </header>

        <section className="grid gap-4 border-b border-slate-200 p-5 sm:grid-cols-2">
          <div className="space-y-0.5">
            <p className="mb-1 text-[11px] font-semibold tracking-widest text-slate-500 uppercase">
              Cliente
            </p>
            <p className="text-sm font-semibold">{e.cliente.razonSocial ?? "—"}</p>
            <Dato etiqueta="Sucursal" valor={e.cliente.sucursal} />
            <Dato etiqueta="NIT" valor={e.cliente.nit} />
            <Dato etiqueta="Contacto" valor={e.contacto.nombre} />
            <Dato etiqueta="Dirección" valor={e.contacto.direccion} />
            <Dato etiqueta="Ciudad" valor={e.contacto.ciudad} />
            <Dato etiqueta="Teléfono" valor={e.contacto.telefono} />
          </div>
          <div className="space-y-0.5">
            <p className="mb-1 text-[11px] font-semibold tracking-widest text-slate-500 uppercase">
              Condiciones
            </p>
            <Dato etiqueta="Forma de pago" valor={e.formaPago} />
            <Dato etiqueta="Condición" valor={e.condicionPago} />
            <Dato etiqueta="Vence" valor={e.fechaVencimiento ? fecha(e.fechaVencimiento) : null} />
            <Dato etiqueta="Vendedor" valor={e.vendedor} />
            <Dato etiqueta="OC Nro." valor={e.ordenCompra} />
            <Dato etiqueta="Docto. alterno" valor={e.documentoAlterno} />
            <Dato
              etiqueta="Remisiones"
              valor={e.remisiones.length ? e.remisiones.join(", ") : null}
            />
            <Dato etiqueta="Moneda" valor={moneda} />
          </div>
        </section>

        <section className="p-5">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b-2 border-slate-900 text-left text-[11px] tracking-wide text-slate-500 uppercase">
                <th className="py-2 pr-2">#</th>
                <th className="py-2 pr-2">Ítem / Descripción</th>
                <th className="py-2 pr-2">Lote</th>
                <th className="py-2 pr-2 text-right">Cant.</th>
                <th className="py-2 pr-2 text-right">Precio unit.</th>
                <th className="py-2 pr-2 text-right">Dscto.</th>
                <th className="py-2 text-right">Valor total</th>
              </tr>
            </thead>
            <tbody>
              {lineas.map((l, i) => (
                <tr key={`${l.referencia}-${i}`} className="border-b border-slate-100 align-top">
                  <td className="py-2 pr-2 text-slate-500">{i + 1}</td>
                  <td className="py-2 pr-2">
                    <span className="font-medium">{l.descripcion ?? "—"}</span>
                    {l.referencia && (
                      <span className="block text-xs text-slate-500">Ref. {l.referencia}</span>
                    )}
                  </td>
                  <td className="py-2 pr-2">{l.lote ?? "—"}</td>
                  <td className="num py-2 pr-2 text-right">
                    {formatCantidadPeso(l.cantidad, l.unidadMedida ?? "KG")}
                  </td>
                  <td className="num py-2 pr-2 text-right">{money(l.precioUnitario, moneda)}</td>
                  <td className="num py-2 pr-2 text-right">
                    {l.descuento > 0 ? money(l.descuento, moneda) : "—"}
                  </td>
                  <td className="num py-2 text-right font-medium">{money(l.bruto, moneda)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-slate-500">Total ítems: {lineas.length}</p>
        </section>

        <section className="grid gap-4 border-t border-slate-200 p-5 sm:grid-cols-2">
          <div className="space-y-3 text-[13px]">
            {e.impuestos.length > 0 && (
              <table className="w-full">
                <thead>
                  <tr className="text-left text-[11px] tracking-wide text-slate-500 uppercase">
                    <th className="pb-1">Impuesto</th>
                    <th className="pb-1 text-right">Base</th>
                    <th className="pb-1 text-right">Tasa</th>
                    <th className="pb-1 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {e.impuestos.map((x, i) => (
                    <tr key={i}>
                      <td>{x.descripcion}</td>
                      <td className="num text-right">{money(x.base, moneda)}</td>
                      <td className="num text-right">{x.tasa}%</td>
                      <td className="num text-right">{money(x.valor, moneda)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {e.retenciones.length > 0 && (
              <table className="w-full">
                <thead>
                  <tr className="text-left text-[11px] tracking-wide text-slate-500 uppercase">
                    <th className="pb-1">Retención</th>
                    <th className="pb-1 text-right">Base</th>
                    <th className="pb-1 text-right">Tasa</th>
                    <th className="pb-1 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {e.retenciones.map((x, i) => (
                    <tr key={i}>
                      <td>{x.descripcion}</td>
                      <td className="num text-right">{money(x.base, moneda)}</td>
                      <td className="num text-right">{x.tasa}%</td>
                      <td className="num text-right">{money(x.valor, moneda)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <dl className="space-y-1 text-[13px]">
            {[
              ["Total base", detalle.bruto ?? 0],
              ["Descuentos", detalle.descuento ?? 0],
              ["Impuestos", detalle.impuestos ?? 0],
              ["Retenciones", detalle.retenciones ?? 0],
              ["Total factura", detalle.neto ?? 0],
            ].map(([k, v]) => (
              <div key={k as string} className="flex justify-between">
                <dt className="text-slate-500">{k}</dt>
                <dd className="num font-medium">{money(v as number, moneda)}</dd>
              </div>
            ))}
            <div className="flex justify-between border-t-2 border-slate-900 pt-1 text-sm font-semibold">
              <dt>Total a pagar</dt>
              <dd className="num">{money(total, moneda)}</dd>
            </div>
          </dl>
        </section>

        <section className="space-y-1 border-t border-slate-200 p-5 text-[13px]">
          {moneda === "COP" && (
            <p>
              <span className="font-semibold">Valor en letras: </span>
              {valorEnLetrasCOP(total)}
            </p>
          )}
          {e.notas && (
            <p>
              <span className="font-semibold">Notas: </span>
              {e.notas}
            </p>
          )}
          {fe?.cufe && (
            <p className="break-all font-mono text-[10px] text-slate-500">CUFE: {fe.cufe}</p>
          )}
        </section>

        <footer className="grid grid-cols-2 gap-10 px-5 pt-8 pb-6 text-center text-xs">
          {["Emisor", "Nombre legible y fecha de entrega"].map((t) => (
            <div key={t} className="border-t border-slate-500 pt-1 font-semibold text-slate-700">
              {t}
            </div>
          ))}
        </footer>
      </article>
    </div>
  );
}
