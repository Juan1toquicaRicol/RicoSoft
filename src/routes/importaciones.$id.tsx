import { ResumenEjecutivoImportacion } from "@/components/importaciones/resumen-importacion-panel";
import { AvisosCorreo, PorQueSeRetraso } from "@/components/importaciones/avisos-correo";
import { HistorialImportacion } from "@/components/importaciones/historial-importacion-panel";
import { AuditoriaImportacion } from "@/components/importaciones/auditoria-importacion-panel";
import { VincularItemSiesa } from "@/components/importaciones/asignaciones-embarque";
import { createFileRoute, Link, useLocation, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  Anchor,
  ArrowLeft,
  CheckCircle2,
  Lock,
  MapPin,
  Plus,
  RefreshCw,
  Ship,
  Sparkles,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/app-shell";
import { Badge, EstadoBadge } from "@/components/ui/badge";
import { BarraVencimiento } from "@/components/ui/barra-vencimiento";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { HitosLotePanel } from "@/components/importaciones/hitos-lote-panel";
import { OrdenCreadaAviso } from "@/components/importaciones/orden-creada-aviso";
import { esMarcaOrdenCreada, sinMarcaOrdenCreada } from "@/components/importaciones/orden-creada";
import {
  ImportacionHeader,
  ImportacionResumen,
  ImportacionProgreso,
  ImportacionAccionesPendientes,
  ImportacionMercanciaResumen,
  EstadoVacioPestana,
  TabCounterBadge,
} from "@/components/importaciones/orden-detalle";
import { ResumenEmbarque } from "@/components/importaciones/resumen-embarque";
import {
  useOrdenCompraIntl,
  usePollingOrdenCompraIntl,
  type ActualizarEmbarqueInput,
  type ActualizarExpedienteInput,
  type ContenedorLote,
  type CrearLoteInput,
  type DatosExtraidosDocumento,
  type DocumentoLote,
  type EventoContenedorTipo,
  type LoteImportacion,
  type TipoDocumentoExpediente,
  type TipoDocumentoLote,
  type TipoDocumentoOrdenIntl,
  TIPOS_DOCUMENTO_LOTE,
  TIPOS_DOCUMENTO_ORDEN_INTL,
} from "@/hooks/use-importaciones";
import { DocumentosCorreoPanel } from "@/components/importaciones/documentos-correo-panel";
import {
  derivarSituacionEmbarque,
  loteLlegoAPuerto,
} from "@/components/importaciones/seguimiento-derivado";
import { ConsultaIaImportacion } from "@/components/importaciones/consulta-ia-panel";
import { useSession } from "@/lib/session-context";
import { hasPermission } from "@/lib/session";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { money, formatCantidad, formatCantidadPeso } from "@/lib/data";
import { facturaDelPago } from "@/components/importaciones/resumen-importacion";

/** Precios de mercancía con centavos (money() redondea a 0 decimales: 0,33 USD se vería "US$ 0"). */
const dineroConCentavos = (valor: number, moneda: string, minimo = 2, maximo = 4) =>
  new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: moneda,
    minimumFractionDigits: minimo,
    maximumFractionDigits: maximo,
  }).format(valor);
import { cn } from "@/lib/utils";
import { requirePermisoGuard } from "@/lib/route-guards";
import { confirmar } from "@/components/ui/confirmar";
import { BloqueCargando } from "@/components/ui/bloque-cargando";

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

const TIPOS_DOCUMENTO_EXPEDIENTE: { tipo: TipoDocumentoExpediente; etiqueta: string }[] = [
  { tipo: "dim", etiqueta: "DIM" },
  { tipo: "factura-comercial", etiqueta: "Factura comercial" },
  { tipo: "certificado-origen", etiqueta: "Certificado de origen" },
];

const DOC_KEY: Record<TipoDocumentoExpediente, "dim" | "facturaComercial" | "certificadoOrigen"> = {
  dim: "dim",
  "factura-comercial": "facturaComercial",
  "certificado-origen": "certificadoOrigen",
};

/**
 * Estado del lote para el encabezado: si los hechos leídos (hitos, p. ej. del correo) ya dicen
 * que salió hacia planta o fue recibido, se muestra eso y no el estado atrasado del lote.
 */
function estadoVisibleLote(lote: LoteImportacion): string {
  const derivado = derivarSituacionEmbarque(lote, new Date()).estado;
  return derivado === "En tránsito hacia Ricol" || derivado === "Recibido en planta"
    ? derivado
    : lote.estado;
}

const ESTADOS_TRANSITO_MANUAL = ["En tránsito", "En puerto", "En inspección"];

const loteVacio: CrearLoteInput = {
  blAwb: "",
  contenedor: "",
  precinto: "",
  puertoOrigen: "",
  puertoDestino: "",
  naviera: "",
};

function DetalleOrdenIntl() {
  const { id } = Route.useParams();
  const { user } = useSession();
  return <DetalleOrdenIntlContenido key={(user?.tenantId ?? "sin-empresa") + "/" + id} id={id} />;
}

function DetalleOrdenIntlContenido({ id }: { id: string }) {
  const {
    orden,
    loading,
    error,
    refresh,
    addLote,
    actualizarEmbarqueLote,
    agregarContenedor,
    eliminarContenedor,
    sincronizarTracking,
    actualizarExpediente,
    eliminarDocumentoExpediente,
    descargarDocumentoExpediente,
    eliminarDocumentoOrden,
    descargarDocumentoOrden,
    descargarComprobantePago,
    registrarHito,
    eliminarHito,
    eliminarDocumentoLote,
    descargarDocumentoLote,
    cerrarOrden,
    recibirPreCompraPlanta,
  } = useOrdenCompraIntl(id);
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
  const [loteForm, setLoteForm] = useState<CrearLoteInput>({ ...loteVacio });
  const [guardandoLote, setGuardandoLote] = useState(false);

  const [modalCerrarOpen, setModalCerrarOpen] = useState(false);
  const [justificacionCierre, setJustificacionCierre] = useState("");
  const [cerrando, setCerrando] = useState(false);
  const [errorCierre, setErrorCierre] = useState<string | null>(null);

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

  const descripcionItem = (itemId: string) =>
    orden.items.find((i) => i.id === itemId)?.descripcion ?? "—";

  const handleAgregarLote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loteForm.blAwb || !loteForm.puertoOrigen || !loteForm.puertoDestino) return;
    setGuardandoLote(true);
    try {
      await addLote(loteForm);
      toast.success("Lote registrado.");
      setModalLoteOpen(false);
      setLoteForm({ ...loteVacio });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No fue posible registrar el lote.");
    } finally {
      setGuardandoLote(false);
    }
  };

  const handleVerComprobante = async (pagoId: string) => {
    try {
      const blob = await descargarComprobantePago(pagoId);
      window.open(URL.createObjectURL(blob), "_blank");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No fue posible abrir el comprobante.");
    }
  };

  const handleCerrar = async (forzar: boolean) => {
    setCerrando(true);
    setErrorCierre(null);
    try {
      await cerrarOrden(forzar ? { forzar: true, justificacion: justificacionCierre } : undefined);
      toast.success("Importación cerrada.");
      setModalCerrarOpen(false);
      setJustificacionCierre("");
    } catch (err: unknown) {
      setErrorCierre(err instanceof Error ? err.message : "No fue posible cerrar la importación.");
    } finally {
      setCerrando(false);
    }
  };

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
          <ImportacionResumen orden={orden} />
          <ImportacionProgreso orden={orden} />
          <ResumenEjecutivoImportacion orden={orden} />
          <ImportacionAccionesPendientes orden={orden} />

          {orden.proveedor && orden.proveedor.requisitos.length > 0 && (
            <div className="panel bg-white border-slate-200 rounded-lg overflow-hidden shadow-2xs">
              <div className="border-b border-slate-200 p-4 bg-slate-50/80">
                <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                  Requisitos del Proveedor
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Vigentes hoy para {orden.proveedor.nombre} — administrados en Importaciones →
                  Proveedores y Requisitos.
                </p>
              </div>
              <ul className="divide-y divide-slate-100">
                {orden.proveedor.requisitos.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
                    <Badge
                      variant="outline"
                      className="border-slate-300 bg-slate-50 text-slate-600 text-xs"
                    >
                      {r.tipo}
                    </Badge>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-slate-800 truncate">{r.nombre}</p>
                      {r.descripcion && (
                        <p className="text-xs text-slate-500 truncate">{r.descripcion}</p>
                      )}
                    </div>
                    {r.obligatorio && (
                      <Badge
                        variant="outline"
                        className="border-slate-300 bg-slate-900 text-white text-xs shrink-0"
                      >
                        Obligatorio
                      </Badge>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!orden.proveedor && (
            <p className="text-xs text-slate-500">
              Proveedor no vinculado al catálogo — sin requisitos asociados.
            </p>
          )}
        </TabsContent>

        {/* MERCANCÍA */}
        <TabsContent value="mercancia" className="space-y-4">
          <ImportacionMercanciaResumen orden={orden} />
          <div className="panel bg-white border-slate-200 rounded-lg overflow-hidden shadow-2xs">
            <div className="border-b border-slate-200 p-4 bg-slate-50/80">
              <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                Ítems de la Orden
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Cantidad comercial y peso físico son datos distintos del ítem.
              </p>
            </div>
            <Table>
              <TableHeader className="bg-slate-100/80">
                <TableRow className="hover:bg-slate-100/80">
                  <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3">
                    Descripción
                  </TableHead>
                  <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3 text-right">
                    Cantidad (comercial)
                  </TableHead>
                  <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3 text-right">
                    Peso físico
                  </TableHead>
                  <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3 text-right">
                    Valor FOB unit.
                  </TableHead>
                  <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3 text-right">
                    Subtotal FOB
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="text-slate-800 font-medium">
                {orden.items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="px-4 py-2.5">
                      {item.descripcion}
                      {puedeCrear &&
                        orden.estado !== "Anulada" &&
                        !item.itemRowId &&
                        item.unidadMedida && (
                          <VincularItemSiesa
                            item={item}
                            onGuardado={() => refresh({ silencioso: true })}
                          />
                        )}
                    </TableCell>
                    <TableCell className="px-4 py-2.5 text-right font-mono">
                      {formatCantidad(item.cantidad, item.unidadMedida)}
                    </TableCell>
                    <TableCell className="px-4 py-2.5 text-right font-mono text-slate-500">
                      {item.pesoKg != null ? formatCantidadPeso(item.pesoKg, "KG") : "—"}
                    </TableCell>
                    <TableCell className="num px-4 py-2.5 text-right">
                      {dineroConCentavos(item.valorUnitarioFob, orden.moneda)}
                    </TableCell>
                    <TableCell className="num px-4 py-2.5 text-right font-bold">
                      {dineroConCentavos(item.cantidad * item.valorUnitarioFob, orden.moneda, 2, 2)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        {/* DOCUMENTOS */}
        <TabsContent value="documentos" className="space-y-4">
          <div className="panel bg-white border-slate-200 rounded-lg overflow-hidden shadow-2xs">
            <div className="border-b border-slate-200 p-4 bg-slate-50/80">
              <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                Documentos
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Se adjuntan automáticamente desde los correos de la importación.
              </p>
            </div>
            <div className="p-4">
              {orden.documentos.length === 0 && !puedeCrear ? (
                <EstadoVacioPestana
                  titulo="Sin documentos"
                  descripcion="Todavía no ha llegado ningún documento de esta orden por correo."
                />
              ) : (
                <DocumentosInicialesPanel
                  ordenId={orden.id}
                  documentos={orden.documentos}
                  canManage={puedeCrear}
                  puedeAsociarEmbarque={puedeGestionarTransito}
                  puedeVerCorreos={hasPermission(user, PERMISOS_SISTEMA.IMPORTACIONES_CORREOS_VER)}
                  onAsociado={() => refresh({ silencioso: true })}
                  onEliminar={eliminarDocumentoOrden}
                  onDescargar={descargarDocumentoOrden}
                />
              )}
            </div>
          </div>
        </TabsContent>

        {/* EMBARQUES */}
        <TabsContent value="embarques" className="space-y-4">
          <div className="panel bg-white border-slate-200 rounded-lg overflow-hidden shadow-2xs">
            <div className="flex items-center justify-between border-b border-slate-200 p-4 bg-slate-50/80">
              <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide flex items-center gap-2">
                <Ship className="h-3.5 w-3.5" /> Lotes de Embarque
              </h3>
              {puedeCrear && orden.estado !== "Anulada" && orden.estado !== "Cerrada" && (
                <Button size="xs" onClick={() => setModalLoteOpen(true)} className="h-7 text-xs">
                  <Plus className="h-3 w-3 mr-1" /> Registrar Lote
                </Button>
              )}
            </div>

            {orden.lotes.length === 0 ? (
              <EstadoVacioPestana
                titulo="Sin lotes de embarque"
                descripcion="Esta orden no tiene lotes registrados todavía."
                accion={
                  puedeCrear &&
                  orden.estado !== "Anulada" &&
                  orden.estado !== "Cerrada" && (
                    <Button
                      size="xs"
                      onClick={() => setModalLoteOpen(true)}
                      className="h-7 text-xs"
                    >
                      <Plus className="h-3 w-3 mr-1" /> Registrar Lote
                    </Button>
                  )
                }
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {orden.lotes.map((lote) => (
                  <div key={lote.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between flex-wrap gap-2">
                      <div>
                        <p className="text-xs font-bold text-slate-900">BL/AWB {lote.blAwb}</p>
                        <p className="text-xs text-slate-500">
                          {lote.puertoOrigen} → {lote.puertoDestino}
                          {lote.contenedor ? ` · Contenedor ${lote.contenedor}` : ""}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <EstadoBadge estado={estadoVisibleLote(lote)} />
                        {ESTADOS_TRANSITO_MANUAL.includes(lote.estado) &&
                          !loteLlegoAPuerto(lote) &&
                          lote.fechaLlegadaEstimada && (
                            <BarraVencimiento
                              fecha={lote.fechaLlegadaEstimada}
                              etiquetaVencido="Debió llegar"
                              ventanaDias={20}
                            />
                          )}
                      </div>
                    </div>

                    <ResumenEmbarque
                      lote={lote}
                      documentos={orden.documentos}
                      pagos={orden.pagos}
                      puedeRecibir={hasPermission(user, PERMISOS_SISTEMA.IMPORTACIONES_RECIBIR)}
                      onConfirmarRecepcion={async (loteId, fecha) => {
                        try {
                          await recibirPreCompraPlanta(loteId, fecha);
                          toast.success("Recepción en planta registrada.");
                        } catch (err: unknown) {
                          toast.error(
                            err instanceof Error
                              ? err.message
                              : "No fue posible registrar la recepción.",
                          );
                        }
                      }}
                    />

                    {lote.costeos.length > 0 && (
                      <div className="rounded-md border border-slate-200 overflow-hidden">
                        <Table>
                          <TableHeader className="bg-slate-50">
                            <TableRow className="hover:bg-slate-50">
                              <TableHead className="text-slate-600 font-bold px-3 py-2">
                                Ítem
                              </TableHead>
                              <TableHead className="text-slate-600 font-bold px-3 py-2 text-right">
                                Costo total COP
                              </TableHead>
                              <TableHead className="text-slate-600 font-bold px-3 py-2 text-right">
                                Costo unitario COP
                              </TableHead>
                              <TableHead className="text-slate-600 font-bold px-3 py-2 text-right">
                                Dif. cambio COP
                              </TableHead>
                              <TableHead className="text-slate-600 font-bold px-3 py-2">
                                Tipo
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {lote.costeos.map((c) => (
                              <TableRow key={c.id}>
                                <TableCell className="px-3 py-2">
                                  {descripcionItem(c.itemId)}
                                </TableCell>
                                <TableCell className="num px-3 py-2 text-right font-bold">
                                  {money(c.costoTotalCop, "COP")}
                                </TableCell>
                                <TableCell className="num px-3 py-2 text-right">
                                  {money(c.costoUnitarioCop, "COP")}
                                </TableCell>
                                <TableCell className="num px-3 py-2 text-right">
                                  {money(c.diferenciaCambioCop, "COP")}
                                </TableCell>
                                <TableCell className="px-3 py-2">
                                  <EstadoBadge
                                    estado={c.esProvisional ? "Pendiente" : "Aprobada"}
                                  />
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    )}

                    <EmbarqueTrackingPanel
                      lote={lote}
                      canManage={puedeGestionarTransito}
                      onEditar={actualizarEmbarqueLote}
                      onAgregarContenedor={agregarContenedor}
                      onEliminarContenedor={eliminarContenedor}
                      onSincronizar={sincronizarTracking}
                    />

                    <HitosLotePanel
                      lote={lote}
                      canManage={puedeGestionarTransito}
                      onRegistrar={registrarHito}
                      onEliminar={eliminarHito}
                    />

                    <DocumentosLotePanel
                      lote={lote}
                      canManage={puedeGestionarTransito}
                      onEliminar={eliminarDocumentoLote}
                      onDescargar={descargarDocumentoLote}
                    />

                    <ExpedienteAduaneroPanel
                      lote={lote}
                      canManage={puedeGestionarTransito}
                      onActualizar={actualizarExpediente}
                      onEliminarDocumento={eliminarDocumentoExpediente}
                      onDescargarDocumento={descargarDocumentoExpediente}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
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
          <div className="panel bg-white border-slate-200 rounded-lg overflow-hidden shadow-2xs">
            <div className="flex items-center justify-between border-b border-slate-200 p-4 bg-slate-50/80">
              <div>
                <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide">Pagos</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Anticipos, saldos, impuestos y demás obligaciones asociadas a esta importación.
                </p>
                <p className="text-xs font-semibold text-slate-600 mt-0.5">
                  {orden.pagos.length} pago(s) ·{" "}
                  {orden.pagos.filter((p) => p.estado === "Pagado").length} pagado(s) ·{" "}
                  {orden.pagos.filter((p) => p.estado === "Pendiente").length} pendiente(s)
                </p>
              </div>
            </div>
            <div className="p-4">
              {orden.pagos.length === 0 ? (
                <EstadoVacioPestana
                  titulo="Sin pagos"
                  descripcion="No se han registrado pagos u obligaciones para esta importación."
                />
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader className="bg-slate-100/80">
                      <TableRow className="hover:bg-slate-100/80">
                        <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold">
                          Concepto
                        </TableHead>
                        <TableHead className="text-right text-xs uppercase tracking-wider text-slate-600 font-bold">
                          Valor
                        </TableHead>
                        <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold">
                          Estado
                        </TableHead>
                        <TableHead className="text-right text-xs uppercase tracking-wider text-slate-600 font-bold">
                          Acción
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {orden.pagos.map((p) => (
                        <TableRow key={p.id}>
                          <TableCell className="text-xs font-semibold text-slate-800">
                            {p.concepto}
                            {(() => {
                              const f = facturaDelPago(p.concepto, orden.documentos);
                              return f ? (
                                <span className="block text-xs font-normal text-slate-500">
                                  Factura recibida por correo el{" "}
                                  {new Date(f.fechaRecepcion).toLocaleDateString("es-CO", {
                                    day: "2-digit",
                                    month: "short",
                                    year: "numeric",
                                    timeZone: "UTC",
                                  })}
                                </span>
                              ) : null;
                            })()}
                          </TableCell>
                          <TableCell className="num text-right text-xs text-slate-700">
                            {money(p.valor, p.moneda)}
                          </TableCell>
                          <TableCell>
                            {p.estado === "Pagado" ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-estado-success-border bg-estado-success-bg px-2 py-0.5 text-xs font-bold text-estado-success-fg">
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Pagado
                              </span>
                            ) : (
                              <EstadoBadge estado={p.estado} />
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            {p.comprobante && (
                              <Button
                                size="xs"
                                variant="outline"
                                onClick={() => handleVerComprobante(p.id)}
                                className="mr-1 h-7 text-xs"
                                title={p.comprobante.nombre}
                              >
                                Comprobante
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          </div>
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

      {/* MODAL REGISTRAR LOTE */}
      <Dialog
        open={modalLoteOpen}
        onOpenChange={(open) => {
          setModalLoteOpen(open);
          if (!open) setLoteForm({ ...loteVacio });
        }}
      >
        <DialogContent className="sm:max-w-md bg-white border-slate-200">
          <DialogHeader>
            <DialogTitle className="text-slate-900 font-bold">
              Registrar Lote de Embarque
            </DialogTitle>
            <DialogDescription className="text-slate-500">
              Trazabilidad desde puerto de origen (BL/AWB, contenedor).
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAgregarLote} className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">BL / AWB *</Label>
              <Input
                required
                value={loteForm.blAwb}
                onChange={(e) => setLoteForm({ ...loteForm, blAwb: e.target.value })}
                className="h-9 text-xs border-slate-300"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">Contenedor</Label>
                <Input
                  value={loteForm.contenedor}
                  onChange={(e) => setLoteForm({ ...loteForm, contenedor: e.target.value })}
                  className="h-9 text-xs border-slate-300"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">Precinto</Label>
                <Input
                  value={loteForm.precinto}
                  onChange={(e) => setLoteForm({ ...loteForm, precinto: e.target.value })}
                  className="h-9 text-xs border-slate-300"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">Puerto de Origen *</Label>
                <Input
                  required
                  value={loteForm.puertoOrigen}
                  onChange={(e) => setLoteForm({ ...loteForm, puertoOrigen: e.target.value })}
                  className="h-9 text-xs border-slate-300"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">Puerto de Destino *</Label>
                <Input
                  required
                  value={loteForm.puertoDestino}
                  onChange={(e) => setLoteForm({ ...loteForm, puertoDestino: e.target.value })}
                  className="h-9 text-xs border-slate-300"
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">Naviera</Label>
              <Input
                value={loteForm.naviera}
                onChange={(e) => setLoteForm({ ...loteForm, naviera: e.target.value })}
                className="h-9 text-xs border-slate-300"
              />
            </div>
            <DialogFooter className="mt-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setModalLoteOpen(false)}
                disabled={guardandoLote}
              >
                Cancelar
              </Button>
              <Button type="submit" size="sm" disabled={guardandoLote}>
                {guardandoLote ? "Guardando..." : "Registrar Lote"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL CERRAR IMPORTACIÓN */}
      <Dialog
        open={modalCerrarOpen}
        onOpenChange={(open) => {
          setModalCerrarOpen(open);
          if (!open) {
            setJustificacionCierre("");
            setErrorCierre(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md bg-white border-slate-200">
          <DialogHeader>
            <DialogTitle className="text-slate-900 font-bold">Cerrar importación</DialogTitle>
            <DialogDescription className="text-slate-500">
              El sistema verifica: todos los lotes nacionalizados, costeo definitivo en todos los
              ítems, y sin novedades de prioridad alta abiertas.
            </DialogDescription>
          </DialogHeader>
          {errorCierre && (
            <div className="rounded-lg border border-estado-warning-border bg-estado-warning-bg p-3 text-xs text-estado-warning-fg">
              {errorCierre}
              <p className="mt-2 font-semibold">
                Si de todos modos necesitas cerrarla, escribe una justificación abajo y usa "Forzar
                cierre".
              </p>
            </div>
          )}
          <div className="space-y-1 py-2">
            <Label className="text-xs font-semibold text-slate-700">
              Justificación (solo si forzás el cierre)
            </Label>
            <Textarea
              value={justificacionCierre}
              onChange={(e) => setJustificacionCierre(e.target.value)}
              rows={3}
              className="text-xs border-slate-300"
            />
          </div>
          <DialogFooter className="mt-2 flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setModalCerrarOpen(false)}
              disabled={cerrando}
            >
              Cancelar
            </Button>
            {errorCierre && (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => handleCerrar(true)}
                disabled={cerrando || !justificacionCierre.trim()}
              >
                {cerrando ? "Cerrando..." : "Forzar cierre"}
              </Button>
            )}
            <Button type="button" size="sm" onClick={() => handleCerrar(false)} disabled={cerrando}>
              {cerrando ? "Verificando..." : "Cerrar importación"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}

interface DocumentosInicialesPanelProps {
  ordenId: string;
  documentos: {
    id: string;
    tipo: string;
    nombreOriginal: string;
    mime: string;
    tamano: number;
    subidoPorNombre: string | null;
    createdAt: string;
    origen?: string | null;
    origenFecha?: string | null;
    datosExtraidos?: DatosExtraidosDocumento | null;
  }[];
  canManage: boolean;
  /** Asociar a embarque exige IMPORTACIONES_GESTIONAR_TRANSITO (no el permiso de crear). */
  puedeAsociarEmbarque: boolean;
  puedeVerCorreos: boolean;
  onAsociado: () => void;
  onEliminar: (ordenId: string, documentoId: string) => Promise<void>;
  onDescargar: (ordenId: string, documentoId: string) => Promise<Blob>;
}

function DocumentosInicialesPanel({
  ordenId,
  documentos,
  canManage,
  puedeAsociarEmbarque,
  puedeVerCorreos,
  onAsociado,
  onEliminar,
  onDescargar,
}: DocumentosInicialesPanelProps) {
  const handleVer = async (documentoId: string) => {
    try {
      const blob = await onDescargar(ordenId, documentoId);
      window.open(URL.createObjectURL(blob), "_blank");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No fue posible abrir el documento.");
    }
  };

  const handleEliminar = async (documentoId: string, nombre: string) => {
    if (
      !(await confirmar({
        titulo: `¿Eliminar el documento "${nombre}"?`,
        accion: "Eliminar documento",
        destructiva: true,
      }))
    )
      return;
    try {
      await onEliminar(ordenId, documentoId);
      toast.success("Documento eliminado.");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error al eliminar el documento.");
    }
  };

  const desdeCorreo = documentos.filter((d) => d.origen === "correo");
  // Subidos antes de que la carga manual se quitara: solo se consultan.
  const manuales = documentos.filter((d) => d.origen !== "correo");

  return (
    <div className="space-y-4">
      <DocumentosCorreoPanel
        ordenId={ordenId}
        documentos={desdeCorreo}
        canManage={canManage}
        puedeAsociarEmbarque={puedeAsociarEmbarque}
        puedeVerCorreos={puedeVerCorreos}
        onAsociado={onAsociado}
        onVer={handleVer}
        onEliminar={handleEliminar}
      />
      {manuales.length > 0 && (
        <section className="space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
            Subidos manualmente
          </h4>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {TIPOS_DOCUMENTO_ORDEN_INTL.map(({ tipo, etiqueta }) => {
              const documentosDeEsteTipo = manuales.filter((d) => d.tipo === etiqueta);
              if (documentosDeEsteTipo.length === 0) return null;
              return (
                <div key={tipo} className="rounded-md border border-slate-200 p-2.5">
                  <p className="text-xs uppercase font-bold text-slate-500">{etiqueta}</p>
                  <ul className="mt-1.5 space-y-1">
                    {documentosDeEsteTipo.map((d) => (
                      <li key={d.id} className="flex items-center justify-between gap-1.5">
                        <button
                          type="button"
                          className="truncate text-left text-xs text-blue-700 hover:underline"
                          onClick={() => handleVer(d.id)}
                          title={d.nombreOriginal}
                        >
                          {d.nombreOriginal}
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            className="shrink-0 text-slate-500 hover:text-red-600"
                            onClick={() => handleEliminar(d.id, d.nombreOriginal)}
                            title="Eliminar"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

interface DocumentosLotePanelProps {
  lote: LoteImportacion;
  canManage: boolean;
  onEliminar: (loteId: string, documentoId: string) => Promise<void>;
  onDescargar: (loteId: string, documentoId: string) => Promise<Blob>;
}

/** B/L o AWB, certificado de análisis (COA) y otros documentos del lote. Solo
 * almacena archivos: la obligatoriedad de cada uno no está definida. */
function DocumentosLotePanel({
  lote,
  canManage,
  onEliminar,
  onDescargar,
}: DocumentosLotePanelProps) {
  const documentos: DocumentoLote[] = lote.documentos ?? [];

  const handleVer = async (documentoId: string) => {
    try {
      const blob = await onDescargar(lote.id, documentoId);
      window.open(URL.createObjectURL(blob), "_blank");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No fue posible abrir el documento.");
    }
  };

  const handleEliminar = async (documentoId: string, nombre: string) => {
    if (
      !(await confirmar({
        titulo: `¿Eliminar el documento "${nombre}"?`,
        accion: "Eliminar documento",
        destructiva: true,
      }))
    )
      return;
    try {
      await onEliminar(lote.id, documentoId);
      toast.success("Documento eliminado.");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error al eliminar el documento.");
    }
  };

  return (
    <div className="rounded-md border border-slate-200 p-3 space-y-2">
      <div>
        <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600">
          Documentos del lote
        </h4>
        <p className="text-xs text-slate-500">
          La factura comercial, la DIM y el certificado de origen quedan en el expediente aduanero.
          Aquí no se valida obligatoriedad.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {TIPOS_DOCUMENTO_LOTE.map(({ tipo, etiqueta }) => {
          const deEsteTipo = documentos.filter((d) => d.tipo === etiqueta);
          return (
            <div key={tipo} className="rounded-md border border-slate-200 p-2.5">
              <p className="text-xs uppercase font-bold text-slate-500">{etiqueta}</p>
              {deEsteTipo.length === 0 ? (
                <p className="mt-1.5 text-xs text-slate-500">Sin documentos.</p>
              ) : (
                <ul className="mt-1.5 space-y-1">
                  {deEsteTipo.map((d) => (
                    <li key={d.id} className="flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        className="truncate text-left text-xs text-blue-700 hover:underline"
                        onClick={() => handleVer(d.id)}
                        title={d.nombreOriginal}
                      >
                        {d.nombreOriginal}
                      </button>
                      {canManage && (
                        <button
                          type="button"
                          className="shrink-0 text-slate-500 hover:text-red-600"
                          onClick={() => handleEliminar(d.id, d.nombreOriginal)}
                          title="Eliminar"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface DocumentoExpedienteSlotProps {
  loteId: string;
  tipo: TipoDocumentoExpediente;
  etiqueta: string;
  archivo: { nombre: string; mime: string | null; tamano: number | null } | null;
  canManage: boolean;
  onEliminar: (loteId: string, tipo: TipoDocumentoExpediente) => Promise<void>;
  onDescargar: (loteId: string, tipo: TipoDocumentoExpediente) => Promise<Blob>;
}

function DocumentoExpedienteSlot({
  loteId,
  tipo,
  etiqueta,
  archivo,
  canManage,
  onEliminar,
  onDescargar,
}: DocumentoExpedienteSlotProps) {
  const handleVer = async () => {
    try {
      const blob = await onDescargar(loteId, tipo);
      window.open(URL.createObjectURL(blob), "_blank");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No fue posible abrir el documento.");
    }
  };

  const handleEliminar = async () => {
    if (
      !(await confirmar({
        titulo: `¿Eliminar el documento "${etiqueta}"?`,
        accion: "Eliminar documento",
        destructiva: true,
      }))
    )
      return;
    try {
      await onEliminar(loteId, tipo);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error al eliminar el documento.");
    }
  };

  return (
    <div className="rounded-md border border-slate-200 p-2.5">
      <p className="text-xs uppercase font-bold text-slate-500">{etiqueta}</p>
      {archivo ? (
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <p className="truncate text-xs text-slate-700">{archivo.nombre}</p>
          <div className="flex shrink-0 gap-1">
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-6 px-2 text-xs"
              onClick={handleVer}
            >
              Ver
            </Button>
            {canManage && (
              <Button
                type="button"
                size="xs"
                variant="destructive"
                className="h-6 px-2 text-xs"
                onClick={handleEliminar}
              >
                Eliminar
              </Button>
            )}
          </div>
        </div>
      ) : (
        <p className="mt-1.5 text-xs text-slate-500">Sin adjuntar</p>
      )}
    </div>
  );
}

// Mismo catálogo EXACTO que EVENTOS_CONTENEDOR_VALIDOS en
// maritime-tracking-provider.ts — se usa también como la línea de tiempo
// operacional del embarque (§6/§7 de la especificación): el evento más
// avanzado entre todos los contenedores del lote define "dónde va" el
// embarque. Sin datos de contenedores todavía, el timeline simplemente no
// tiene nada que marcar como completado — nunca se inventa un estado.
const EVENTOS_CONTENEDOR_ORDEN: EventoContenedorTipo[] = [
  "BOOKED",
  "GATE_IN",
  "LOADED",
  "DEPARTED",
  "TRANSSHIPMENT",
  "ARRIVED_PORT",
  "DISCHARGED",
  "DELIVERED",
];
const ETIQUETA_EVENTO_CONTENEDOR: Record<EventoContenedorTipo, string> = {
  BOOKED: "Booking confirmado",
  GATE_IN: "Contenedor en puerto de origen",
  LOADED: "Carga realizada",
  DEPARTED: "Buque zarpó",
  TRANSSHIPMENT: "Transbordo",
  ARRIVED_PORT: "Arribo a puerto",
  DISCHARGED: "Descarga",
  DELIVERED: "Entrega",
};

interface EmbarqueTrackingPanelProps {
  lote: LoteImportacion;
  canManage: boolean;
  onEditar: (loteId: string, data: ActualizarEmbarqueInput) => Promise<void>;
  onAgregarContenedor: (loteId: string, numero: string) => Promise<void>;
  onEliminarContenedor: (loteId: string, contenedorId: string) => Promise<void>;
  onSincronizar: (loteId: string) => Promise<void>;
}

function EmbarqueTrackingPanel({
  lote,
  canManage,
  onEditar,
  onAgregarContenedor,
  onEliminarContenedor,
  onSincronizar,
}: EmbarqueTrackingPanelProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    booking: lote.booking ?? "",
    forwarder: lote.forwarder ?? "",
    buqueNombre: lote.buque?.nombre ?? "",
    buqueImo: lote.buque?.imo ?? "",
    buqueMmsi: lote.buque?.mmsi ?? "",
  });
  const [guardando, setGuardando] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  const [nuevoContenedor, setNuevoContenedor] = useState("");
  const [agregandoContenedor, setAgregandoContenedor] = useState(false);

  const abrirEditar = () => {
    setForm({
      booking: lote.booking ?? "",
      forwarder: lote.forwarder ?? "",
      buqueNombre: lote.buque?.nombre ?? "",
      buqueImo: lote.buque?.imo ?? "",
      buqueMmsi: lote.buque?.mmsi ?? "",
    });
    setModalOpen(true);
  };

  const handleGuardar = async () => {
    setGuardando(true);
    try {
      await onEditar(lote.id, form);
      toast.success("Datos de embarque actualizados.");
      setModalOpen(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error al actualizar el embarque.");
    } finally {
      setGuardando(false);
    }
  };

  const handleSincronizar = async () => {
    setSincronizando(true);
    try {
      await onSincronizar(lote.id);
      toast.success("Tracking sincronizado.");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error al sincronizar el tracking.");
    } finally {
      setSincronizando(false);
    }
  };

  const handleAgregarContenedor = async () => {
    if (!nuevoContenedor.trim()) return;
    setAgregandoContenedor(true);
    try {
      await onAgregarContenedor(lote.id, nuevoContenedor.trim());
      setNuevoContenedor("");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error al agregar el contenedor.");
    } finally {
      setAgregandoContenedor(false);
    }
  };

  const tieneAlgoDeEmbarque =
    lote.booking ||
    lote.buque ||
    lote.contenedores.length > 0 ||
    lote.tracking.estado !== "PENDIENTE";
  if (!tieneAlgoDeEmbarque && !canManage) return null;

  // Etapa más avanzada entre todos los contenedores — ver comentario en
  // EVENTOS_CONTENEDOR_ORDEN. -1 = ningún contenedor con eventos todavía.
  const indiceActual = lote.contenedores.reduce((max, c) => {
    const idx = c.ultimoEvento ? EVENTOS_CONTENEDOR_ORDEN.indexOf(c.ultimoEvento) : -1;
    return Math.max(max, idx);
  }, -1);

  return (
    <div className="rounded-md border border-slate-200 p-3 space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">
          <Anchor className="h-3.5 w-3.5" /> Embarque
        </h4>
        <div className="flex items-center gap-1.5">
          {canManage && (lote.buque?.imo || lote.buque?.mmsi) && (
            <Button
              size="xs"
              variant="outline"
              disabled={sincronizando}
              onClick={handleSincronizar}
              className="h-7 text-xs font-bold gap-1"
            >
              <RefreshCw className={cn("h-3 w-3", sincronizando && "animate-spin")} />
              {sincronizando ? "Sincronizando..." : "Sincronizar ahora"}
            </Button>
          )}
          {canManage && (
            <Button size="xs" variant="outline" onClick={abrirEditar} className="h-7 text-xs">
              Editar
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="text-xs uppercase font-bold text-slate-500">Buque</p>
          <p className="mt-0.5 text-xs font-semibold text-slate-800">
            {lote.buque?.nombre || "Sin configurar"}
          </p>
          {(lote.buque?.imo || lote.buque?.mmsi) && (
            <p className="text-xs text-slate-500">
              {lote.buque?.imo && `IMO ${lote.buque.imo}`}
              {lote.buque?.imo && lote.buque?.mmsi && " · "}
              {lote.buque?.mmsi && `MMSI ${lote.buque.mmsi}`}
            </p>
          )}
        </div>
        <div>
          <p className="text-xs uppercase font-bold text-slate-500">Booking / Forwarder</p>
          <p className="mt-0.5 text-xs font-semibold text-slate-800">{lote.booking || "—"}</p>
          {lote.forwarder && <p className="text-xs text-slate-500">{lote.forwarder}</p>}
        </div>
        <div>
          <p className="text-xs uppercase font-bold text-slate-500">ETA proveedor / ETA actual</p>
          <p className="mt-0.5 text-xs font-semibold text-slate-800">
            {lote.fechaLlegadaEstimada
              ? new Date(lote.fechaLlegadaEstimada).toLocaleDateString("es-CO")
              : "—"}
            {lote.tracking.etaActual &&
              ` → ${new Date(lote.tracking.etaActual).toLocaleDateString("es-CO")}`}
          </p>
          {lote.tracking.variacionEtaDias != null && lote.tracking.variacionEtaDias !== 0 && (
            <p
              className={cn(
                "flex items-center gap-1 text-xs font-semibold",
                lote.tracking.variacionEtaDias > 0 ? "text-estado-warning-fg" : "text-blue-700",
              )}
            >
              <AlertTriangle className="h-3 w-3" />
              {lote.tracking.variacionEtaDias > 0
                ? `Retraso estimado: ${lote.tracking.variacionEtaDias} día(s)`
                : `Adelanto estimado: ${Math.abs(lote.tracking.variacionEtaDias)} día(s)`}
            </p>
          )}
        </div>
        <div>
          <p className="text-xs uppercase font-bold text-slate-500">Tracking</p>
          <p className="mt-0.5 text-xs font-semibold text-slate-800">
            {
              {
                PENDIENTE: "Sin sincronizar",
                ACTIVO: "Activo",
                SIN_DATOS: "Sin datos del proveedor",
                ERROR: "Error en la última sincronización",
              }[lote.tracking.estado]
            }
          </p>
          {lote.tracking.posicion && (
            <p className="flex items-center gap-1 text-xs text-slate-500">
              <MapPin className="h-3 w-3 shrink-0" />
              {lote.tracking.posicion.velocidadNudos?.toFixed(1)} kn
              {lote.tracking.posicion.fecha &&
                ` · ${new Date(lote.tracking.posicion.fecha).toLocaleString("es-CO")}`}
            </p>
          )}
        </div>
      </div>

      <div>
        <p className="text-xs uppercase font-bold text-slate-500 mb-1">Contenedores</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {lote.contenedores.map((c: ContenedorLote) => (
            <Badge
              key={c.id}
              variant="outline"
              className="border-slate-300 bg-slate-50 text-slate-700 gap-1 pr-1 text-xs"
            >
              {c.numero}
              {c.ultimoEvento && (
                <span className="text-slate-500">
                  · {ETIQUETA_EVENTO_CONTENEDOR[c.ultimoEvento]}
                </span>
              )}
              {canManage && (
                <button
                  type="button"
                  onClick={() => onEliminarContenedor(lote.id, c.id)}
                  aria-label={`Quitar contenedor ${c.numero}`}
                  className="rounded-full p-0.5 hover:bg-slate-200 text-slate-500 hover:text-slate-900"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              )}
            </Badge>
          ))}
          {lote.contenedores.length === 0 && (
            <p className="text-xs text-slate-500">Sin contenedores registrados.</p>
          )}
        </div>
        {canManage && (
          <div className="mt-1.5 flex items-center gap-1.5">
            <Input
              value={nuevoContenedor}
              onChange={(e) => setNuevoContenedor(e.target.value)}
              placeholder='Ej: "MSCU1234567"'
              disabled={agregandoContenedor}
              className="h-8 max-w-[180px] text-xs border-slate-300"
            />
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={handleAgregarContenedor}
              disabled={agregandoContenedor || !nuevoContenedor.trim()}
              className="h-8 text-xs font-bold gap-1"
            >
              <Plus className="h-3 w-3" /> Agregar
            </Button>
          </div>
        )}
      </div>

      {indiceActual >= 0 && (
        <div>
          <p className="text-xs uppercase font-bold text-slate-500 mb-1">
            Línea de tiempo del embarque
          </p>
          <ul className="space-y-0.5">
            {EVENTOS_CONTENEDOR_ORDEN.map((evento, idx) => (
              <li
                key={evento}
                className={cn(
                  "flex items-center gap-1.5 text-xs",
                  idx < indiceActual
                    ? "text-slate-500"
                    : idx === indiceActual
                      ? "font-bold text-slate-900"
                      : "text-slate-500",
                )}
              >
                <span className="w-3 shrink-0 text-center">
                  {idx < indiceActual ? "✓" : idx === indiceActual ? "●" : "○"}
                </span>
                {ETIQUETA_EVENTO_CONTENEDOR[evento]}
              </li>
            ))}
          </ul>
        </div>
      )}

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="bg-white border-slate-200">
          <DialogHeader>
            <DialogTitle className="text-slate-900 font-bold">Editar datos de embarque</DialogTitle>
            <DialogDescription className="text-slate-500">BL/AWB {lote.blAwb}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">Booking</Label>
                <Input
                  value={form.booking}
                  onChange={(e) => setForm({ ...form, booking: e.target.value })}
                  className="h-9 text-xs border-slate-300"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">Forwarder</Label>
                <Input
                  value={form.forwarder}
                  onChange={(e) => setForm({ ...form, forwarder: e.target.value })}
                  className="h-9 text-xs border-slate-300"
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">Nombre del buque</Label>
              <Input
                value={form.buqueNombre}
                onChange={(e) => setForm({ ...form, buqueNombre: e.target.value })}
                className="h-9 text-xs border-slate-300"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">IMO</Label>
                <Input
                  value={form.buqueImo}
                  onChange={(e) => setForm({ ...form, buqueImo: e.target.value })}
                  className="h-9 text-xs border-slate-300"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">MMSI</Label>
                <Input
                  value={form.buqueMmsi}
                  onChange={(e) => setForm({ ...form, buqueMmsi: e.target.value })}
                  className="h-9 text-xs border-slate-300"
                />
              </div>
            </div>
            <p className="text-xs text-slate-500">
              IMO/MMSI identifican el buque ante el proveedor de tracking marítimo — sin al menos
              uno de los dos, el embarque no puede sincronizarse automáticamente.
            </p>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setModalOpen(false)}
              disabled={guardando}
            >
              Cancelar
            </Button>
            <Button type="button" size="sm" onClick={handleGuardar} disabled={guardando}>
              {guardando ? "Guardando..." : "Guardar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

interface ExpedienteAduaneroPanelProps {
  lote: LoteImportacion;
  canManage: boolean;
  onActualizar: (loteId: string, data: ActualizarExpedienteInput) => Promise<void>;
  onEliminarDocumento: (loteId: string, tipo: TipoDocumentoExpediente) => Promise<void>;
  onDescargarDocumento: (loteId: string, tipo: TipoDocumentoExpediente) => Promise<Blob>;
}

function ExpedienteAduaneroPanel({
  lote,
  canManage,
  onActualizar,
  onEliminarDocumento,
  onDescargarDocumento,
}: ExpedienteAduaneroPanelProps) {
  const expediente = lote.expediente;
  const [editando, setEditando] = useState(false);
  const [form, setForm] = useState<ActualizarExpedienteInput>({
    numeroDIM: expediente?.numeroDIM ?? "",
    fechaDIM: expediente?.fechaDIM ? expediente.fechaDIM.slice(0, 10) : "",
    certificadoOrigenTlc: expediente?.certificadoOrigenTlc ?? "",
    fechaLevante: expediente?.fechaLevante ? expediente.fechaLevante.slice(0, 10) : "",
    estado: expediente?.estado ?? "En trámite",
  });
  const [guardando, setGuardando] = useState(false);

  const handleEditar = () => {
    setForm({
      numeroDIM: expediente?.numeroDIM ?? "",
      fechaDIM: expediente?.fechaDIM ? expediente.fechaDIM.slice(0, 10) : "",
      certificadoOrigenTlc: expediente?.certificadoOrigenTlc ?? "",
      fechaLevante: expediente?.fechaLevante ? expediente.fechaLevante.slice(0, 10) : "",
      estado: expediente?.estado ?? "En trámite",
    });
    setEditando(true);
  };

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setGuardando(true);
    try {
      await onActualizar(lote.id, form);
      toast.success("Expediente aduanero actualizado.");
      setEditando(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error al actualizar el expediente.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="rounded-md border border-slate-200 p-3">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600">
          Expediente aduanero
        </h4>
        <div className="flex items-center gap-2">
          {expediente && <EstadoBadge estado={expediente.estado} />}
          {canManage && !editando && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-6 px-2 text-xs"
              onClick={handleEditar}
            >
              Editar
            </Button>
          )}
        </div>
      </div>

      {editando ? (
        <form onSubmit={handleGuardar} className="mt-2 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">Número DIM</Label>
              <Input
                value={form.numeroDIM ?? ""}
                onChange={(e) => setForm({ ...form, numeroDIM: e.target.value })}
                className="h-8 text-xs border-slate-300"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">Fecha DIM</Label>
              <Input
                type="date"
                value={form.fechaDIM ?? ""}
                onChange={(e) => setForm({ ...form, fechaDIM: e.target.value })}
                className="h-8 text-xs border-slate-300"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">
                Certificado de origen (TLC)
              </Label>
              <Input
                value={form.certificadoOrigenTlc ?? ""}
                onChange={(e) => setForm({ ...form, certificadoOrigenTlc: e.target.value })}
                className="h-8 text-xs border-slate-300"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">Fecha de levante</Label>
              <Input
                type="date"
                value={form.fechaLevante ?? ""}
                onChange={(e) => setForm({ ...form, fechaLevante: e.target.value })}
                className="h-8 text-xs border-slate-300"
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-700">Estado</Label>
            <Select
              value={form.estado ?? "En trámite"}
              onValueChange={(val) => setForm({ ...form, estado: val })}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="En trámite" className="text-xs">
                  En trámite
                </SelectItem>
                <SelectItem value="Levantado" className="text-xs">
                  Levantado
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => setEditando(false)}
              disabled={guardando}
            >
              Cancelar
            </Button>
            <Button type="submit" size="xs" className="h-7 text-xs" disabled={guardando}>
              {guardando ? "Guardando..." : "Guardar"}
            </Button>
          </div>
        </form>
      ) : (
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
          <div>
            <dt className="text-slate-500">Número DIM</dt>
            <dd className="font-medium text-slate-800">{expediente?.numeroDIM || "—"}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Fecha DIM</dt>
            <dd className="font-medium text-slate-800">
              {expediente?.fechaDIM
                ? new Date(expediente.fechaDIM).toLocaleDateString("es-CO")
                : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Certificado origen (TLC)</dt>
            <dd className="font-medium text-slate-800">
              {expediente?.certificadoOrigenTlc || "—"}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Fecha de levante</dt>
            <dd className="font-medium text-slate-800">
              {expediente?.fechaLevante
                ? new Date(expediente.fechaLevante).toLocaleDateString("es-CO")
                : "—"}
            </dd>
          </div>
        </dl>
      )}

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {TIPOS_DOCUMENTO_EXPEDIENTE.map(({ tipo, etiqueta }) => (
          <DocumentoExpedienteSlot
            key={tipo}
            loteId={lote.id}
            tipo={tipo}
            etiqueta={etiqueta}
            archivo={expediente?.documentos[DOC_KEY[tipo]] ?? null}
            canManage={canManage}
            onEliminar={onEliminarDocumento}
            onDescargar={onDescargarDocumento}
          />
        ))}
      </div>
    </div>
  );
}
