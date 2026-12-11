import { AlertTriangle, CheckCircle2, Circle, Info } from "lucide-react";
import { useState } from "react";
import type {
  DatosExtraidosDocumento,
  LoteImportacion,
  PagoImportacion,
} from "@/hooks/use-importaciones";
import { money } from "@/lib/data";
import { cn } from "@/lib/utils";
import {
  contenedoresDelEmbarque,
  costosLeidosEmbarque,
  documentosDelEmbarque,
  resumenPagos,
  derivarAlertasEmbarque,
  derivarChecklistEmbarque,
  derivarSituacionEmbarque,
  entregaDetectadaPorIa,
  ultimoCorreoDelEmbarque,
  fechaHito,
  type NivelAlerta,
} from "./seguimiento-derivado";
import { confirmar } from "@/components/ui/confirmar";

const ESTILO_ALERTA: Record<NivelAlerta, string> = {
  alta: "border-estado-danger-border bg-estado-danger-bg text-estado-danger-fg",
  media: "border-estado-warning-border bg-estado-warning-bg text-estado-warning-fg",
  info: "border-slate-200 bg-slate-50 text-slate-600",
};

const fecha = (iso: string | null | undefined) =>
  iso
    ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("es-CO", { timeZone: "UTC" })
    : "—";

/**
 * Resumen de un embarque: fechas reales frente a las estimadas, alertas derivadas
 * y qué documentos tiene. Solo interpreta datos ya cargados (hitos, expediente,
 * documentos y tracking); no escribe nada.
 */
export function ResumenEmbarque({
  lote,
  documentos = [],
  pagos = [],
  ahora = new Date(),
  puedeRecibir = false,
  onConfirmarRecepcion,
}: {
  lote: LoteImportacion;
  /** Documentos adjuntados a la orden desde correo (con los datos leídos). */
  documentos?: Array<{
    nombreOriginal: string;
    origenFecha?: string | null;
    datosExtraidos?: DatosExtraidosDocumento | null;
  }>;
  pagos?: PagoImportacion[];
  ahora?: Date;
  /** Confirmar la recepción exige importaciones.recibir. */
  puedeRecibir?: boolean;
  onConfirmarRecepcion?: (loteId: string, fecha: string) => Promise<void>;
}) {
  const docsLote = documentosDelEmbarque(lote, documentos);
  const costos = costosLeidosEmbarque(docsLote);
  const contenedores = contenedoresDelEmbarque(lote, docsLote);
  const pagosPorMoneda = resumenPagos(pagos);
  const alertas = derivarAlertasEmbarque(lote, ahora);
  const checklist = derivarChecklistEmbarque(lote);
  const situacion = derivarSituacionEmbarque(lote, ahora);
  const ultimoCorreo = ultimoCorreoDelEmbarque(docsLote);
  const entrega = entregaDetectadaPorIa(lote, documentos);
  const [confirmando, setConfirmando] = useState(false);
  const embarqueReal = fechaHito(lote, "EMBARQUE_REAL");
  const llegadaReal = fechaHito(lote, "LLEGADA_PUERTO");

  const filas: Array<[string, string]> = [
    ["Embarque real", fecha(embarqueReal ?? undefined)],
    ["ETA oficial", fecha(lote.fechaLlegadaEstimada)],
    ["ETA tracking", fecha(lote.tracking?.etaActual)],
    ["Llegada a puerto real", fecha(llegadaReal ?? undefined)],
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Seccion titulo="Estado y ubicación">
          <p className="text-lg font-bold leading-tight text-slate-900">{situacion.estado}</p>
          <p className="mt-0.5 text-sm font-semibold text-slate-700">{situacion.ubicacion}</p>
          {situacion.detalle.length > 0 && (
            <ul className="mt-2 space-y-1">
              {situacion.detalle.map((d) => (
                <li key={d} className="text-sm text-slate-600">
                  {d}
                </li>
              ))}
            </ul>
          )}
          {situacion.respaldo && (
            <p className="mt-2 text-xs text-slate-500">
              Según hito del {fecha(situacion.respaldo.fecha)} · {situacion.respaldo.origen}
            </p>
          )}
          {situacion.respaldo?.fuente && (
            <p className="text-xs text-slate-500">Fuente: {situacion.respaldo.fuente}</p>
          )}
          {entrega && (
            <div
              className="mt-3 rounded-md border border-estado-warning-border bg-estado-warning-bg p-3 text-xs text-estado-warning-fg"
              data-testid="entrega-detectada"
            >
              <p className="font-semibold">
                Entrega en planta detectada el {fecha(entrega.fecha)} en «{entrega.documento}»
              </p>
              <p className="mt-0.5">
                Leída por IA (confianza {entrega.confianza}). Aún NO es una recepción: falta
                confirmarla.
              </p>
              {puedeRecibir && onConfirmarRecepcion ? (
                <button
                  type="button"
                  disabled={confirmando}
                  className="mt-2 rounded bg-blue-600 px-3 py-1 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  onClick={async () => {
                    if (
                      !(await confirmar({
                        titulo: `¿Confirmar la recepción en planta del ${entrega.fecha}?`,
                        descripcion: "Se generará el costeo provisional del embarque.",
                        accion: "Confirmar recepción",
                      }))
                    ) {
                      return;
                    }
                    setConfirmando(true);
                    try {
                      await onConfirmarRecepcion(lote.id, entrega.fecha);
                    } finally {
                      setConfirmando(false);
                    }
                  }}
                >
                  Confirmar recepción
                </button>
              ) : (
                <p className="mt-1 italic">
                  La confirma una persona con permiso de recepción en planta.
                </p>
              )}
            </div>
          )}
          {ultimoCorreo && (
            <p className="text-xs text-slate-500">
              Último correo con documentos del embarque: {fecha(ultimoCorreo.fecha)} ·{" "}
              {ultimoCorreo.clasificacion}
            </p>
          )}
        </Seccion>

        <Seccion titulo="Fechas">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
            {filas.map(([etiqueta, valor]) => (
              <div key={etiqueta}>
                <dt className="text-xs font-semibold text-slate-500">{etiqueta}</dt>
                <dd
                  className={cn(
                    "text-base font-bold",
                    valor === "—" ? "text-slate-300" : "text-slate-900",
                  )}
                >
                  {valor}
                </dd>
              </div>
            ))}
          </dl>
        </Seccion>
      </div>

      {alertas.length > 0 && (
        <ul className="space-y-2">
          {alertas.map((a, i) => {
            const Icon = a.nivel === "info" ? Info : AlertTriangle;
            return (
              <li
                key={i}
                className={cn(
                  "flex items-start gap-2 rounded-md border px-3 py-2 text-sm",
                  ESTILO_ALERTA[a.nivel],
                )}
              >
                <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{a.texto}</span>
              </li>
            );
          })}
        </ul>
      )}

      {contenedores.length > 0 && (
        <Seccion titulo={`Contenedores (${contenedores.length})`}>
          <ul className="flex flex-wrap gap-2">
            {contenedores.map((c) => (
              <li
                key={c.numero}
                className={cn(
                  "rounded-md border px-2.5 py-1 text-sm font-semibold",
                  c.registrado
                    ? "border-slate-300 bg-slate-50 text-slate-800"
                    : "border-dashed border-estado-warning-border bg-estado-warning-bg text-estado-warning-fg",
                )}
                title={
                  c.registrado
                    ? "Registrado en el embarque"
                    : "Leído de un documento; aún no está registrado en el embarque"
                }
              >
                {c.numero}
                {c.ultimoEvento ? ` · ${c.ultimoEvento}` : ""}
                {!c.registrado && " · sin registrar"}
              </li>
            ))}
          </ul>
        </Seccion>
      )}

      {(costos.length > 0 || pagosPorMoneda.length > 0) && (
        <Seccion titulo="Costos leídos de los documentos">
          {costos.length === 0 ? (
            <p className="text-sm text-slate-500">Ningún documento trae costos todavía.</p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-slate-200">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-left font-bold">Concepto</th>
                    <th className="px-3 py-2 text-left font-bold">Documento</th>
                    <th className="px-3 py-2 text-right font-bold">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {costos.map((c, i) => (
                    <tr key={i}>
                      <td className="px-3 py-2 font-semibold text-slate-800">{c.concepto}</td>
                      <td
                        className="max-w-[16rem] truncate px-3 py-2 text-xs text-slate-500"
                        title={c.documento}
                      >
                        {c.documento}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-bold tabular-nums text-slate-900">
                        <span className="mr-1 text-xs font-semibold text-slate-500">
                          {c.moneda}
                        </span>
                        {c.valor}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {pagosPorMoneda.length > 0 && (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {pagosPorMoneda.map((p) => (
                <div
                  key={p.moneda}
                  className="flex items-center justify-between gap-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2"
                >
                  <div>
                    <p className="text-xs font-semibold text-slate-500">Pagado ({p.moneda})</p>
                    <p className="text-base font-bold text-estado-success-fg">
                      {money(p.pagado, p.moneda)}
                    </p>
                  </div>
                  {p.pendiente > 0 && (
                    <div className="text-right">
                      <p className="text-xs font-semibold text-slate-500">Pendiente</p>
                      <p className="text-base font-bold text-estado-warning-fg">
                        {money(p.pendiente, p.moneda)}
                      </p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Seccion>
      )}

      <Seccion titulo="Documentos del embarque">
        <ul className="grid gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
          {checklist.map((c) => (
            <li
              key={c.etiqueta}
              className={cn(
                "flex items-center gap-2 text-sm font-semibold",
                c.presente ? "text-estado-success-fg" : "text-slate-500",
              )}
            >
              {c.presente ? (
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Circle className="h-4 w-4" aria-hidden="true" />
              )}
              {c.etiqueta}
            </li>
          ))}
        </ul>
      </Seccion>
    </div>
  );
}

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h4 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">{titulo}</h4>
      {children}
    </section>
  );
}
