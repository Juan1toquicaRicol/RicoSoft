import { useState } from "react";
import { Cloud, Download, Loader2, Upload, Wallet } from "lucide-react";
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

type Vista = "cartera" | "extractos" | "listas" | "marcadas" | "historial";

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

  const recargarCartera = async () => {
    await refresh();
    setVersionCartera((v) => v + 1);
  };

  const handleSincronizar = async () => {
    setSincronizando(true);
    try {
      const respuesta = await sincronizar();
      toast.success(`Copia sincronizada: ${textoResumenSincronizacion(respuesta.resumen)}`);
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
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-4 py-3">
        <div className="flex items-start gap-2">
          <Cloud className="mt-0.5 h-4 w-4 text-blue-600" aria-hidden="true" />
          <div className="max-w-2xl">
            <h2 className="text-sm font-bold text-slate-900">
              Conciliación bancaria — copia de trabajo
            </h2>
            <p className="text-xs text-slate-500">
              Copia de las facturas de venta abiertas de tus clientes. Subes el extracto en PDF
              (solo se procesan los abonos), relacionas cada pago con sus facturas y, tras
              registrarlo a mano en SIESA, lo marcas aquí. RicoSoft nunca escribe en SIESA y la
              cartera en vivo no cambia.
            </p>
            <p className="mt-1 text-xs text-slate-500">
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
              className="gap-2"
              onClick={() => setSubirAbierto(true)}
            >
              <Upload className="h-4 w-4" aria-hidden="true" /> Subir extracto PDF
            </Button>
            <Button
              size="sm"
              className="gap-2"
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
        <div className="border-b border-slate-200 px-4 py-2">
          <TabsList className="flex h-auto flex-wrap justify-start gap-1 bg-slate-100 p-1">
            <TabsTrigger value="cartera" className="text-xs">
              Cartera
            </TabsTrigger>
            <TabsTrigger value="extractos" className="text-xs">
              Extractos y abonos
            </TabsTrigger>
            <TabsTrigger value="listas" className="text-xs">
              Listos para SIESA
              {resumen.aplicacionesListas > 0 && ` (${resumen.aplicacionesListas})`}
            </TabsTrigger>
            <TabsTrigger value="marcadas" className="text-xs">
              Por verificar reflejo
              {resumen.aplicacionesPorVerificar > 0 && ` (${resumen.aplicacionesPorVerificar})`}
            </TabsTrigger>
            <TabsTrigger value="historial" className="text-xs">
              Historial
            </TabsTrigger>
          </TabsList>
        </div>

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
            <VistaCartera key={versionCartera} datos={datos} />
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
            modo="LISTAS"
            puedeConciliar={puedeConciliar}
            onCambio={recargarCartera}
          />
        </TabsContent>
        <TabsContent value="marcadas" className="m-0">
          <VistaAplicaciones
            modo="MARCADAS"
            puedeConciliar={puedeConciliar}
            onCambio={recargarCartera}
          />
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
