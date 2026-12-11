import { useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { ChevronLeft, Download } from "lucide-react";

import { EstadoBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useCupoCliente, type DocumentoCarteraSiesa } from "@/hooks/use-creditos";
import { money } from "@/lib/data";
import {
  PARAMETROS_ESTADO_CUENTA,
  SELECCION_COMPLETA,
  descargarEstadoCuentaPdf,
  type SeleccionEstadoCuenta,
} from "@/lib/estado-cuenta";
import { cn } from "@/lib/utils";
import { DetalleFacturaDialog } from "./detalle-factura-dialog";
import { TablaDocumentosCartera } from "./tabla-documentos-cartera";

/**
 * Informe de cartera de UN cliente (abierto desde el icono de retención de un pedido): cupo
 * total, cartera, pedidos pendientes, cupo disponible, bloqueos y documentos abiertos, con
 * descarga del estado de cuenta. Mismos datos que el análisis de cliente del CRM. Se muestra
 * aunque el cliente no tenga documentos abiertos (lo habitual en una retención por cupo).
 */
export function InformeClienteCartera({ clienteRowId }: { clienteRowId: number }) {
  const { cupo, loading } = useCupoCliente(clienteRowId);
  const [descargando, setDescargando] = useState(false);
  const [errorPdf, setErrorPdf] = useState("");
  const [seleccion, setSeleccion] = useState<SeleccionEstadoCuenta>(SELECCION_COMPLETA);
  const [abierto, setAbierto] = useState(false);
  const [documentoAbierto, setDocumentoAbierto] = useState<DocumentoCarteraSiesa | null>(null);
  const router = useRouter();
  // Vuelve a la pantalla de origen (Pedidos o el detalle del pedido), no a la cartera general.
  // Si se abrió el enlace directo, sin historial, se cae a la cartera.
  const volver = (
    <button
      type="button"
      onClick={() =>
        window.history.length > 1
          ? router.history.back()
          : void router.navigate({ to: "/creditos" })
      }
      className="inline-flex cursor-pointer items-center gap-1 py-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
    >
      <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" /> Volver
    </button>
  );
  if (loading || !cupo || !cupo.disponible) {
    return (
      <div className="space-y-3">
        {volver}
        <div className="panel rounded-lg border-slate-200 bg-white p-6 text-center text-xs text-slate-500 shadow-2xs">
          {loading
            ? "Cargando informe del cliente..."
            : (cupo?.motivo ?? "No se pudo leer el informe del cliente.")}
        </div>
      </div>
    );
  }
  const pedidos = cupo.pedidosPendientes ?? { cantidad: 0, valor: 0 };
  const cupoTotal = cupo.cupoCredito ?? 0;
  const disponible = cupo.cupoDisponible ?? 0;
  const vencida = cupo.carteraVencida ?? 0;
  const sinCupo = cupoTotal === 0;
  const excedido = disponible < 0;
  const usadoPct = sinCupo ? 0 : Math.max(0, ((cupoTotal - disponible) / cupoTotal) * 100);
  const cifras: { label: string; value: string; detalle?: string; alerta?: boolean }[] = [
    { label: "Cupo total", value: money(cupoTotal) },
    {
      label: "Cartera abierta",
      value: money(cupo.carteraTotal ?? 0),
      detalle: `${cupo.carteraDocumentos ?? 0} documentos`,
    },
    { label: "Cartera vencida", value: money(vencida), alerta: vencida > 0 },
    {
      label: "Pedidos pendientes",
      value: money(pedidos.valor),
      detalle: `${pedidos.cantidad} ${pedidos.cantidad === 1 ? "pedido" : "pedidos"}`,
    },
  ];

  const hayParametros = Object.values(seleccion).some(Boolean);

  const descargar = async () => {
    setDescargando(true);
    setErrorPdf("");
    try {
      await descargarEstadoCuentaPdf(
        {
          nombre: cupo.nombre,
          nit: cupo.nit,
          cupoCredito: cupoTotal,
          carteraTotal: cupo.carteraTotal ?? 0,
          carteraVencida: vencida,
          carteraDocumentos: cupo.carteraDocumentos ?? 0,
          pedidosPendientes: pedidos,
          cupoDisponible: disponible,
          bloqueadoCupo: cupo.bloqueadoCupo,
          bloqueadoMora: cupo.bloqueadoMora,
          bloqueadoEstado: cupo.bloqueadoEstado,
          documentos: cupo.documentos ?? [],
        },
        seleccion,
      );
      setAbierto(false);
    } catch {
      setErrorPdf("No se pudo generar el estado de cuenta.");
    } finally {
      setDescargando(false);
    }
  };

  return (
    <div className="space-y-3">
      {volver}
      <div className="panel overflow-hidden rounded-lg border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-4 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">{cupo.nombre ?? "Cliente"}</h2>
            <p className="text-xs text-slate-500">
              {cupo.nit && <span className="num">NIT {cupo.nit} · </span>}
              Estado de crédito en Siesa
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <EstadoBadge
                estado={cupo.bloqueadoCupo ? "Bloqueado por cupo" : "Sin bloqueo por cupo"}
                tono={cupo.bloqueadoCupo ? "danger" : "success"}
              />
              <EstadoBadge
                estado={cupo.bloqueadoMora ? "Bloqueado por mora" : "Sin bloqueo por mora"}
                tono={cupo.bloqueadoMora ? "danger" : "success"}
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            {errorPdf && <span className="text-xs text-estado-danger-fg">{errorPdf}</span>}
            <Popover open={abierto} onOpenChange={setAbierto}>
              <PopoverTrigger asChild>
                <Button size="sm" className="h-9 gap-1.5 text-xs font-bold">
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> Descargar estado de
                  cartera
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-72 space-y-3 p-3">
                <p className="text-xs font-bold text-slate-900">¿Qué parámetros incluir?</p>
                <div className="space-y-2">
                  {PARAMETROS_ESTADO_CUENTA.map((p) => (
                    <label
                      key={p.clave}
                      className="flex cursor-pointer items-center gap-2 text-xs text-slate-700"
                    >
                      <Checkbox
                        checked={seleccion[p.clave]}
                        onCheckedChange={(v) =>
                          setSeleccion((s) => ({ ...s, [p.clave]: v === true }))
                        }
                      />
                      {p.etiqueta}
                    </label>
                  ))}
                </div>
                <Button
                  size="xs"
                  className="h-8 w-full gap-1 text-xs font-bold"
                  disabled={descargando || !hayParametros}
                  onClick={() => void descargar()}
                >
                  <Download className="h-3 w-3" aria-hidden="true" />
                  {descargando ? "Generando..." : "Descargar PDF"}
                </Button>
              </PopoverContent>
            </Popover>
          </div>
        </div>

        <div className="space-y-4 p-4">
          <section
            aria-label="Cupo disponible"
            className={cn(
              "rounded-xl border p-4",
              excedido || sinCupo
                ? "border-estado-danger-border bg-estado-danger-bg"
                : "border-slate-200 bg-slate-50",
            )}
          >
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-slate-600">Cupo disponible</p>
                <p
                  className={cn(
                    "num mt-0.5 text-2xl font-bold",
                    excedido || sinCupo ? "text-estado-danger-fg" : "text-slate-900",
                  )}
                >
                  {money(disponible)}
                </p>
              </div>
              <p className="text-xs text-slate-600">
                {sinCupo ? (
                  "No tiene cupo asignado"
                ) : (
                  <>
                    <span className="num font-bold">{Math.round(usadoPct)}%</span> del cupo de{" "}
                    <span className="num">{money(cupoTotal)}</span> en uso
                  </>
                )}
              </p>
            </div>
            {!sinCupo && (
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-white" aria-hidden="true">
                <div
                  className={cn("h-full", excedido ? "bg-red-600" : "bg-blue-800")}
                  style={{ width: `${Math.min(100, usadoPct)}%` }}
                />
              </div>
            )}
          </section>

          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {cifras.map((k) => (
              <div key={k.label} className="rounded-xl border border-slate-200 p-3">
                <dt className="text-xs font-semibold text-slate-600">{k.label}</dt>
                <dd
                  className={cn(
                    "num mt-1 text-lg font-bold",
                    k.alerta ? "text-estado-danger-fg" : "text-slate-900",
                  )}
                >
                  {k.value}
                </dd>
                {k.detalle && <dd className="text-xs text-slate-500">{k.detalle}</dd>}
              </div>
            ))}
          </dl>

          <div>
            <h3 className="mb-2 text-sm font-bold text-slate-900">
              Documentos abiertos ({cupo.documentos?.length ?? 0})
            </h3>
            {(cupo.documentos?.length ?? 0) === 0 ? (
              <p className="rounded-md border border-slate-200 bg-slate-50 py-6 text-center text-xs text-slate-500">
                Este cliente no tiene documentos abiertos en cartera.
              </p>
            ) : (
              <TablaDocumentosCartera
                documentos={cupo.documentos ?? []}
                className="max-h-96"
                onVerDetalle={setDocumentoAbierto}
              />
            )}
          </div>
        </div>
      </div>
      <DetalleFacturaDialog
        clienteRowId={clienteRowId}
        documento={documentoAbierto}
        onCerrar={() => setDocumentoAbierto(null)}
      />
    </div>
  );
}
