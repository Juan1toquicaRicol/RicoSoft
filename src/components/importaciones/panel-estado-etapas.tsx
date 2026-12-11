import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { fetchAuth } from "@/lib/session";
import { lineasActualizacion, type ActualizacionesOrden } from "./resumen-actualizacion";

interface EventoFuente {
  fecha: string | null;
  texto: string;
}

interface ResultadoFuente {
  clave: "tracking" | "documentos" | "agecoldex";
  nombre: string;
  estado: "OK" | "NO_CONFIGURADA" | "ERROR";
  motivo: string | null;
  eventos: EventoFuente[];
}

interface RespuestaEstadoEtapasOrden {
  consultadoEn: string;
  lotes: Array<{
    loteId: string;
    blAwb: string;
    contenedor: string | null;
    fuentes: ResultadoFuente[];
  }>;
  agecoldexCandidatas?: Array<{
    blAwb: string;
    pedido: string;
    proveedor: string;
    etapa: string;
    eta: string | null;
  }>;
}

interface CorreoVisible {
  id: string;
  fecha: string;
  remitente: string;
  asunto: string;
  adjuntos: number;
}

interface ContextoDocumentacion {
  responsable: { nombre: string; email: string } | null;
  correosVinculados: number;
  correos: CorreoVisible[] | null;
  busquedaGeneralDisponible: boolean;
  sinVincular: { total: number; correos: CorreoVisible[] | null };
}

function ListaCorreos({ correos }: { correos: CorreoVisible[] }) {
  return (
    <ul className="space-y-1">
      {correos.map((c) => (
        <li key={c.id} className="rounded border border-slate-200 p-2 text-xs">
          <p className="truncate font-semibold">{c.asunto || "(sin asunto)"}</p>
          <p className="truncate text-slate-500">
            {new Date(c.fecha).toLocaleDateString("es-CO")} · {c.remitente} · {c.adjuntos}{" "}
            adjunto(s)
          </p>
        </li>
      ))}
    </ul>
  );
}

interface MensajeBuscado {
  fecha: string;
  remitente: string;
  asunto: string;
  adjuntos: number;
  concuerda: boolean;
}

interface PropuestaEmbarque {
  datos: {
    blAwb: string | null;
    contenedor: string | null;
    naviera: string | null;
    puertoOrigen: string | null;
    puertoDestino: string | null;
    fechaEmbarque: string | null;
    fechaLlegadaEstimada: string | null;
  };
  evidencias: Record<string, string | null>;
  faltantes: string[];
  conflictos: Array<{ campo: string; valores: string[]; motivo: string }>;
}

interface CandidatoEmbarque {
  fecha: string;
  remitente: string;
  asunto: string;
  propuesta: PropuestaEmbarque;
}

interface ResultadoDocumentacion {
  propuestaEmbarque: PropuestaEmbarque | null;
  candidatosEmbarque: CandidatoEmbarque[];
  correosRevisados: number;
  busquedaGeneral: {
    realizada: boolean;
    motivo: string | null;
    mensajes: MensajeBuscado[];
  };
  aplicados: Array<{
    loteId: string;
    blAwb: string;
    campo: string;
    valor: string;
    evidencia: string | null;
  }>;
  revision: Array<{ campo: string; valores: string[]; motivo: string }>;
  informativos: Array<{ campo: string; valores: string[] }>;
  sinEmbarque: boolean;
  /** Documentos de los correos que pertenecen a la importación. */
  documentos?: {
    adjuntados: Array<{
      id: string;
      nombre: string;
      clasificacion: string;
      datos: Record<string, string>;
      legible: boolean;
    }>;
    yaExistian: string[];
    omitidos: Array<{ nombre: string; asunto: string; remitente: string; motivo: string }>;
    distribucion?: {
      movimientos: Array<{ documento: string; destino: string }>;
      estados: string[];
      pendientes: Array<{ documento: string; motivo: string }>;
    };
  };
  estadosActualizados?: boolean;
}

const ETIQUETA_ESTADO: Record<ResultadoFuente["estado"], string> = {
  OK: "Consultada",
  NO_CONFIGURADA: "No configurada",
  ERROR: "Error",
};

const ETIQUETA_CAMPO: Record<string, string> = {
  contenedor: "Contenedor",
  naviera: "Naviera",
  bl: "BL/AWB",
  eta: "ETA",
  etd: "ETD",
  puertoOrigen: "Puerto de origen",
  puertoDestino: "Puerto de destino",
};
const etiquetaCampo = (campo: string) => ETIQUETA_CAMPO[campo] ?? campo;

const CAMPOS_FORM: Array<{
  clave: keyof PropuestaEmbarque["datos"];
  etiqueta: string;
  obligatorio?: boolean;
  tipo?: "date";
}> = [
  { clave: "blAwb", etiqueta: "BL/AWB", obligatorio: true },
  { clave: "puertoOrigen", etiqueta: "Puerto de origen", obligatorio: true },
  { clave: "puertoDestino", etiqueta: "Puerto de destino", obligatorio: true },
  { clave: "contenedor", etiqueta: "Contenedor" },
  { clave: "naviera", etiqueta: "Naviera" },
  { clave: "fechaEmbarque", etiqueta: "Fecha de embarque (ETD)", tipo: "date" },
  { clave: "fechaLlegadaEstimada", etiqueta: "Llegada estimada (ETA)", tipo: "date" },
];

/**
 * Crea el primer embarque de la orden con los datos propuestos desde los correos
 * (editables). Usa el endpoint existente de creación de embarques: una persona
 * confirma; nada se crea solo. Si la orden está en Borrador, pasa a Confirmada
 * (comportamiento ya existente al registrar un embarque).
 */
function FormularioEmbarque({
  ordenId,
  propuesta,
  onCreado,
}: {
  ordenId: string;
  propuesta: PropuestaEmbarque | null;
  onCreado: () => void;
}) {
  const [valores, setValores] = useState<Record<string, string>>(() =>
    Object.fromEntries(CAMPOS_FORM.map((c) => [c.clave, propuesta?.datos[c.clave] ?? ""])),
  );
  const [guardando, setGuardando] = useState(false);

  const faltan = CAMPOS_FORM.filter((c) => c.obligatorio && !valores[c.clave]?.trim());

  const crear = async () => {
    if (faltan.length > 0) {
      toast.error(`Completa: ${faltan.map((c) => c.etiqueta).join(", ")}.`);
      return;
    }
    setGuardando(true);
    try {
      const cuerpo = Object.fromEntries(
        Object.entries(valores)
          .map(([k, v]) => [k, v.trim()])
          .filter(([, v]) => v !== ""),
      );
      await fetchAuth(`/importaciones/${ordenId}/lotes`, {
        method: "POST",
        body: JSON.stringify(cuerpo),
      });
      toast.success("Embarque creado.");
      onCreado();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo crear el embarque.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="space-y-3 rounded-md border border-slate-200 p-3">
      <p className="font-bold">Esta orden aún no tiene embarques</p>
      <p className="text-slate-600">
        {propuesta && Object.values(propuesta.datos).some(Boolean)
          ? "Estos datos salen de los correos encontrados. Revísalos, corrígelos si hace falta y crea el embarque para poder hacer el seguimiento."
          : "No se encontraron datos en los correos. Puedes crear el embarque a mano para poder hacer el seguimiento."}{" "}
        Si la orden está en Borrador, al crearlo pasa a Confirmada.
      </p>
      {propuesta?.conflictos.map((c) => (
        <p key={c.campo} className="rounded bg-estado-warning-bg p-1.5 text-estado-warning-fg">
          En revisión · <b>{c.campo}</b>: {c.valores.join(" / ")} — {c.motivo}
        </p>
      ))}
      <div className="grid gap-2 sm:grid-cols-2">
        {CAMPOS_FORM.map((c) => (
          <label key={c.clave} className="space-y-0.5">
            <span className="text-xs font-semibold text-slate-600">
              {c.etiqueta}
              {c.obligatorio && " *"}
            </span>
            <Input
              type={c.tipo ?? "text"}
              className="h-8 text-xs"
              value={valores[c.clave]}
              onChange={(e) => setValores({ ...valores, [c.clave]: e.target.value })}
            />
            {propuesta?.evidencias[c.clave] && (
              <span className="block truncate text-xs text-slate-500">
                “{propuesta.evidencias[c.clave]}”
              </span>
            )}
          </label>
        ))}
      </div>
      <Button size="sm" disabled={guardando} onClick={() => void crear()}>
        {guardando ? "Creando..." : "Crear embarque"}
      </Button>
    </div>
  );
}

type Fase = "cerrado" | "cargando" | "confirmar" | "resultado";

/**
 * Botón "Consultar estado" del resumen de la orden.
 *
 * Primera interacción (cuando algún embarque aún no tiene contenedor): se
 * confirma el correo del responsable y se busca la documentación en los correos
 * ya vinculados a la orden por la Bandeja; lo que concuerda se aplica al
 * embarque y lo que no queda en revisión. Después (o si ya hay datos) se
 * consulta EN VIVO el tracking y los documentos. No escribe en Siesa.
 */
export function BotonConsultarEstado({
  ordenId,
  onCambio,
}: {
  ordenId: string;
  /** Ya no condiciona la búsqueda de correos; se conserva por compatibilidad con quien lo pasa. */
  lotes?: Array<{ contenedor: string | null }>;
  onCambio?: () => void;
}) {
  const [fase, setFase] = useState<Fase>("cerrado");
  const [contexto, setContexto] = useState<ContextoDocumentacion | null>(null);
  const [documentacion, setDocumentacion] = useState<ResultadoDocumentacion | null>(null);
  const [respuesta, setRespuesta] = useState<RespuestaEstadoEtapasOrden | null>(null);
  const [trabajando, setTrabajando] = useState(false);
  const [actualizaciones, setActualizaciones] = useState<ActualizacionesOrden | null>(null);
  const [candidatoElegido, setCandidatoElegido] = useState<number | null>(null);

  const consultarTracking = async () => {
    setFase("cargando");
    // Refresco de la orden (IA + tracking marítimo): siempre, también con "Omitir y continuar".
    // Si falla, la consulta en vivo continúa igual.
    setActualizaciones(null);
    try {
      setActualizaciones(
        (await fetchAuth(`/importaciones/${ordenId}/refrescar-datos`, {
          method: "POST",
        })) as ActualizacionesOrden,
      );
    } catch {
      setActualizaciones(null);
    }
    onCambio?.();
    try {
      setRespuesta(
        (await fetchAuth(`/importaciones/${ordenId}/estado-etapas`)) as RespuestaEstadoEtapasOrden,
      );
      setFase("resultado");
    } catch (error) {
      setFase("cerrado");
      toast.error(error instanceof Error ? error.message : "No se pudo consultar el estado.");
    }
  };

  const iniciar = async () => {
    setDocumentacion(null);
    setCandidatoElegido(null);
    setRespuesta(null);
    // Siempre se revisan los correos: además de completar datos del embarque, los
    // documentos de los correos se adjuntan a la importación.
    setFase("cargando");
    try {
      setContexto(
        (await fetchAuth(
          `/importaciones/${ordenId}/documentacion-correo`,
        )) as ContextoDocumentacion,
      );
      setFase("confirmar");
    } catch {
      // Si no se puede leer el contexto, igual se consulta el tracking.
      await consultarTracking();
    }
  };

  const confirmarYBuscar = async () => {
    if (!contexto?.responsable) return;
    setTrabajando(true);
    try {
      const r = (await fetchAuth(`/importaciones/${ordenId}/documentacion-correo`, {
        method: "POST",
        body: JSON.stringify({ correoResponsable: contexto.responsable.email }),
      })) as ResultadoDocumentacion;
      setDocumentacion(r);
      if (
        r.aplicados.length > 0 ||
        r.estadosActualizados ||
        (r.documentos?.adjuntados.length ?? 0) > 0 ||
        (r.documentos?.distribucion?.movimientos.length ?? 0) > 0
      )
        onCambio?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo buscar la documentación.");
    } finally {
      setTrabajando(false);
    }
    await consultarTracking();
  };

  return (
    <>
      <Button
        size="xs"
        variant="outline"
        disabled={fase === "cargando"}
        onClick={() => void iniciar()}
      >
        {fase === "cargando" ? "Consultando..." : "Consultar estado"}
      </Button>

      <Dialog open={fase !== "cerrado"} onOpenChange={(abierto) => !abierto && setFase("cerrado")}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Estado de la importación</DialogTitle>
            <DialogDescription>
              Documentación de los correos de la orden y consulta en vivo de tracking y documentos.
            </DialogDescription>
          </DialogHeader>

          {fase === "cargando" && <p className="text-sm text-slate-500">Consultando…</p>}

          {fase === "confirmar" && contexto && (
            <div className="space-y-3 text-sm">
              {contexto.responsable ? (
                <>
                  <p>
                    Para buscar la documentación con la que se podrá hacer el seguimiento, confirma
                    el correo del responsable de la importación:
                  </p>
                  <p className="rounded-md border border-slate-200 p-3 font-semibold">
                    {contexto.responsable.nombre}{" "}
                    <span className="font-normal text-slate-600">
                      · {contexto.responsable.email}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {contexto.busquedaGeneralDisponible
                      ? "Se buscará en todo el buzón (sin limitarse a etiquetas) los correos que mencionen esta orden, su BL, booking o contenedor, además de los que la Bandeja ya vinculó. "
                      : "Este correo no es un buzón aprobado por Sistemas: solo se revisan los correos que la Bandeja ya vinculó a esta orden. "}
                    Lo que concuerde con la orden se aplica al embarque; lo demás queda en revisión.
                  </p>
                  <div className="space-y-1">
                    <p className="text-xs font-bold">
                      Correos vinculados a esta orden ({contexto.correosVinculados})
                    </p>
                    {contexto.correos && contexto.correos.length > 0 ? (
                      <ListaCorreos correos={contexto.correos} />
                    ) : contexto.correosVinculados === 0 ? (
                      <p className="text-xs text-estado-warning-fg">
                        Ningún correo de este responsable está vinculado a la orden, por eso no hay
                        documentación para revisar.
                      </p>
                    ) : (
                      <p className="text-xs text-slate-500">
                        No tienes permiso para ver el detalle de los correos de la Bandeja.
                      </p>
                    )}
                  </div>
                  {contexto.sinVincular.total > 0 && (
                    <div className="space-y-1">
                      <p className="text-xs font-bold">
                        Correos del responsable sin vincular a ninguna orden (
                        {contexto.sinVincular.total})
                      </p>
                      <p className="text-xs text-slate-500">
                        No se usan para aplicar datos. Vincúlalos a esta orden desde la Bandeja de
                        Importaciones si corresponden.
                      </p>
                      {contexto.sinVincular.correos && (
                        <ListaCorreos correos={contexto.sinVincular.correos} />
                      )}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-slate-600">
                  La orden no tiene un responsable con correo. Asígnalo en la orden para buscar su
                  documentación.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {contexto.responsable && (
                  <Button size="sm" disabled={trabajando} onClick={() => void confirmarYBuscar()}>
                    {trabajando ? "Buscando..." : "Confirmar y buscar documentación"}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={trabajando}
                  onClick={() => void consultarTracking()}
                >
                  Omitir y continuar
                </Button>
              </div>
            </div>
          )}

          {fase === "resultado" && (
            <div className="space-y-4 text-xs">
              {actualizaciones && (
                <div className="space-y-1 rounded-md border border-estado-success-border bg-estado-success-bg p-3">
                  <p className="font-bold text-estado-success-fg">Se actualizó</p>
                  <ul className="list-disc pl-4 text-estado-success-fg">
                    {lineasActualizacion(actualizaciones).map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                </div>
              )}
              {documentacion && (
                <div className="space-y-2 rounded-md border border-slate-200 p-3">
                  <p className="font-bold">
                    Documentación en correos ({documentacion.correosRevisados} revisados)
                  </p>
                  {documentacion.sinEmbarque && (
                    <p className="text-slate-600">
                      La orden aún no tiene embarques: abajo puedes crear uno con los datos
                      encontrados.
                    </p>
                  )}
                  {documentacion.busquedaGeneral.realizada ? (
                    <div className="space-y-1">
                      <p className="text-slate-600">
                        Búsqueda en todo el buzón: {documentacion.busquedaGeneral.mensajes.length}{" "}
                        correo(s) encontrados,{" "}
                        {documentacion.busquedaGeneral.mensajes.filter((m) => m.concuerda).length}{" "}
                        concuerdan con la orden.
                      </p>
                      {documentacion.busquedaGeneral.mensajes.length > 0 && (
                        <ul className="space-y-0.5">
                          {documentacion.busquedaGeneral.mensajes.map((m, i) => (
                            <li
                              key={`${m.fecha}-${i}`}
                              className={m.concuerda ? "text-slate-700" : "text-slate-500"}
                            >
                              {new Date(m.fecha).toLocaleDateString("es-CO")} ·{" "}
                              {m.asunto || "(detalle oculto)"} · {m.adjuntos} adjunto(s) ·{" "}
                              {m.concuerda ? "concuerda" : "no concuerda, descartado"}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : (
                    documentacion.busquedaGeneral.motivo && (
                      <p className="text-slate-500">{documentacion.busquedaGeneral.motivo}</p>
                    )
                  )}
                  {documentacion.aplicados.map((a) => (
                    <p
                      key={`${a.loteId}-${a.campo}`}
                      className="rounded bg-estado-success-bg p-1.5"
                    >
                      Aplicado en BL {a.blAwb}: <b>{etiquetaCampo(a.campo)}</b> {a.valor}
                      {a.evidencia && <span className="text-slate-500"> — “{a.evidencia}”</span>}
                    </p>
                  ))}
                  {documentacion.revision.map((r, i) => (
                    <p
                      key={`${r.campo}-${i}`}
                      className="rounded bg-estado-warning-bg p-1.5 text-estado-warning-fg"
                    >
                      En revisión · <b>{etiquetaCampo(r.campo)}</b>
                      {r.valores.length > 0 && `: ${r.valores.join(" / ")}`} — {r.motivo}
                    </p>
                  ))}
                  {documentacion.documentos &&
                    (documentacion.documentos.adjuntados.length > 0 ||
                      documentacion.documentos.yaExistian.length > 0 ||
                      documentacion.documentos.omitidos.length > 0) && (
                      <div className="space-y-1 rounded bg-slate-50 p-2">
                        <p className="font-bold">Documentos de los correos</p>
                        {documentacion.documentos.adjuntados.map((d) => (
                          <div key={d.id} className="rounded bg-estado-success-bg p-1.5">
                            <p>
                              Adjuntado a la importación: <b>{d.nombre}</b> · {d.clasificacion}
                              {!d.legible && d.clasificacion !== "Imagen de correo" && (
                                <span className="text-estado-warning-fg">
                                  {" "}
                                  — PDF sin texto legible (escaneado); se guardó sin leer sus datos
                                </span>
                              )}
                            </p>
                            {Object.keys(d.datos).length > 0 && (
                              <p className="text-slate-600">
                                {Object.entries(d.datos)
                                  .map(([k, v]) => `${k}: ${v}`)
                                  .join(" · ")}
                              </p>
                            )}
                          </div>
                        ))}
                        {documentacion.documentos.distribucion?.movimientos.map((mv, i) => (
                          <p key={`mv-${i}`} className="rounded bg-estado-success-bg p-1.5">
                            Archivado: <b>{mv.documento}</b> → {mv.destino}
                          </p>
                        ))}
                        {documentacion.documentos.distribucion?.estados.map((e, i) => (
                          <p key={`es-${i}`} className="rounded bg-sky-50 p-1.5 text-sky-900">
                            Estado actualizado desde documento · {e}
                          </p>
                        ))}
                        {documentacion.documentos.distribucion?.pendientes.map((pd, i) => (
                          <p key={`pd-${i}`} className="text-slate-500">
                            Sin archivar · {pd.documento}: {pd.motivo}
                          </p>
                        ))}
                        {documentacion.documentos.yaExistian.length > 0 && (
                          <p className="text-slate-600">
                            Ya estaban en la importación:{" "}
                            {documentacion.documentos.yaExistian.join(", ")}
                          </p>
                        )}
                        {documentacion.documentos.omitidos.map((o, i) => (
                          <p key={`${o.nombre}-${i}`} className="text-slate-500">
                            No adjuntado · {o.nombre}: {o.motivo}
                          </p>
                        ))}
                      </div>
                    )}
                  {documentacion.informativos.map((inf) => (
                    <p key={inf.campo} className="text-slate-600">
                      {etiquetaCampo(inf.campo)} (informativo): {inf.valores.join(" / ")}
                    </p>
                  ))}
                  {!documentacion.sinEmbarque &&
                    documentacion.aplicados.length === 0 &&
                    documentacion.revision.length === 0 &&
                    documentacion.informativos.length === 0 && (
                      <p className="text-slate-500">
                        No se encontraron datos de tracking en los correos de esta orden.
                      </p>
                    )}
                </div>
              )}

              {respuesta && (
                <>
                  <p className="text-xs text-slate-500">
                    Consulta en vivo · {new Date(respuesta.consultadoEn).toLocaleString("es-CO")}
                  </p>
                  {respuesta.lotes.length === 0 && (
                    <>
                      {(documentacion?.candidatosEmbarque.length ?? 0) > 1 && (
                        <div className="space-y-1 rounded-md border border-slate-200 p-3">
                          <p className="font-bold">
                            Embarques posibles encontrados en los correos — elige el de esta orden
                          </p>
                          {documentacion!.candidatosEmbarque.map((c, i) => (
                            <div
                              key={`${c.propuesta.datos.blAwb}-${i}`}
                              className="flex items-center justify-between gap-2"
                            >
                              <span className="min-w-0 truncate">
                                BL {c.propuesta.datos.blAwb}
                                {c.propuesta.datos.fechaLlegadaEstimada &&
                                  ` · ETA ${c.propuesta.datos.fechaLlegadaEstimada}`}{" "}
                                <span className="text-slate-500">
                                  · {new Date(c.fecha).toLocaleDateString("es-CO")} ·{" "}
                                  {c.asunto || "(detalle oculto)"}
                                </span>
                              </span>
                              <Button
                                size="xs"
                                variant={candidatoElegido === i ? "default" : "outline"}
                                onClick={() => setCandidatoElegido(i)}
                              >
                                {candidatoElegido === i ? "Elegido" : "Usar este"}
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}
                      <FormularioEmbarque
                        key={candidatoElegido ?? "base"}
                        ordenId={ordenId}
                        propuesta={
                          candidatoElegido !== null
                            ? (documentacion?.candidatosEmbarque[candidatoElegido]?.propuesta ??
                              null)
                            : (documentacion?.propuestaEmbarque ?? null)
                        }
                        onCreado={() => {
                          onCambio?.();
                          void consultarTracking();
                        }}
                      />
                    </>
                  )}
                  {(respuesta.agecoldexCandidatas?.length ?? 0) > 0 && (
                    <div className="space-y-1 rounded-md border border-estado-warning-border bg-estado-warning-bg p-3">
                      <p className="font-bold">En revisión · reporte de Agecoldex</p>
                      <p className="text-slate-600">
                        Filas del mismo proveedor cuyo BL no coincide con un embarque de esta orden.
                        No se aplican: verifique si alguna corresponde.
                      </p>
                      <ul className="space-y-0.5">
                        {respuesta.agecoldexCandidatas!.map((c) => (
                          <li key={c.blAwb}>
                            BL {c.blAwb} · {c.pedido} · {c.etapa}
                            {c.eta && ` · ETA ${c.eta}`}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {respuesta.lotes.map((lote) => (
                    <div
                      key={lote.loteId}
                      className="space-y-2 rounded-md border border-slate-200 p-3"
                    >
                      <p className="font-bold">
                        BL/AWB {lote.blAwb}
                        {lote.contenedor && ` · Contenedor ${lote.contenedor}`}
                      </p>
                      {lote.fuentes.map((f) => (
                        <div key={f.clave} className="space-y-1">
                          <p className="font-semibold">
                            {f.nombre}{" "}
                            <span className="font-normal text-slate-500">
                              · {ETIQUETA_ESTADO[f.estado]}
                            </span>
                          </p>
                          {f.motivo && <p className="text-slate-600">{f.motivo}</p>}
                          {f.estado === "OK" && f.eventos.length === 0 && (
                            <p className="text-slate-500">La página no mostró eventos.</p>
                          )}
                          {f.eventos.length > 0 && (
                            <ul className="space-y-0.5">
                              {f.eventos.map((e, i) => (
                                <li key={`${f.clave}-${i}`} className="flex gap-2">
                                  <span className="w-24 shrink-0 text-slate-500">
                                    {e.fecha ?? "—"}
                                  </span>
                                  <span>{e.texto}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      ))}
                    </div>
                  ))}
                </>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
