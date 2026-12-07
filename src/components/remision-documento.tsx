import { Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { EncabezadoRemisionSiesa, LineaRemisionSiesa } from "@/hooks/use-cliente-360";
import { formatCantidadPeso } from "@/lib/data";
import { useSession } from "@/lib/session-context";
import { empresaIdDeTenant, LogoEmpresa } from "@/lib/tenant-context";

const ORIGEN_ETIQUETA: Record<LineaRemisionSiesa["origen"], string> = {
  PEDIDO: "Pedido",
  VENTA_DIRECTA: "Venta directa",
  DEVOLUCION: "Devolución",
};

/** "REM-67789" (con prefijo: "REM-FE-1234"). */
function numeroRemision(e: EncabezadoRemisionSiesa): string | null {
  if (e.consecutivo === null) return null;
  const cuerpo = e.prefijo ? `${e.prefijo}-${e.consecutivo}` : String(e.consecutivo);
  return e.tipo ? `${e.tipo}-${cuerpo}` : cuerpo;
}

function fechaCorta(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  // Siesa entrega la fecha a medianoche UTC: se muestra sin desfase de zona horaria.
  return `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`;
}

function Campo({ etiqueta, valor }: { etiqueta: string; valor: string | null | undefined }) {
  if (!valor) return null;
  return (
    <div className="flex gap-2 text-[13px] leading-5">
      <span className="w-24 shrink-0 text-slate-500">{etiqueta}</span>
      <span className="font-medium text-slate-900">{valor}</span>
    </div>
  );
}

function cantidadLinea(l: LineaRemisionSiesa): string {
  const u = l.unidadMedida?.toUpperCase();
  return u === "KG"
    ? formatCantidadPeso(l.cantidad, "KG")
    : `${l.cantidad} ${l.unidadMedida ?? ""}`.trim();
}

/**
 * Documento de remisión legible/imprimible, inspirado en el formato de Siesa. Los datos son de
 * solo lectura y el encabezado de la empresa sale de la compañía Siesa del tenant (nunca texto
 * fijo de otra empresa); el logo se resuelve con el mecanismo existente por tenant.
 */
export function RemisionDocumento({
  encabezado,
  lineas,
}: {
  encabezado: EncabezadoRemisionSiesa;
  lineas: LineaRemisionSiesa[];
}) {
  const { user } = useSession();
  const empresaId = empresaIdDeTenant(user?.tenantNombre);
  const numero = numeroRemision(encabezado);
  const e = encabezado;
  const nitEmpresa = e.empresa.nit
    ? `${e.empresa.nit}${e.empresa.dv ? `-${e.empresa.dv}` : ""}`
    : null;
  const totalKg = lineas
    .filter((l) => l.unidadMedida?.toUpperCase() === "KG")
    .reduce((acc, l) => acc + l.cantidad, 0);
  const hayMixtas = lineas.some((l) => l.unidadMedida?.toUpperCase() !== "KG");
  const pedido = e.pedido?.consecutivo
    ? `${e.pedido.tipo ?? "PDV"}-${String(e.pedido.consecutivo).padStart(8, "0")}`
    : null;

  return (
    <div className="space-y-3">
      <div className="flex justify-end print:hidden">
        <Button size="sm" variant="outline" className="gap-1.5" onClick={() => window.print()}>
          <Printer className="size-4" /> Imprimir
        </Button>
      </div>
      <article
        className="mx-auto max-w-[820px] overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-2xs print:rounded-none print:border-0 print:shadow-none"
        data-testid="remision-documento"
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
          <div className="shrink-0 rounded-lg border-2 border-slate-900 bg-white px-4 py-3 text-right text-slate-900">
            <p className="text-[11px] tracking-widest text-slate-600 uppercase">Remisión</p>
            <p className="num text-xl font-semibold">{numero ?? "—"}</p>
            <p className="text-xs text-slate-600">{fechaCorta(e.fecha)}</p>
            {e.anulada && (
              <p className="mt-1 rounded border border-red-600 px-2 py-0.5 text-[11px] font-semibold text-red-600">
                ANULADA
              </p>
            )}
          </div>
        </header>

        <section className="grid gap-4 border-b border-slate-200 p-5 sm:grid-cols-2">
          <div className="space-y-0.5">
            <p className="mb-1 text-[11px] font-semibold tracking-widest text-slate-500 uppercase">
              Cliente
            </p>
            <p className="text-sm font-semibold">{e.cliente.razonSocial ?? "—"}</p>
            <Campo etiqueta="NIT" valor={e.cliente.nit} />
            <Campo etiqueta="Contacto" valor={e.contacto.nombre} />
            <Campo etiqueta="Dirección" valor={e.contacto.direccion} />
            <Campo etiqueta="Ciudad" valor={e.contacto.ciudad} />
            <Campo etiqueta="Teléfono" valor={e.contacto.telefono} />
            <Campo etiqueta="Fax" valor={e.contacto.fax} />
          </div>
          <div className="space-y-0.5">
            <p className="mb-1 text-[11px] font-semibold tracking-widest text-slate-500 uppercase">
              Referencias
            </p>
            <Campo etiqueta="Vendedor" valor={e.vendedor.nombre} />
            <Campo etiqueta="OC Nro." valor={e.ordenCompra} />
            <Campo etiqueta="Docto. alterno" valor={e.documentoAlterno} />
            <Campo etiqueta="P.V. Nro." valor={pedido} />
          </div>
        </section>

        <section className="p-5">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b-2 border-slate-900 text-left text-[11px] tracking-wide text-slate-500 uppercase">
                <th className="py-2 pr-2">Ítem</th>
                <th className="py-2 pr-2">Origen</th>
                <th className="py-2 pr-2">Bodega</th>
                <th className="py-2 pr-2">Lote</th>
                <th className="py-2 text-right">Cant. despachada</th>
              </tr>
            </thead>
            <tbody>
              {lineas.map((l) => (
                <tr key={l.movtoRowId} className="border-b border-slate-100 align-top">
                  <td className="py-2 pr-2">
                    <span className="font-medium">
                      {l.descripcion ?? l.referencia ?? l.itemRowId}
                    </span>
                    {l.referencia && l.descripcion && (
                      <span className="block text-xs text-slate-500">Ref. {l.referencia}</span>
                    )}
                  </td>
                  <td className="py-2 pr-2">{ORIGEN_ETIQUETA[l.origen]}</td>
                  <td className="py-2 pr-2">{l.bodegaNombre ?? "—"}</td>
                  <td className="py-2 pr-2">{l.lote ?? "—"}</td>
                  <td className="num py-2 text-right font-medium">{cantidadLinea(l)}</td>
                </tr>
              ))}
            </tbody>
            {!hayMixtas && (
              <tfoot>
                <tr className="border-t-2 border-slate-900 font-semibold">
                  <td className="py-2" colSpan={4}>
                    Total
                  </td>
                  <td className="num py-2 text-right">{formatCantidadPeso(totalKg, "KG")}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </section>

        {e.observacion && (
          <section className="mx-5 mb-5 rounded-lg bg-slate-50 p-3 text-[13px]">
            <p className="text-[11px] font-semibold tracking-widest text-slate-500 uppercase">
              Observación
            </p>
            <p className="whitespace-pre-line">{e.observacion}</p>
          </section>
        )}

        <footer className="grid grid-cols-3 gap-8 px-5 pt-6 pb-6 text-center text-xs">
          {[
            ["Elaborado", e.elaboradoPor],
            ["Aprobado", e.aprobadoPor],
            ["Recibido", null],
          ].map(([titulo, nombre]) => (
            <div key={titulo as string} className="flex flex-col justify-end">
              <p className="min-h-5 text-[13px] font-medium text-slate-900 capitalize">{nombre}</p>
              <div className="mt-1 border-t border-slate-500 pt-1">
                <p className="font-semibold text-slate-700">{titulo}</p>
              </div>
            </div>
          ))}
        </footer>
      </article>
    </div>
  );
}
