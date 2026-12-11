import { useState } from "react";
import { CheckCircle2, ListChecks } from "lucide-react";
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
import { EmptyState } from "@/components/ui/empty-state";
import {
  conciliacionApi,
  useAplicaciones,
  type AplicacionConciliacion,
} from "@/hooks/use-conciliacion-extractos";
import { infoObservacion, numeroDocumento, requiereNotaReflejo } from "@/lib/conciliacion-cartera";
import { money } from "@/lib/data";
import { cn } from "@/lib/utils";
import { Paginacion } from "../piezas-cartera";
import { ArchivoSiesa } from "./archivo-siesa";
import { DialogoMotivo } from "./dialogo-motivo";
import { ListaAplicaciones } from "./lista-aplicaciones";
import { ListaPorEnviar } from "./lista-por-enviar";

export type ModoAplicaciones = "LISTAS" | "MARCADAS" | "HISTORIAL";

interface Props {
  modo: ModoAplicaciones;
  puedeConciliar: boolean;
  /** Tras cualquier cambio: el padre refresca KPIs, contadores y cartera. */
  onCambio: () => void;
}

type Accion = {
  tipo: "devolver" | "verificar" | "anular" | "eliminar";
  app: AplicacionConciliacion;
};

const ENCABEZADOS: Record<ModoAplicaciones, { titulo: string; ayuda: string }> = {
  LISTAS: {
    titulo: "Pagos por enviar",
    ayuda:
      "Al descargar el archivo quedan como enviados y no vuelven a salir. RicoSoft nunca escribe en SIESA.",
  },
  MARCADAS: {
    titulo: "Enviados a Siesa, esperando confirmación",
    ayuda:
      "Pasan solos a Historial cuando «Traer de SIESA» ve que el saldo bajó. Si no coincide, dalos por registrados o devuélvelos a la lista.",
  },
  HISTORIAL: {
    titulo: "Historial",
    ayuda: "Pagos ya reflejados en SIESA o anulados.",
  },
};

const FILTROS_HISTORIAL = [
  { valor: "REFLEJADA", etiqueta: "Reflejadas" },
  { valor: "ANULADA", etiqueta: "Anuladas" },
];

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
  const dialogoSimple = accion && (accion.tipo === "devolver" || verificarSinNota);

  const textoSimple = () => {
    if (!accion) return { titulo: "", cuerpo: "", boton: "" };
    const a = accion.app;
    const detalle = `${money(a.valorAplicado)} a ${a.factura.terceroNombre ?? "cliente"} ${etiquetaFactura(a)}`;
    if (accion.tipo === "devolver") {
      return {
        titulo: "Devolver a «lista para SIESA»",
        cuerpo: `Reconoces que este pago NO está (bien) registrado en SIESA: ${detalle}. Seguirá descontando.`,
        boton: "Devolver a la lista",
      };
    }
    return {
      titulo: "Dar por registrado en SIESA",
      cuerpo: `El saldo de SIESA bajó exactamente lo marcado (${detalle}). Al verificar, la aplicación deja de descontar. Lo confirmas tú; el sistema nunca lo hace solo.`,
      boton: "Dar por registrado",
    };
  };
  const t = textoSimple();

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 pb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            {ENCABEZADOS[modo].titulo}
            {modo === "MARCADAS" && lista.total > 0 && ` (${lista.total})`}
          </h3>
          <p className="max-w-3xl text-xs text-slate-500">{ENCABEZADOS[modo].ayuda}</p>
        </div>
        {modo === "HISTORIAL" && (
          <div
            className="flex gap-1 rounded-lg bg-slate-100 p-1"
            role="group"
            aria-label="Estado del historial"
          >
            {FILTROS_HISTORIAL.map((f) => (
              <button
                key={f.valor}
                type="button"
                aria-pressed={estadoHistorial === f.valor}
                onClick={() => setEstadoHistorial(f.valor)}
                className={cn(
                  "h-8 cursor-pointer rounded-md px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-blue-800",
                  estadoHistorial === f.valor
                    ? "bg-blue-800 text-white shadow-sm"
                    : "text-slate-600 hover:text-blue-800",
                )}
              >
                {f.etiqueta}
              </button>
            ))}
          </div>
        )}
      </div>

      {modo === "LISTAS" && puedeConciliar && lista.items.length > 0 && (
        // La llave descarta un archivo ya generado cuando la lista cambia.
        <ArchivoSiesa
          key={`${lista.total}-${lista.items.map((a) => a.id).join()}`}
          onEnviado={() => {
            void lista.refresh(1);
            onCambio();
          }}
        />
      )}

      {lista.error && (
        <p role="alert" className="px-4 py-2 text-xs text-estado-danger-fg">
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
      ) : modo === "LISTAS" ? (
        <ListaPorEnviar
          items={lista.items}
          listaCompleta={lista.totalPages <= 1}
          puedeConciliar={puedeConciliar}
          onEliminar={(app) => setAccion({ tipo: "eliminar", app })}
          onAnular={(app) => setAccion({ tipo: "anular", app })}
        />
      ) : (
        <div className="border-t border-slate-200">
          <ListaAplicaciones
            items={lista.items}
            puedeConciliar={puedeConciliar}
            onVerificar={(app) => setAccion({ tipo: "verificar", app })}
            onDevolver={(app) => setAccion({ tipo: "devolver", app })}
          />
        </div>
      )}

      {lista.total > 0 && (
        <Paginacion
          texto={`${lista.items.length} de ${lista.total} aplicaciones`}
          page={lista.page}
          totalPages={lista.totalPages}
          loading={lista.loading}
          onPagina={(p) => void lista.refresh(p)}
        />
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
        titulo="Dar por registrado con diferencia"
        descripcion={
          accion?.app.reflejo
            ? `${infoObservacion(accion.app.reflejo.observacion).etiqueta}. ${infoObservacion(accion.app.reflejo.observacion).descripcion} Si aun así lo verificas, explica por qué (p. ej. otro pago, retención distinta).`
            : "El saldo de SIESA no coincide con lo marcado. Explica por qué verificas igual."
        }
        etiqueta="Nota (obligatoria)"
        confirmar="Registrar igual"
        minimo={5}
        onCancelar={() => setAccion(null)}
        onConfirmar={conMotivo}
      />
    </div>
  );
}
