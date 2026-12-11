import { useState } from "react";
import {
  Download,
  FileText,
  History,
  Landmark,
  Loader2,
  Send,
  Upload,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useClientesConciliacion } from "@/hooks/use-conciliacion-cartera";
import { textoResumenSincronizacion } from "@/lib/conciliacion-cartera";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { hasPermission } from "@/lib/session";
import { useSession } from "@/lib/session-context";
import { DialogoSubirExtracto } from "./dialogo-subir-extracto";
import { VistaAplicaciones } from "./vista-aplicaciones";
import { VistaCartera } from "./vista-cartera";
import { VistaExtractos } from "./vista-extractos";
import { formatFechaHora } from "./utilidades";

type Vista = "cartera" | "extractos" | "listas" | "historial";

const SUBPESTANA =
  "h-11 gap-2 rounded-none border-b-2 border-transparent bg-transparent px-3 text-xs font-semibold text-slate-500 hover:text-blue-800 data-[state=active]:border-blue-800 data-[state=active]:bg-transparent data-[state=active]:text-blue-800 data-[state=active]:shadow-none";

/**
 * Pestaña "Conciliación bancaria" de Créditos. Misma distribución que Cartera
 * Siesa (encabezado, KPIs, filtros y tabla por cliente) sobre una COPIA DE
 * TRABAJO de la cartera de clientes, más la carga de extractos en PDF y la
 * relación de abonos con facturas. Solo se procesan abonos y toda relación la
 * confirma una persona. RicoSoft nunca escribe en SIESA: el pago se registra a
 * mano allá y aquí se marca; la cartera en vivo no se modifica.
 */
export function PanelConciliacion() {
  const { user } = useSession();
  // La API exige creditos.ver + creditos.conciliar en toda acción; en la vista
  // solo se muestran las acciones a quien tiene este permiso.
  const puedeConciliar = hasPermission(user, PERMISOS_SISTEMA.CREDITOS_CONCILIAR);

  const datos = useClientesConciliacion();
  const {
    resumen,
    ultimaSincronizacion,
    sincronizacionEnCurso,
    disponible,
    motivo,
    error,
    refresh,
    sincronizar,
    loading,
  } = datos;

  const [vista, setVista] = useState<Vista>("cartera");
  const [sincronizando, setSincronizando] = useState(false);
  const [subirAbierto, setSubirAbierto] = useState(false);
  const [extractoAbierto, setExtractoAbierto] = useState<string | null>(null);
  const [versionLista, setVersionLista] = useState(0);
  /** Cambia tras refrescar desde aquí: reinicia los filtros de la vista de cartera. */
  const [versionCartera, setVersionCartera] = useState(0);
  /** Cambia cuando un pago enviado vuelve a la lista: recarga «Listos para SIESA». */
  const [versionListos, setVersionListos] = useState(0);

  const recargarCartera = async () => {
    await refresh();
    setVersionCartera((v) => v + 1);
  };

  const handleSincronizar = async () => {
    setSincronizando(true);
    try {
      const respuesta = await sincronizar();
      const { reflejadas } = respuesta.resumen;
      toast.success(`Copia sincronizada: ${textoResumenSincronizacion(respuesta.resumen)}`);
      if (reflejadas > 0) {
        toast.success(`${reflejadas} pago(s) ya están en Siesa y pasaron a Historial.`);
      }
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "No fue posible sincronizar la cartera desde SIESA.",
      );
    } finally {
      setSincronizando(false);
      await recargarCartera();
    }
  };

  if (!disponible) {
    return (
      <div className="panel bg-white border-slate-200 rounded-lg shadow-2xs p-6 text-center text-xs text-slate-500">
        {motivo || "La conciliación de cartera no está disponible para este tenant."}
      </div>
    );
  }

  const nuncaSincronizada = !loading && ultimaSincronizacion === null && resumen.facturas === 0;
  const ocupado = sincronizando || sincronizacionEnCurso;

  return (
    <div className="panel bg-white border-slate-200 rounded-lg overflow-hidden shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="rounded-lg bg-blue-800 p-2 text-white">
            <Landmark className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Conciliación bancaria — copia de trabajo
            </h2>
            <p className="text-xs text-slate-500">
              Sube el extracto, relaciona cada pago con sus facturas y descarga el archivo para
              SIESA.
            </p>
            <p className="text-xs text-slate-500">
              {ultimaSincronizacion
                ? `Última sincronización: ${formatFechaHora(ultimaSincronizacion.finalizadaEn ?? ultimaSincronizacion.iniciadaEn)}${ultimaSincronizacion.ejecutadoPorNombre ? ` · ${ultimaSincronizacion.ejecutadoPorNombre}` : ""}.`
                : "Aún no se ha sincronizado."}
              {sincronizacionEnCurso && !sincronizando && " Hay una sincronización en curso."}
            </p>
          </div>
        </div>
        {puedeConciliar && (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              className="h-9 gap-2 text-xs font-bold"
              onClick={handleSincronizar}
              disabled={ocupado}
              title="Lee la cartera de SIESA (solo lectura) y actualiza esta copia"
            >
              {sincronizando ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
              {sincronizando ? "Sincronizando..." : "Traer de SIESA"}
            </Button>
            <Button
              size="sm"
              className="h-9 gap-2 text-xs font-bold"
              onClick={() => setSubirAbierto(true)}
            >
              <Upload className="h-4 w-4" aria-hidden="true" /> Subir extracto PDF
            </Button>
          </div>
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="border-b border-slate-200 px-4 py-2 text-xs text-estado-danger-fg"
        >
          {error}
        </p>
      )}

      <Tabs value={vista} onValueChange={(v) => setVista(v as Vista)}>
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 rounded-none border-b border-slate-200 bg-transparent px-2 py-0">
          <TabsTrigger value="cartera" className={SUBPESTANA}>
            <Users className="h-4 w-4" aria-hidden="true" /> Cartera
          </TabsTrigger>
          <TabsTrigger value="extractos" className={SUBPESTANA}>
            <FileText className="h-4 w-4" aria-hidden="true" /> Extractos y abonos
          </TabsTrigger>
          <TabsTrigger value="listas" className={SUBPESTANA}>
            <Send className="h-4 w-4" aria-hidden="true" /> Listos para SIESA
            {resumen.aplicacionesListas > 0 && (
              <span className="num rounded-full bg-blue-800 px-2 py-0.5 text-[10px] font-bold text-white">
                {resumen.aplicacionesListas}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="historial" className={SUBPESTANA}>
            <History className="h-4 w-4" aria-hidden="true" /> Historial
          </TabsTrigger>
        </TabsList>

        <TabsContent value="cartera" className="m-0">
          {nuncaSincronizada ? (
            <EmptyState
              icon={Wallet}
              title="La copia de cartera está vacía"
              description={
                puedeConciliar
                  ? "Usa «Traer de SIESA» para copiar las facturas de venta abiertas de tus clientes."
                  : "Una persona con permiso de conciliación debe traer la cartera desde SIESA."
              }
            />
          ) : (
            <VistaCartera
              key={versionCartera}
              datos={datos}
              onVerListas={() => setVista("listas")}
            />
          )}
        </TabsContent>

        <TabsContent value="extractos" className="m-0">
          <VistaExtractos
            puedeConciliar={puedeConciliar}
            extractoAbierto={extractoAbierto}
            versionLista={versionLista}
            onSubir={() => setSubirAbierto(true)}
            onCambio={recargarCartera}
          />
        </TabsContent>

        <TabsContent value="listas" className="m-0">
          <VistaAplicaciones
            key={versionListos}
            modo="LISTAS"
            puedeConciliar={puedeConciliar}
            onCambio={recargarCartera}
          />
          {resumen.aplicacionesPorVerificar > 0 && (
            <div className="border-t-4 border-slate-100">
              <VistaAplicaciones
                key={`${resumen.aplicacionesPorVerificar}-${ultimaSincronizacion?.iniciadaEn}`}
                modo="MARCADAS"
                puedeConciliar={puedeConciliar}
                onCambio={() => {
                  setVersionListos((v) => v + 1);
                  void recargarCartera();
                }}
              />
            </div>
          )}
        </TabsContent>
        <TabsContent value="historial" className="m-0">
          <VistaAplicaciones
            modo="HISTORIAL"
            puedeConciliar={puedeConciliar}
            onCambio={recargarCartera}
          />
        </TabsContent>
      </Tabs>

      <DialogoSubirExtracto
        abierto={subirAbierto}
        onCerrar={() => setSubirAbierto(false)}
        onCargado={(id) => {
          setExtractoAbierto(id);
          setVersionLista((v) => v + 1);
          setVista("extractos");
        }}
      />
    </div>
  );
}
