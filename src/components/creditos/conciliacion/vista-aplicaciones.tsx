import { useState } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, ListChecks, Undo2 } from "lucide-react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EstadoBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  conciliacionApi,
  useAplicaciones,
  type AplicacionConciliacion,
} from "@/hooks/use-conciliacion-extractos";
import {
  infoAplicacion,
  infoObservacion,
  numeroDocumento,
  requiereNotaReflejo,
} from "@/lib/conciliacion-cartera";
import { money } from "@/lib/data";
import { cn } from "@/lib/utils";
import { DialogoMotivo } from "./dialogo-motivo";
import { ENCABEZADO, formatFecha, formatFechaHora } from "./utilidades";

export type ModoAplicaciones = "LISTAS" | "MARCADAS" | "HISTORIAL";

interface Props {
  modo: ModoAplicaciones;
  puedeConciliar: boolean;
  /** Tras cualquier cambio: el padre refresca KPIs, contadores y cartera. */
  onCambio: () => void;
}

type Accion = {
  tipo: "marcar" | "devolver" | "verificar" | "anular" | "eliminar";
  app: AplicacionConciliacion;
};

const TEXTO_AYUDA: Record<ModoAplicaciones, string> = {
  LISTAS:
    "Relaciones confirmadas por una persona. Registra cada pago a mano en SIESA y luego márcalo aquí. RicoSoft nunca escribe en SIESA. Mientras tanto la aplicación descuenta del saldo por conciliar.",
  MARCADAS:
    "Pagos que ya se registraron en SIESA. Tras sincronizar, compara el saldo de SIESA con lo marcado: la sincronización solo observa y NUNCA verifica por sí sola. Hasta que una persona verifique el reflejo, la aplicación sigue descontando (puede verse el efecto doble).",
  HISTORIAL: "Aplicaciones ya reflejadas en SIESA o anuladas. Se conservan como historial.",
};

const etiquetaFactura = (a: AplicacionConciliacion) =>
  `${a.factura.tipoDocto ?? ""} ${numeroDocumento(a.factura.prefijo, a.factura.consecutivo)}`.trim();

export function VistaAplicaciones({ modo, puedeConciliar, onCambio }: Props) {
  const [estadoHistorial, setEstadoHistorial] = useState("REFLEJADA");
  const estado =
    modo === "LISTAS"
      ? "LISTA_PARA_SIESA"
      : modo === "MARCADAS"
        ? "MARCADA_EN_SIESA"
        : estadoHistorial;
  const lista = useAplicaciones(estado);
  const [accion, setAccion] = useState<Accion | null>(null);
  const [procesando, setProcesando] = useState(false);

  const terminar = async (mensaje: string) => {
    toast.success(mensaje);
    setAccion(null);
    await lista.refresh(lista.page);
    onCambio();
  };
  const fallar = async (err: unknown, por: string) => {
    toast.error(err instanceof Error ? err.message : por);
    setAccion(null);
    // Otra persona pudo haber cambiado el estado: se refresca para ver lo real.
    await lista.refresh(lista.page);
    onCambio();
  };

  const ejecutarSimple = async (fn: () => Promise<unknown>, ok: string, por: string) => {
    setProcesando(true);
    try {
      await fn();
      await terminar(ok);
    } catch (err: unknown) {
      await fallar(err, por);
    } finally {
      setProcesando(false);
    }
  };

  const confirmarSimple = () => {
    if (!accion) return;
    const { tipo, app } = accion;
    if (tipo === "marcar") {
      return ejecutarSimple(
        () => conciliacionApi.marcarAplicada(app.id),
        "Marcada como registrada en SIESA. Sigue descontando hasta que verifiques su reflejo.",
        "No fue posible marcar la aplicación.",
      );
    }
    if (tipo === "devolver") {
      return ejecutarSimple(
        () => conciliacionApi.devolverALista(app.id),
        "Devuelta a «lista para SIESA».",
        "No fue posible devolver la aplicación.",
      );
    }
    if (tipo === "verificar") {
      return ejecutarSimple(
        () => conciliacionApi.verificarReflejo(app.id),
        "Reflejo verificado: la aplicación dejó de descontar.",
        "No fue posible verificar el reflejo.",
      );
    }
  };

  const conMotivo = async (texto: string) => {
    if (!accion) return;
    const { tipo, app } = accion;
    try {
      if (tipo === "eliminar") {
        await conciliacionApi.eliminar(app.id, texto);
        await terminar("Aplicación eliminada. Quedó el registro en la auditoría.");
      } else if (tipo === "anular") {
        await conciliacionApi.anular(app.id, texto);
        await terminar("Aplicación anulada (se conserva como historial).");
      } else if (tipo === "verificar") {
        await conciliacionApi.verificarReflejo(app.id, texto);
        await terminar("Reflejo verificado con tu nota: la aplicación dejó de descontar.");
      }
    } catch (err: unknown) {
      await fallar(err, "No fue posible completar la acción.");
    }
  };

  const verificarSinNota =
    accion?.tipo === "verificar" && !requiereNotaReflejo(accion.app.reflejo?.observacion);
  const dialogoSimple =
    accion && (accion.tipo === "marcar" || accion.tipo === "devolver" || verificarSinNota);

  const textoSimple = () => {
    if (!accion) return { titulo: "", cuerpo: "", boton: "" };
    const a = accion.app;
    const detalle = `${money(a.valorAplicado)} a ${a.factura.terceroNombre ?? "cliente"} ${etiquetaFactura(a)}`;
    if (accion.tipo === "marcar") {
      return {
        titulo: "Marcar como registrada en SIESA",
        cuerpo: `Confirma que ya registraste este pago a mano en SIESA: ${detalle}. Quedará anotado el saldo de SIESA que ves ahora (${money(a.factura.saldoSiesa)}) para comparar tras sincronizar.`,
        boton: "Sí, ya la registré",
      };
    }
    if (accion.tipo === "devolver") {
      return {
        titulo: "Devolver a «lista para SIESA»",
        cuerpo: `Reconoces que este pago NO está (bien) registrado en SIESA: ${detalle}. Seguirá descontando. Podrás corregirlo en SIESA y volver a marcarlo.`,
        boton: "Devolver a la lista",
      };
    }
    return {
      titulo: "Verificar el reflejo en SIESA",
      cuerpo: `El saldo de SIESA bajó exactamente lo marcado (${detalle}). Al verificar, la aplicación deja de descontar. Lo confirmas tú; el sistema nunca lo hace solo.`,
      boton: "Verificar reflejo",
    };
  };
  const t = textoSimple();

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/60 px-4 py-2">
        <p className="max-w-3xl text-[11px] text-slate-600">{TEXTO_AYUDA[modo]}</p>
        {modo === "HISTORIAL" && (
          <Select value={estadoHistorial} onValueChange={setEstadoHistorial}>
            <SelectTrigger className="h-8 w-40 text-xs bg-white" aria-label="Estado del historial">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="REFLEJADA" className="text-xs">
                Reflejadas
              </SelectItem>
              <SelectItem value="ANULADA" className="text-xs">
                Anuladas
              </SelectItem>
            </SelectContent>
          </Select>
        )}
      </div>

      {lista.error && (
        <p role="alert" className="px-4 py-2 text-xs text-red-700">
          {lista.error}
        </p>
      )}

      {!lista.loading && lista.items.length === 0 ? (
        <EmptyState
          icon={modo === "MARCADAS" ? CheckCircle2 : ListChecks}
          title={
            modo === "LISTAS"
              ? "No hay aplicaciones listas para SIESA"
              : modo === "MARCADAS"
                ? "No hay aplicaciones por verificar"
                : "Sin historial en este estado"
          }
          description={
            modo === "LISTAS"
              ? "Relaciona un abono con facturas desde «Extractos y abonos» y aparecerá aquí."
              : undefined
          }
        />
      ) : (
        <Table>
          <TableHeader className="bg-slate-100/80">
            <TableRow className="hover:bg-slate-100/80">
              <TableHead className={ENCABEZADO}>Abono</TableHead>
              <TableHead className={ENCABEZADO}>Cliente y factura</TableHead>
              <TableHead className={cn(ENCABEZADO, "text-right")}>Valor aplicado</TableHead>
              <TableHead className={ENCABEZADO}>Estado</TableHead>
              <TableHead className={ENCABEZADO}>Detalle</TableHead>
              <TableHead className={ENCABEZADO} />
            </TableRow>
          </TableHeader>
          <TableBody className="text-slate-800 font-medium">
            {lista.items.map((a) => {
              const info = infoAplicacion(a.estado);
              const obs = a.reflejo ? infoObservacion(a.reflejo.observacion) : null;
              return (
                <TableRow key={a.id}>
                  <TableCell className="max-w-xs px-4 py-3 text-xs">
                    <p className="font-mono text-slate-500">
                      {formatFecha(a.movimiento.fecha)} · {a.movimiento.banco}
                    </p>
                    <p className="truncate text-slate-700" title={a.movimiento.descripcion}>
                      {a.movimiento.descripcion || "(sin descripción)"}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      abono de {money(a.movimiento.valorAbs)}
                    </p>
                  </TableCell>
                  <TableCell className="px-4 py-3 text-xs">
                    <p className="font-bold text-slate-900">
                      {a.factura.terceroNombre ?? "Sin nombre"}
                    </p>
                    <p className="font-mono text-slate-500">
                      {a.factura.terceroNit && <>NIT {a.factura.terceroNit} · </>}
                      {etiquetaFactura(a)}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      saldo de SIESA {money(a.factura.saldoSiesa)}
                      {a.factura.estadoSiesa !== "ABIERTA" &&
                        ` · ${a.factura.estadoSiesa.toLowerCase().replace(/_/g, " ")}`}
                    </p>
                  </TableCell>
                  <TableCell className="num px-4 py-3 text-right text-xs font-bold text-slate-900">
                    {money(a.valorAplicado)}
                    <span className="block text-[10px] font-normal text-slate-400">
                      {a.origen === "SUGERIDA" ? "sugerencia" : "manual"}
                    </span>
                  </TableCell>
                  <TableCell className="px-4 py-3" title={info.descripcion}>
                    <EstadoBadge estado={info.etiqueta} tono={info.tono} />
                  </TableCell>
                  <TableCell className="max-w-xs px-4 py-3 text-[11px] text-slate-600">
                    {a.estado === "LISTA_PARA_SIESA" && (
                      <>
                        Confirmada por {a.confirmadaPorNombre ?? "—"} el{" "}
                        {formatFechaHora(a.creadaEn)}
                        {a.primeraMarcaEn && (
                          <span className="block text-amber-700">
                            Ya se marcó antes en SIESA: no se puede eliminar, solo anular.
                          </span>
                        )}
                      </>
                    )}
                    {a.estado === "MARCADA_EN_SIESA" && (
                      <>
                        Marcada por {a.marcadaPorNombre ?? "—"} el {formatFechaHora(a.marcadaEn)}{" "}
                        (saldo de SIESA entonces{" "}
                        {a.saldoSiesaAlMarcar != null ? money(a.saldoSiesaAlMarcar) : "—"})
                        {obs && a.reflejo && (
                          <span className="mt-1 block" title={obs.descripcion}>
                            <EstadoBadge estado={obs.etiqueta} tono={obs.tono} />
                            {a.reflejo.bajaObservada != null && (
                              <span className="mt-0.5 block text-[10px] text-slate-500">
                                bajó {money(a.reflejo.bajaObservada)} de{" "}
                                {money(a.reflejo.bajaEsperada)} marcados
                              </span>
                            )}
                          </span>
                        )}
                      </>
                    )}
                    {a.estado === "REFLEJADA" && (
                      <>
                        Verificada por {a.reflejoVerificadoPorNombre ?? "—"} el{" "}
                        {formatFechaHora(a.reflejoVerificadoEn)}
                        {a.notaReflejo && <span className="block italic">«{a.notaReflejo}»</span>}
                      </>
                    )}
                    {a.estado === "ANULADA" && (
                      <>
                        Anulada por {a.anuladaPorNombre ?? "—"} el {formatFechaHora(a.anuladaEn)}
                        {a.motivoAnulacion && (
                          <span className="block italic">«{a.motivoAnulacion}»</span>
                        )}
                      </>
                    )}
                  </TableCell>
                  <TableCell className="px-4 py-3 text-right">
                    {puedeConciliar && a.estado === "LISTA_PARA_SIESA" && (
                      <span className="flex flex-wrap justify-end gap-1.5">
                        <Button
                          size="xs"
                          className="h-7 text-[11px] font-bold"
                          onClick={() => setAccion({ tipo: "marcar", app: a })}
                        >
                          Marcar en SIESA
                        </Button>
                        {a.puedeEliminar && (
                          <Button
                            size="xs"
                            variant="outline"
                            className="h-7 text-[11px] font-bold text-red-700"
                            onClick={() => setAccion({ tipo: "eliminar", app: a })}
                          >
                            Eliminar
                          </Button>
                        )}
                        {a.puedeAnular && (
                          <Button
                            size="xs"
                            variant="outline"
                            className="h-7 text-[11px] font-bold"
                            onClick={() => setAccion({ tipo: "anular", app: a })}
                          >
                            Anular
                          </Button>
                        )}
                      </span>
                    )}
                    {puedeConciliar && a.estado === "MARCADA_EN_SIESA" && (
                      <span className="flex flex-wrap justify-end gap-1.5">
                        <Button
                          size="xs"
                          className="h-7 text-[11px] font-bold"
                          onClick={() => setAccion({ tipo: "verificar", app: a })}
                        >
                          Verificar reflejo
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          className="h-7 gap-1 text-[11px] font-bold"
                          onClick={() => setAccion({ tipo: "devolver", app: a })}
                        >
                          <Undo2 className="h-3 w-3" aria-hidden="true" /> Devolver
                        </Button>
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {lista.total > 0 && (
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/80 px-4 py-3">
          <p className="text-[11px] font-semibold text-slate-500">
            {lista.items.length} de {lista.total} aplicaciones — página {lista.page} de{" "}
            {lista.totalPages}
          </p>
          <div className="flex items-center gap-2">
            <Button
              size="xs"
              variant="outline"
              disabled={lista.page <= 1 || lista.loading}
              onClick={() => lista.refresh(lista.page - 1)}
              className="h-7 gap-1 text-[11px] font-bold"
            >
              <ChevronLeft className="h-3 w-3" /> Anterior
            </Button>
            <Button
              size="xs"
              variant="outline"
              disabled={lista.page >= lista.totalPages || lista.loading}
              onClick={() => lista.refresh(lista.page + 1)}
              className="h-7 gap-1 text-[11px] font-bold"
            >
              Siguiente <ChevronRight className="h-3 w-3" />
            </Button>
          </div>
        </div>
      )}

      {/* Confirmaciones simples */}
      <AlertDialog
        open={!!dialogoSimple}
        onOpenChange={(o) => !o && !procesando && setAccion(null)}
      >
        <AlertDialogContent className="bg-white border-slate-200">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-slate-900">{t.titulo}</AlertDialogTitle>
            <AlertDialogDescription className="text-xs">{t.cuerpo}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={procesando}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={procesando}
              onClick={(e) => {
                e.preventDefault();
                void confirmarSimple();
              }}
            >
              {t.boton}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Acciones que exigen explicar el porqué */}
      <DialogoMotivo
        abierto={accion?.tipo === "eliminar"}
        titulo="Eliminar aplicación"
        descripcion="La eliminación es DEFINITIVA, pero queda un registro en la auditoría con todo lo que se borró. Solo es posible porque esta aplicación nunca se marcó como registrada en SIESA."
        etiqueta="Motivo (queda en la auditoría)"
        confirmar="Eliminar definitivamente"
        minimo={5}
        destructivo
        onCancelar={() => setAccion(null)}
        onConfirmar={conMotivo}
      />
      <DialogoMotivo
        abierto={accion?.tipo === "anular"}
        titulo="Anular aplicación"
        descripcion="La aplicación se conserva como historial (no se borra) y el valor vuelve al abono. Se anula porque alguna vez se marcó como registrada en SIESA."
        etiqueta="Motivo"
        confirmar="Anular"
        minimo={5}
        onCancelar={() => setAccion(null)}
        onConfirmar={conMotivo}
      />
      <DialogoMotivo
        abierto={accion?.tipo === "verificar" && !verificarSinNota}
        titulo="Verificar reflejo con diferencia"
        descripcion={
          accion?.app.reflejo
            ? `${infoObservacion(accion.app.reflejo.observacion).etiqueta}. ${infoObservacion(accion.app.reflejo.observacion).descripcion} Si aun así lo verificas, explica por qué (p. ej. otro pago, retención distinta).`
            : "El saldo de SIESA no coincide con lo marcado. Explica por qué verificas igual."
        }
        etiqueta="Nota (obligatoria)"
        confirmar="Verificar igual"
        minimo={5}
        onCancelar={() => setAccion(null)}
        onConfirmar={conMotivo}
      />
    </div>
  );
}
