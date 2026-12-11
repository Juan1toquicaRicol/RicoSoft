import { useMemo } from "react";
import type { OrdenCompraIntl } from "@/hooks/use-importaciones";
import { money } from "@/lib/data";
import { cn } from "@/lib/utils";
import { construirHistorialImportacion, type HechoImportacion } from "./historial-importacion";
import {
  costoTotalImportacion,
  datosEmbarque,
  indicadoresImportacion,
  puntosDeRevision,
} from "./resumen-importacion";
import { derivarSituacionEmbarque } from "./seguimiento-derivado";

const fecha = (iso: string) =>
  new Date(iso).toLocaleDateString("es-CO", { day: "2-digit", month: "short", year: "numeric" });

const ESTILO_NIVEL: Record<string, string> = {
  problema: "border-estado-danger-border bg-estado-danger-bg text-estado-danger-fg",
  alerta: "border-estado-warning-border bg-estado-warning-bg text-estado-warning-fg",
};

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h4 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">{titulo}</h4>
      {children}
    </section>
  );
}

/** Vista ejecutiva de la importación: dónde está, cifras clave, últimos movimientos y lo detectado. */
export function ResumenEjecutivoImportacion({
  orden,
  ahora = new Date(),
}: {
  orden: OrdenCompraIntl;
  ahora?: Date;
}) {
  const indicadores = useMemo(() => indicadoresImportacion(orden, ahora), [orden, ahora]);
  const problemas: HechoImportacion[] = useMemo(
    () =>
      construirHistorialImportacion(orden, ahora)
        .filter((h) => h.nivel === "problema" || h.nivel === "alerta")
        .reverse(),
    [orden, ahora],
  );
  const revision = useMemo(() => puntosDeRevision(orden), [orden]);
  const costo = useMemo(() => costoTotalImportacion(orden), [orden]);
  const movimientos = orden.historial.slice(0, 8);

  return (
    <div className="space-y-4">
      {(orden.lotes.length > 0 || costo) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {orden.lotes.map((l) => {
            const s = derivarSituacionEmbarque(l, ahora);
            return (
              <Seccion key={l.id} titulo={`Dónde está · BL ${l.blAwb}`}>
                <p className="text-lg font-bold leading-tight text-slate-900">{s.estado}</p>
                <p className="mt-0.5 text-sm font-semibold text-slate-700">{s.ubicacion}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {[
                    l.naviera,
                    l.buque?.nombre,
                    l.puertoOrigen && l.puertoDestino
                      ? `${l.puertoOrigen} → ${l.puertoDestino}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {s.detalle.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {s.detalle.map((d) => (
                      <li key={d} className="text-sm text-slate-600">
                        {d}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-3 space-y-4 border-t border-slate-100 pt-3">
                  {datosEmbarque(l, orden, ahora).map((g) => (
                    <div key={g.titulo}>
                      <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                        {g.titulo}
                      </p>
                      <dl className="divide-y divide-slate-100">
                        {g.filas.map((f) => (
                          <div
                            key={f.etiqueta}
                            className="grid grid-cols-[9.5rem_1fr] items-baseline gap-3 py-1.5"
                          >
                            <dt className="text-xs font-semibold text-slate-500">{f.etiqueta}</dt>
                            <dd className="min-w-0 text-sm">
                              <span className="font-semibold tabular-nums text-slate-900">
                                {f.valor}
                              </span>
                              {f.lista && (
                                <span className="mt-1 flex flex-wrap gap-1.5">
                                  {f.lista.map((c) => (
                                    <span
                                      key={c}
                                      className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-xs text-slate-700"
                                    >
                                      {c}
                                    </span>
                                  ))}
                                </span>
                              )}
                              {f.detalle && (
                                <span className="block text-xs text-slate-500">{f.detalle}</span>
                              )}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ))}
                </div>
              </Seccion>
            );
          })}
          {costo && (
            <Seccion titulo="Costo total de la importación">
              <p className="text-3xl font-bold tabular-nums leading-tight text-slate-900">
                {money(costo.total, "COP")}
              </p>
              <p className="text-xs text-slate-500">Documentado a la fecha · COP</p>
              <ul className="mt-3 divide-y divide-slate-100 text-sm">
                {costo.lineas.map((l) => (
                  <li key={l.concepto} className="flex items-baseline justify-between gap-3 py-1.5">
                    <span className="text-slate-700">
                      {l.concepto}
                      {l.detalle && (
                        <span className="ml-1 text-xs text-slate-500">· {l.detalle}</span>
                      )}
                    </span>
                    <span className="font-semibold tabular-nums text-slate-900">
                      {money(l.cop, "COP")}
                    </span>
                  </li>
                ))}
              </ul>
              {costo.notas.map((n) => (
                <p key={n} className="mt-2 text-xs text-estado-warning-fg">
                  {n}
                </p>
              ))}
            </Seccion>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {indicadores.map((i) => (
          <div key={i.etiqueta} className="rounded-lg border border-slate-200 bg-white p-3">
            <p className="text-xs font-semibold text-slate-500">{i.etiqueta}</p>
            <p className="text-2xl font-bold tabular-nums text-slate-900">{i.valor}</p>
            {i.detalle && <p className="mt-0.5 text-xs text-slate-500">{i.detalle}</p>}
          </div>
        ))}
      </div>

      {revision.length > 0 && (
        <Seccion titulo={`Para revisar (${revision.length})`}>
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
            {revision.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Seccion>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Seccion titulo={`Lo detectado (${problemas.length})`}>
          {problemas.length === 0 ? (
            <p className="text-sm text-estado-success-fg">
              Sin retrasos, faltantes ni pagos vencidos registrados.
            </p>
          ) : (
            <ul className="space-y-2">
              {problemas.slice(0, 6).map((h, i) => (
                <li
                  key={i}
                  className={cn("rounded-md border px-3 py-2 text-sm", ESTILO_NIVEL[h.nivel])}
                >
                  <p className="font-semibold">{h.titulo}</p>
                  <p className="text-xs opacity-80">
                    {h.responsable !== "—"
                      ? `${h.responsable}${h.quien ? ` · ${h.quien}` : ""} · `
                      : ""}
                    {h.fecha ? fecha(`${h.fecha.slice(0, 10)}T00:00:00Z`) : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {problemas.length > 6 && (
            <p className="mt-2 text-xs text-slate-500">Hay más en la pestaña Novedades.</p>
          )}
        </Seccion>

        <Seccion titulo="Últimos movimientos">
          {movimientos.length === 0 ? (
            <p className="text-sm text-slate-500">Aún no hay movimientos registrados.</p>
          ) : (
            <ul className="space-y-2">
              {movimientos.map((m, i) => (
                <li key={i} className="flex gap-3 text-sm">
                  <span className="w-24 shrink-0 text-xs font-semibold text-slate-500">
                    {fecha(m.fecha)}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800">{m.accion}</p>
                    <p className="truncate text-xs text-slate-500" title={m.detalle ?? undefined}>
                      {m.origen === "Sistema" ? "Automático" : "Manual"} · {m.actor}
                      {m.detalle ? ` · ${m.detalle}` : ""}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Seccion>
      </div>
    </div>
  );
}
