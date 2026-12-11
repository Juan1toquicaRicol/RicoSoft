import { useState } from "react";
import { AlertTriangle, CheckCircle2, Download, FileDown, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { conciliacionApi, type ArchivoSiesa as Archivo } from "@/hooks/use-conciliacion-extractos";
import { money } from "@/lib/data";
import { formatFecha } from "./utilidades";

function descargar(archivo: Archivo) {
  const url = URL.createObjectURL(new Blob([archivo.contenido], { type: "text/plain" }));
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = archivo.nombreArchivo;
  enlace.click();
  URL.revokeObjectURL(url);
}

const PASOS = ["Descarga el archivo", "Impórtalo y apruébalo en Siesa", "Usa «Traer de SIESA»"];

/** Un recibo de caja por cada transferencia lista, en un solo archivo para importar. */
export function ArchivoSiesa({ onEnviado }: { onEnviado: () => void }) {
  const [archivo, setArchivo] = useState<Archivo | null>(null);
  const [generando, setGenerando] = useState(false);
  const [enviando, setEnviando] = useState(false);

  // Primero se marcan y después se descarga: si falla el marcado no sale un
  // archivo que podría importarse dos veces.
  const descargarYMarcar = async (a: Archivo) => {
    setEnviando(true);
    try {
      await conciliacionApi.marcarEnviadas(a.aplicacionIds);
      descargar(a);
      toast.success("Archivo descargado. Sus pagos quedaron como enviados a Siesa.");
      onEnviado();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No fue posible descargar el archivo.");
    } finally {
      setEnviando(false);
    }
  };

  const generar = async () => {
    setGenerando(true);
    try {
      setArchivo(await conciliacionApi.generarArchivoSiesa());
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No fue posible generar el archivo.");
    } finally {
      setGenerando(false);
    }
  };

  return (
    <section
      aria-label="Archivo para Siesa"
      className="m-4 overflow-hidden rounded-xl border border-blue-800 bg-white shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Recibos de caja para Siesa</h3>
          <ol className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
            {PASOS.map((paso, i) => (
              <li key={paso} className="flex items-center gap-1.5">
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-blue-800 text-[10px] font-bold text-white">
                  {i + 1}
                </span>
                {paso}
              </li>
            ))}
          </ol>
        </div>
        <Button className="h-10 gap-2 text-xs" disabled={generando} onClick={() => void generar()}>
          {generando ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <FileDown className="h-4 w-4" aria-hidden="true" />
          )}
          {generando ? "Consultando Siesa…" : "Generar archivo"}
        </Button>
      </div>

      {archivo && (
        <div className="space-y-3 border-t border-slate-200 bg-slate-50/60 p-4" role="status">
          {archivo.recibos.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="flex items-center gap-2 text-sm font-bold text-estado-success-fg">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  {archivo.recibos.length} recibo(s) por {money(archivo.total)}
                </p>
                <Button
                  className="h-10 gap-2 text-xs"
                  disabled={enviando}
                  onClick={() => void descargarYMarcar(archivo)}
                >
                  {enviando ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="h-4 w-4" aria-hidden="true" />
                  )}
                  Descargar {archivo.nombreArchivo}
                </Button>
              </div>
              <ul className="max-h-72 divide-y divide-slate-100 overflow-auto rounded-lg border border-slate-200 bg-white">
                {archivo.recibos.map((r) => (
                  <li
                    key={r.movimientoId}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <span>
                      <span className="block font-semibold text-slate-900">{r.cliente}</span>
                      <span className="text-slate-500">
                        {formatFecha(r.fecha)} · {r.facturas.map((f) => f.numero).join(", ")}
                      </span>
                    </span>
                    <span className="num text-sm font-bold text-slate-900">{money(r.valor)}</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-slate-500">
                Los recibos entran a Siesa en elaboración: revísalos y apruébalos allá.
              </p>
            </>
          )}

          {archivo.omitidas.length > 0 && (
            <div className="rounded-lg border border-estado-warning-border bg-estado-warning-bg p-3 text-xs text-estado-warning-fg">
              <p className="flex items-center gap-2 font-bold">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                {archivo.omitidas.length} pago(s) no van en el archivo
              </p>
              <ul className="mt-2 space-y-1.5">
                {archivo.omitidas.map((o) => (
                  <li key={o.movimientoId}>
                    <strong>
                      {formatFecha(o.fecha)} · {money(o.valor)}
                    </strong>{" "}
                    — {o.motivo}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
