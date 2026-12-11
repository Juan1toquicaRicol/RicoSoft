import { AvisosCorreo, PorQueSeRetraso } from "@/components/importaciones/avisos-correo";
import { HistorialImportacion } from "@/components/importaciones/historial-importacion-panel";
import { AuditoriaImportacion } from "@/components/importaciones/auditoria-importacion-panel";
import { createFileRoute, Link, useLocation, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Lock, Sparkles } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { OrdenCreadaAviso } from "@/components/importaciones/orden-creada-aviso";
import { esMarcaOrdenCreada, sinMarcaOrdenCreada } from "@/components/importaciones/orden-creada";
import { ImportacionHeader, TabCounterBadge } from "@/components/importaciones/orden-detalle";
import { useOrdenCompraIntl, usePollingOrdenCompraIntl } from "@/hooks/use-importaciones";
import { ConsultaIaImportacion } from "@/components/importaciones/consulta-ia-panel";
import { useSession } from "@/lib/session-context";
import { hasPermission } from "@/lib/session";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { requirePermisoGuard } from "@/lib/route-guards";
import { BloqueCargando } from "@/components/ui/bloque-cargando";
import { PestanaResumen } from "@/components/importaciones/detalle/pestana-resumen";
import { PestanaMercancia } from "@/components/importaciones/detalle/pestana-mercancia";
import { PestanaDocumentos } from "@/components/importaciones/detalle/pestana-documentos";
import { PestanaEmbarques } from "@/components/importaciones/detalle/pestana-embarques";
import { PestanaPagos } from "@/components/importaciones/detalle/pestana-pagos";
import { DialogoRegistrarLote } from "@/components/importaciones/detalle/dialogo-registrar-lote";
import { DialogoCerrarImportacion } from "@/components/importaciones/detalle/dialogo-cerrar-importacion";

export const Route = createFileRoute("/importaciones/$id")({
  beforeLoad: requirePermisoGuard(PERMISOS_SISTEMA.IMPORTACIONES_VER),
  head: () => ({
    meta: [
      { title: "Detalle de Orden de Compra Internacional | RicoSoft" },
      {
        name: "description",
        content: "Trazabilidad de lotes, expediente aduanero y costeo landed (NIC 2/21).",
      },
    ],
  }),
  component: DetalleOrdenIntl,
});

function DetalleOrdenIntl() {
  const { id } = Route.useParams();
  const { user } = useSession();
  return <DetalleOrdenIntlContenido key={(user?.tenantId ?? "sin-empresa") + "/" + id} id={id} />;
}

function DetalleOrdenIntlContenido({ id }: { id: string }) {
  const importacion = useOrdenCompraIntl(id);
  const {
    orden,
    loading,
    error,
    refresh,
    addLote,
    eliminarDocumentoOrden,
    descargarDocumentoOrden,
    descargarComprobantePago,
    cerrarOrden,
  } = importacion;
  const { user } = useSession();

  usePollingOrdenCompraIntl(useCallback(() => refresh({ silencioso: true }), [refresh]));

  const puedeCrear = hasPermission(user, PERMISOS_SISTEMA.IMPORTACIONES_CREAR);
  const puedeGestionarTransito = hasPermission(
    user,
    PERMISOS_SISTEMA.IMPORTACIONES_GESTIONAR_TRANSITO,
  );

  // Confirmación tras crear la orden: el formulario de creación redirige aquí con
  // state.ordenCreadaId = id de la orden creada. El aviso solo se muestra si ese
  // id coincide con el de la ruta y se consume una sola vez del historial con
  // replace (no reaparece al recargar, con Atrás/Adelante ni en otra orden).
  // El número mostrado es el definitivo (orden.codigo, devuelto por el servidor).
  const navigate = useNavigate();
  const llegoDeCrear = useLocation({ select: (l) => esMarcaOrdenCreada(l.state, id) });
  const [avisoParaId, setAvisoParaId] = useState<string | null>(llegoDeCrear ? id : null);
  useEffect(() => {
    if (!llegoDeCrear) return;
    setAvisoParaId(id);
    void navigate({
      to: "/importaciones/$id",
      params: { id },
      replace: true,
      state: (prev) => sinMarcaOrdenCreada(prev),
    });
  }, [llegoDeCrear, navigate, id]);
  const avisoCreadaVisible = avisoParaId === id;
  const [pestanaActiva, setPestanaActiva] = useState("resumen");
  // Lleva al contenido de la pestaña: la activa, con scroll y foco en su panel
  // (los paneles de Radix son enfocables, tabIndex=0).
  const irAPestana = (valor: string) => {
    setPestanaActiva(valor);
    requestAnimationFrame(() => {
      const panel = document.querySelector<HTMLElement>('[role="tabpanel"][data-state="active"]');
      panel?.scrollIntoView({ block: "start", behavior: "smooth" });
      panel?.focus({ preventScroll: true });
    });
  };

  const [modalLoteOpen, setModalLoteOpen] = useState(false);
  const [modalCerrarOpen, setModalCerrarOpen] = useState(false);

  if (loading) {
    return (
      <AppShell title="Orden de Compra Internacional" description="Cargando...">
        <BloqueCargando className="p-12" etiqueta="Cargando orden..." />
      </AppShell>
    );
  }

  if (error || !orden) {
    return (
      <AppShell title="Orden de Compra Internacional" description="No fue posible cargar la orden.">
        <div className="p-12 text-center text-xs text-slate-500">
          {error || "Orden no encontrada."}
        </div>
      </AppShell>
    );
  }

  const puedeCerrar =
    puedeGestionarTransito && orden.estado !== "Cerrada" && orden.estado !== "Anulada";

  return (
    <AppShell
      title={orden.codigo}
      description={`${orden.proveedorExtranjero} · ${orden.paisOrigen} · Incoterm ${orden.incoterm}${
        orden.numeroOrden !== orden.codigo ? ` · Orden ${orden.numeroOrden}` : ""
      }`}
      actions={
        <>
          <Link to="/importaciones">
            <Button size="sm" variant="outline" className="gap-2">
              <ArrowLeft className="h-4 w-4" /> Volver al listado
            </Button>
          </Link>
          {puedeCerrar && (
            <Button size="sm" onClick={() => setModalCerrarOpen(true)} className="gap-2">
              <Lock className="h-4 w-4" /> Cerrar importación
            </Button>
          )}
        </>
      }
    >
      {avisoCreadaVisible && (
        <OrdenCreadaAviso
          codigo={orden.codigo}
          onCerrar={() => setAvisoParaId(null)}
          onVerDocumentos={puedeCrear ? () => irAPestana("documentos") : undefined}
          onCrearLotes={
            puedeCrear && orden.estado !== "Anulada" && orden.estado !== "Cerrada"
              ? () => irAPestana("embarques")
              : undefined
          }
        />
      )}
      {/* 1. Header / centro de control — siempre visible, sin importar la pestaña activa. */}
      <ImportacionHeader
        orden={orden}
        onCambio={() => refresh({ silencioso: true })}
        puedeElegirCorreo={puedeGestionarTransito && orden.estado !== "Anulada"}
      />

      <PorQueSeRetraso
        orden={orden}
        puedeVerCorreos={hasPermission(user, PERMISOS_SISTEMA.IMPORTACIONES_CORREOS_VER)}
      />

      {hasPermission(user, PERMISOS_SISTEMA.IMPORTACIONES_CORREOS_VER) && (
        <AvisosCorreo ordenId={orden.id} />
      )}

      {/* 5. Navegación por pestañas — reubica el contenido ya existente sin duplicarlo. */}
      <Tabs value={pestanaActiva} onValueChange={setPestanaActiva} className="mt-4">
        <TabsList className="flex h-auto flex-wrap justify-start gap-1 bg-slate-100 p-1">
          <TabsTrigger value="resumen" className="text-xs">
            Resumen
          </TabsTrigger>
          <TabsTrigger value="mercancia" className="text-xs">
            Mercancía
            <TabCounterBadge n={orden.items.length} />
          </TabsTrigger>
          <TabsTrigger value="documentos" className="text-xs">
            Documentos
            <TabCounterBadge n={orden.documentos.length} />
          </TabsTrigger>
          <TabsTrigger value="embarques" className="text-xs">
            Embarques
            <TabCounterBadge n={orden.lotes.length} />
          </TabsTrigger>
          <TabsTrigger value="novedades" className="text-xs">
            Novedades
            <TabCounterBadge n={orden.novedades.filter((n) => n.estado !== "Resuelta").length} />
          </TabsTrigger>
          <TabsTrigger value="pagos" className="text-xs">
            Pagos
            <TabCounterBadge n={orden.pagos.length} />
          </TabsTrigger>
          <TabsTrigger value="auditoria" className="text-xs">
            Auditoría
          </TabsTrigger>
          <TabsTrigger value="consulta-ia" className="text-xs">
            <Sparkles className="mr-1 h-3 w-3" aria-hidden />
            Consulta de IA
          </TabsTrigger>
        </TabsList>

        {/* RESUMEN */}
        <TabsContent value="resumen" className="space-y-4">
          <PestanaResumen orden={orden} />
        </TabsContent>

        {/* MERCANCÍA */}
        <TabsContent value="mercancia" className="space-y-4">
          <PestanaMercancia
            orden={orden}
            puedeCrear={puedeCrear}
            onCambio={() => refresh({ silencioso: true })}
          />
        </TabsContent>

        {/* DOCUMENTOS */}
        <TabsContent value="documentos" className="space-y-4">
          <PestanaDocumentos
            orden={orden}
            puedeCrear={puedeCrear}
            puedeGestionarTransito={puedeGestionarTransito}
            puedeVerCorreos={hasPermission(user, PERMISOS_SISTEMA.IMPORTACIONES_CORREOS_VER)}
            onCambio={() => refresh({ silencioso: true })}
            onEliminar={eliminarDocumentoOrden}
            onDescargar={descargarDocumentoOrden}
          />
        </TabsContent>

        {/* EMBARQUES */}
        <TabsContent value="embarques" className="space-y-4">
          <PestanaEmbarques
            orden={orden}
            acciones={importacion}
            puedeCrear={puedeCrear}
            puedeGestionarTransito={puedeGestionarTransito}
            puedeRecibir={hasPermission(user, PERMISOS_SISTEMA.IMPORTACIONES_RECIBIR)}
            onNuevoLote={() => setModalLoteOpen(true)}
          />
        </TabsContent>

        {/* NOVEDADES — historia automática de la importación (sin registro manual). */}
        <TabsContent value="novedades" className="space-y-4">
          <div className="panel bg-white border-slate-200 rounded-lg overflow-hidden shadow-2xs">
            <div className="border-b border-slate-200 p-4 bg-slate-50/80">
              <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                Historia de la importación
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Todo lo ocurrido en {orden.numeroOrden}: retrasos, documentos, pagos y novedades,
                con el responsable y el criterio de cada hecho.
              </p>
            </div>
            <div className="p-4">
              <HistorialImportacion orden={orden} />
            </div>
          </div>
        </TabsContent>

        {/* PAGOS / obligaciones. */}
        <TabsContent value="pagos" className="space-y-4">
          <PestanaPagos orden={orden} onDescargarComprobante={descargarComprobantePago} />
        </TabsContent>

        {/* AUDITORÍA — línea de tiempo por día; las descargas de documentos van ocultas por defecto. */}
        <TabsContent value="auditoria" className="space-y-4">
          <AuditoriaImportacion orden={orden} />
        </TabsContent>

        {/* CONSULTA DE IA — se mantiene montada para no perder la conversación al cambiar de pestaña. */}
        <TabsContent
          value="consulta-ia"
          forceMount
          className="space-y-4 data-[state=inactive]:hidden"
        >
          <ConsultaIaImportacion ordenId={orden.id} />
        </TabsContent>
      </Tabs>

      <DialogoRegistrarLote
        open={modalLoteOpen}
        onOpenChange={setModalLoteOpen}
        onRegistrar={addLote}
      />
      <DialogoCerrarImportacion
        open={modalCerrarOpen}
        onOpenChange={setModalCerrarOpen}
        onCerrar={cerrarOrden}
      />
    </AppShell>
  );
}
