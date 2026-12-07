import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AlertTriangle, ArrowLeft, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/app-shell";
import {
  DatosDespacho,
  HistorialDespacho,
  IndicadorDespacho,
  RecorridoDespacho,
  SeccionDespacho,
} from "@/components/despacho-detalle";
import { EstadoBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  estaAtrasado,
  useDespacho,
  type ActualizarEncabezadoInput,
  type Despacho,
  type EstadoDespacho,
  type DespachoLinea,
} from "@/hooks/use-despachos";
import { useSession } from "@/lib/session-context";
import { hasPermission } from "@/lib/session";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { requirePermisoGuard } from "@/lib/route-guards";
import { formatCantidadPeso, money } from "@/lib/data";
import { calcularAvanceDespacho } from "@/lib/despachos-detalle";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/despachos/$id")({
  beforeLoad: requirePermisoGuard(PERMISOS_SISTEMA.DESPACHOS_VER),
  head: () => ({
    meta: [{ title: "Detalle de Despacho | RicoSoft" }],
  }),
  component: DetalleDespacho,
});

const SIGUIENTES_ESTADOS: Record<EstadoDespacho, EstadoDespacho[]> = {
  RECIBIDO: ["PREPARANDO", "CANCELADO"],
  PREPARANDO: ["PREPARADO", "CANCELADO"],
  PREPARADO: ["PENDIENTE_CARGUE", "CANCELADO"],
  PENDIENTE_CARGUE: ["CARGANDO", "CANCELADO"],
  CARGANDO: ["CARGADO", "CANCELADO"],
  CARGADO: ["DESPACHADO", "CANCELADO"],
  DESPACHADO: ["EN_TRANSITO"],
  EN_TRANSITO: ["ENTREGADO", "ENTREGA_PARCIAL", "DEVUELTO"],
  ENTREGADO: [],
  ENTREGA_PARCIAL: ["DEVUELTO"],
  DEVUELTO: [],
  CANCELADO: [],
};

const TIPOS_NOVEDAD = [
  "PRODUCTO_FALTANTE",
  "DIRECCION_INCORRECTA",
  "CLIENTE_AUSENTE",
  "VEHICULO_NO_DISPONIBLE",
  "MERCANCIA_AVERIADA",
  "ENTREGA_PARCIAL",
  "RECHAZO_CLIENTE",
  "DEVOLUCION",
  "OTRA",
];

function DialogoCambiarEstado({
  estadoActual,
  siguiente,
  lineas,
  abierto,
  onOpenChange,
  onConfirmar,
}: {
  estadoActual: EstadoDespacho;
  siguiente: EstadoDespacho;
  lineas: DespachoLinea[];
  abierto: boolean;
  onOpenChange: (v: boolean) => void;
  onConfirmar: (datos: Record<string, string>) => Promise<void>;
}) {
  const [vehiculoPlaca, setVehiculoPlaca] = useState("");
  const [conductorNombre, setConductorNombre] = useState("");
  const [recibidoPor, setRecibidoPor] = useState("");
  const [observacion, setObservacion] = useState("");
  const [enviando, setEnviando] = useState(false);

  const requiereVehiculo = siguiente === "CARGANDO";
  const requiereRecibidoPor = siguiente === "ENTREGADO" || siguiente === "ENTREGA_PARCIAL";
  const requiereCantidadesConfirmadas =
    siguiente === "ENTREGADO" || siguiente === "ENTREGA_PARCIAL";
  const faltanCantidades =
    requiereCantidadesConfirmadas && lineas.some((l) => l.cantidadEntregada == null);

  const handleConfirmar = async () => {
    setEnviando(true);
    try {
      await onConfirmar({ vehiculoPlaca, conductorNombre, recibidoPor, observacion });
      onOpenChange(false);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog open={abierto} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cambiar a "{siguiente}"</DialogTitle>
          <DialogDescription>
            De {estadoActual} a {siguiente}.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {requiereVehiculo && (
            <>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-slate-500 uppercase">
                  Placa del vehículo
                </Label>
                <Input
                  value={vehiculoPlaca}
                  onChange={(e) => setVehiculoPlaca(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-slate-500 uppercase">
                  Conductor
                </Label>
                <Input
                  value={conductorNombre}
                  onChange={(e) => setConductorNombre(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
            </>
          )}
          {requiereRecibidoPor && (
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold text-slate-500 uppercase">
                Recibido por
              </Label>
              <Input
                value={recibidoPor}
                onChange={(e) => setRecibidoPor(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
          )}
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-slate-500 uppercase">
              Observación (opcional)
            </Label>
            <Input
              value={observacion}
              onChange={(e) => setObservacion(e.target.value)}
              className="h-9 text-xs"
            />
          </div>
          {faltanCantidades && (
            <p className="text-xs font-semibold text-red-600">
              Registra la cantidad entregada de todas las líneas de "Productos" antes de continuar.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button
            onClick={handleConfirmar}
            disabled={
              enviando ||
              faltanCantidades ||
              (requiereVehiculo && (!vehiculoPlaca || !conductorNombre)) ||
              (requiereRecibidoPor && !recibidoPor)
            }
          >
            {enviando ? "Confirmando..." : "Confirmar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogoNovedad({
  abierto,
  onOpenChange,
  onCrear,
}: {
  abierto: boolean;
  onOpenChange: (v: boolean) => void;
  onCrear: (tipo: string, descripcion: string) => Promise<void>;
}) {
  const [tipo, setTipo] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [enviando, setEnviando] = useState(false);

  const handleCrear = async () => {
    if (!tipo || !descripcion) return;
    setEnviando(true);
    try {
      await onCrear(tipo, descripcion);
      onOpenChange(false);
      setTipo("");
      setDescripcion("");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog open={abierto} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Registrar novedad</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-slate-500 uppercase">Tipo</Label>
            <Select value={tipo} onValueChange={setTipo}>
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="Selecciona un tipo" />
              </SelectTrigger>
              <SelectContent>
                {TIPOS_NOVEDAD.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t.replaceAll("_", " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-slate-500 uppercase">
              Descripción
            </Label>
            <Input
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              className="h-9 text-xs"
            />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={handleCrear} disabled={!tipo || !descripcion || enviando}>
            {enviando ? "Registrando..." : "Registrar novedad"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogoResolverNovedad({
  abierto,
  onOpenChange,
  onResolver,
}: {
  abierto: boolean;
  onOpenChange: (v: boolean) => void;
  onResolver: (observacion: string) => Promise<void>;
}) {
  const [observacion, setObservacion] = useState("");
  const [enviando, setEnviando] = useState(false);

  const handleResolver = async () => {
    setEnviando(true);
    try {
      await onResolver(observacion.trim());
      onOpenChange(false);
      setObservacion("");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog open={abierto} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Resolver novedad</DialogTitle>
          <DialogDescription>
            Deja una nota de qué se hizo para resolverla — queda en el historial del despacho.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label className="text-[11px] font-semibold text-slate-500 uppercase">
            Nota de resolución
          </Label>
          <Input
            value={observacion}
            onChange={(e) => setObservacion(e.target.value)}
            placeholder="Ej. Se reenvió el producto faltante al cliente."
            className="h-9 text-xs"
          />
        </div>
        <DialogFooter>
          <Button onClick={handleResolver} disabled={enviando || !observacion.trim()}>
            {enviando ? "Resolviendo..." : "Marcar como resuelta"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const ESTADOS_CON_CORRECCION: EstadoDespacho[] = ["ENTREGADO", "ENTREGA_PARCIAL"];
const ESTADOS_INMUTABLES: EstadoDespacho[] = ["DEVUELTO", "CANCELADO"];

function DialogoEditarEncabezado({
  despacho,
  abierto,
  onOpenChange,
  onGuardar,
}: {
  despacho: Despacho;
  abierto: boolean;
  onOpenChange: (v: boolean) => void;
  onGuardar: (datos: ActualizarEncabezadoInput) => Promise<void>;
}) {
  const [valores, setValores] = useState<Record<string, string>>({});
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const exigeMotivo = ESTADOS_CON_CORRECCION.includes(despacho.estado);

  const campos: { clave: keyof ActualizarEncabezadoInput; etiqueta: string; tipo?: string }[] = [
    { clave: "direccionEntrega", etiqueta: "Dirección de entrega" },
    { clave: "contactoEntrega", etiqueta: "Contacto" },
    { clave: "telefonoContacto", etiqueta: "Teléfono de contacto" },
    { clave: "fechaEntregaEstimada", etiqueta: "Fecha de entrega estimada", tipo: "date" },
    { clave: "vehiculoPlaca", etiqueta: "Placa del vehículo" },
    { clave: "vehiculoTipo", etiqueta: "Tipo de vehículo" },
    { clave: "conductorNombre", etiqueta: "Conductor" },
    { clave: "conductorTelefono", etiqueta: "Teléfono del conductor" },
  ];
  const actual = (clave: string): string => {
    const v = (despacho as unknown as Record<string, unknown>)[clave];
    if (typeof v !== "string") return "";
    return clave === "fechaEntregaEstimada" ? v.slice(0, 10) : v;
  };

  const handleGuardar = async () => {
    const cambios: Record<string, string | null> = {};
    for (const c of campos) {
      const nuevo = valores[c.clave];
      if (nuevo !== undefined && nuevo !== actual(c.clave)) cambios[c.clave] = nuevo.trim() || null;
    }
    if (Object.keys(cambios).length === 0) {
      toast.info("No hay cambios por guardar.");
      return;
    }
    setEnviando(true);
    try {
      await onGuardar({ ...cambios, ...(exigeMotivo ? { motivo: motivo.trim() } : {}) });
      setValores({});
      setMotivo("");
      onOpenChange(false);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog open={abierto} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editar datos del despacho</DialogTitle>
          <DialogDescription>
            Corrige dirección, contacto, fecha estimada, vehículo y conductor. Cada cambio queda en
            el historial.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {campos.map((c) => (
            <div key={c.clave} className="space-y-1">
              <Label className="text-xs">{c.etiqueta}</Label>
              <Input
                type={c.tipo ?? "text"}
                value={valores[c.clave] ?? actual(c.clave)}
                onChange={(e) => setValores((p) => ({ ...p, [c.clave]: e.target.value }))}
                className="h-8 text-xs"
              />
            </div>
          ))}
        </div>
        {exigeMotivo && (
          <div className="space-y-1">
            <Label className="text-xs">Motivo de la corrección (obligatorio)</Label>
            <Input
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              className="h-8 text-xs"
            />
          </div>
        )}
        <DialogFooter>
          <Button onClick={handleGuardar} disabled={enviando || (exigeMotivo && !motivo.trim())}>
            {enviando ? "Guardando..." : "Guardar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogoEliminar({
  abierto,
  onOpenChange,
  referencia,
  onEliminar,
}: {
  abierto: boolean;
  onOpenChange: (v: boolean) => void;
  referencia: string;
  onEliminar: (motivo: string) => Promise<void>;
}) {
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  return (
    <Dialog open={abierto} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Eliminar despacho {referencia}</DialogTitle>
          <DialogDescription>
            Se borran el despacho, sus productos y novedades. El historial queda con el evento de
            eliminación y el motivo. El documento de Siesa no se modifica y podrás volver a crear el
            despacho.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label className="text-xs">Motivo (obligatorio)</Label>
          <Input
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            className="h-8 text-xs"
            autoFocus
          />
        </div>
        <DialogFooter>
          <Button
            variant="destructive"
            disabled={enviando || motivo.trim().length < 3}
            onClick={async () => {
              setEnviando(true);
              try {
                await onEliminar(motivo.trim());
              } finally {
                setEnviando(false);
              }
            }}
          >
            {enviando ? "Eliminando..." : "Eliminar definitivamente"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Texto bajo el campo editable: la unidad, y la equivalencia en toneladas si son kilos ≥ 1.000. */
function textoEquivalencia(valor: string | number | null | undefined, unidad: string | null) {
  const n = Number(valor);
  if (valor === null || valor === undefined || valor === "" || !Number.isFinite(n)) {
    return unidad ? unidad.trim().toLowerCase() : "";
  }
  const u = (unidad ?? "").trim().toUpperCase();
  return u === "KG" && n >= 1000
    ? `kg · = ${formatCantidadPeso(n, "KG")}`
    : (unidad ?? "").trim().toLowerCase();
}

function DetalleDespacho() {
  const navigate = useNavigate();
  const [eliminando, setEliminando] = useState(false);
  const { id } = Route.useParams();
  const { user: sesion } = useSession();
  const puedeGestionar = hasPermission(sesion, PERMISOS_SISTEMA.DESPACHOS_GESTIONAR);
  const {
    detalle,
    loading,
    actualizarEstado,
    actualizarLinea,
    actualizarEncabezado,
    eliminar,
    crearNovedad,
    resolverNovedad,
  } = useDespacho(id);
  const [editando, setEditando] = useState(false);
  const [motivoCorreccion, setMotivoCorreccion] = useState("");
  const [siguienteElegido, setSiguienteElegido] = useState<EstadoDespacho | null>(null);
  const [novedadAbierta, setNovedadAbierta] = useState(false);
  const [novedadAResolver, setNovedadAResolver] = useState<string | null>(null);
  const [guardandoLineaId, setGuardandoLineaId] = useState<string | null>(null);
  const [borrador, setBorrador] = useState<Record<string, string>>({});

  if (loading)
    return (
      <AppShell title="Detalle de Despacho">
        <p className="text-xs text-slate-500">Cargando...</p>
      </AppShell>
    );
  if (!detalle)
    return (
      <AppShell title="Detalle de Despacho">
        <p className="text-xs text-slate-500">Despacho no encontrado.</p>
      </AppShell>
    );

  const { despacho, lineas, novedades, eventos, pedido, alertaCartera } = detalle;
  const siguientes = SIGUIENTES_ESTADOS[despacho.estado];
  const inmutable = ESTADOS_INMUTABLES.includes(despacho.estado);
  const exigeMotivo = ESTADOS_CON_CORRECCION.includes(despacho.estado);

  const handleConfirmarEstado = async (datos: Record<string, string>) => {
    if (!siguienteElegido) return;
    try {
      await actualizarEstado({
        estado: siguienteElegido,
        vehiculoPlaca: datos.vehiculoPlaca || undefined,
        conductorNombre: datos.conductorNombre || undefined,
        recibidoPor: datos.recibidoPor || undefined,
        observacion: datos.observacion || undefined,
      });
      toast.success(`Estado actualizado a "${siguienteElegido}".`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No se pudo actualizar el estado.");
    }
  };

  const handleGuardarCantidad = async (
    linea: DespachoLinea,
    campo: "cantidadPreparada" | "cantidadEntregada",
  ) => {
    const clave = `${linea.id}:${campo}`;
    const valor = borrador[clave];
    const n = Number(valor);
    if (!valor || !Number.isFinite(n) || n < 0) {
      toast.error("Ingresa una cantidad válida (número mayor o igual a 0).");
      return;
    }
    if (n > Number(linea.cantidadSolicitada)) {
      toast.error("No puede superar la cantidad solicitada (sí puede ser menor).");
      return;
    }
    if (exigeMotivo && !motivoCorreccion.trim()) {
      toast.error("Indica el motivo de la corrección de un despacho ya entregado.");
      return;
    }
    setGuardandoLineaId(clave);
    try {
      await actualizarLinea(linea.id, {
        [campo]: n,
        ...(exigeMotivo ? { motivo: motivoCorreccion.trim() } : {}),
      });
      toast.success("Cantidad registrada.");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No se pudo registrar la cantidad.");
    } finally {
      setGuardandoLineaId(null);
    }
  };

  const handleResolverNovedad = async (observacion: string) => {
    if (!novedadAResolver) return;
    try {
      await resolverNovedad(novedadAResolver, observacion);
      toast.success("Novedad resuelta.");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No se pudo resolver la novedad.");
    }
  };

  const avance = calcularAvanceDespacho(lineas);
  const novedadesAbiertas = novedades.filter((n) => n.estado === "ABIERTA").length;
  const fecha = (v: string | null) => (v ? new Date(v).toLocaleDateString("es-CO") : null);
  const atrasado = estaAtrasado(despacho);
  const docRef = despacho.siesaDocReferencia ?? String(despacho.siesaDocRowId);
  const origen = despacho.origenTipo === "REMISION" ? "Remisión" : "Factura";

  return (
    <AppShell title="Detalle de Despacho" description={`${despacho.clienteNombre} — ${docRef}`}>
      <Link
        to="/despachos"
        className="mb-4 inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Volver a Despachos
      </Link>

      {/* Encabezado */}
      <div className="panel mb-4 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">{despacho.clienteNombre}</h2>
              <EstadoBadge estado={despacho.estado} />
              {atrasado && (
                <span className="rounded bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                  Atrasado
                </span>
              )}
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
              {despacho.clienteNit && <span>NIT {despacho.clienteNit}</span>}
              <span>
                {origen} Siesa <span className="font-semibold text-slate-700">{docRef}</span>
              </span>
              {pedido && (
                <Link
                  to="/comercial/pedidos/$id"
                  params={{ id: pedido.id }}
                  className="font-semibold text-blue-700 hover:underline"
                >
                  Pedido {pedido.erpNumero ?? pedido.numero}
                </Link>
              )}
              <span>Creado {new Date(despacho.createdAt).toLocaleDateString("es-CO")}</span>
            </p>
          </div>
          {puedeGestionar && (
            <div className="flex flex-wrap items-center gap-2">
              {!inmutable && (
                <Button size="sm" variant="outline" onClick={() => setEditando(true)}>
                  <Pencil className="mr-1 h-3.5 w-3.5" /> Editar
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => setNovedadAbierta(true)}>
                <AlertTriangle className="mr-1 h-3.5 w-3.5" /> Novedad
              </Button>
              <Button size="sm" variant="outline" onClick={() => setEliminando(true)}>
                <Trash2 className="mr-1 h-3.5 w-3.5" /> Eliminar
              </Button>
              {siguientes.length > 0 && (
                <Select value="" onValueChange={(v) => setSiguienteElegido(v as EstadoDespacho)}>
                  <SelectTrigger className="h-8 w-44 text-xs">
                    <SelectValue placeholder="Cambiar estado" />
                  </SelectTrigger>
                  <SelectContent>
                    {siguientes.map((e) => (
                      <SelectItem key={e} value={e}>
                        {e}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}
        </div>

        <div className="mt-5 overflow-x-auto pb-1">
          {despacho.estado === "CANCELADO" ? (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
              Despacho cancelado. No admite más cambios.
            </p>
          ) : (
            <RecorridoDespacho estado={despacho.estado} eventos={eventos} />
          )}
        </div>
      </div>

      {(atrasado || alertaCartera) && (
        <div className="mb-4 space-y-2">
          {atrasado && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              Atrasado: la entrega estimada era el {fecha(despacho.fechaEntregaEstimada)} y el
              despacho sigue en {despacho.estado}.
            </div>
          )}
          {alertaCartera && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Alerta de cartera (informativa, no bloquea el despacho):{" "}
              {alertaCartera.bloqueado && "el cliente figura con bloqueo de crédito; "}
              cartera vencida {money(alertaCartera.carteraVencida)}
              {alertaCartera.diasPromedioVencido != null &&
                ` (promedio ${alertaCartera.diasPromedioVencido} días)`}
              . Dato de Siesa leído el {fecha(alertaCartera.actualizadoEn)}.
            </div>
          )}
        </div>
      )}

      <DialogoEliminar
        abierto={eliminando}
        onOpenChange={setEliminando}
        referencia={docRef}
        onEliminar={async (motivo) => {
          try {
            await eliminar(motivo);
            toast.success("Despacho eliminado.");
            await navigate({ to: "/despachos" });
          } catch (err: unknown) {
            toast.error(err instanceof Error ? err.message : "No se pudo eliminar el despacho.");
          }
        }}
      />
      <DialogoEditarEncabezado
        despacho={despacho}
        abierto={editando}
        onOpenChange={setEditando}
        onGuardar={async (datos) => {
          try {
            await actualizarEncabezado(datos);
            toast.success("Datos del despacho actualizados.");
          } catch (err: unknown) {
            toast.error(err instanceof Error ? err.message : "No se pudo actualizar el despacho.");
            throw err;
          }
        }}
      />
      {siguienteElegido && (
        <DialogoCambiarEstado
          estadoActual={despacho.estado}
          siguiente={siguienteElegido}
          lineas={lineas}
          abierto={!!siguienteElegido}
          onOpenChange={(v) => !v && setSiguienteElegido(null)}
          onConfirmar={handleConfirmarEstado}
        />
      )}
      <DialogoNovedad
        abierto={novedadAbierta}
        onOpenChange={setNovedadAbierta}
        onCrear={async (tipo, descripcion) => {
          try {
            await crearNovedad(tipo, descripcion);
            toast.success("Novedad registrada.");
          } catch (err: unknown) {
            toast.error(err instanceof Error ? err.message : "No se pudo registrar la novedad.");
          }
        }}
      />
      <DialogoResolverNovedad
        abierto={!!novedadAResolver}
        onOpenChange={(v) => !v && setNovedadAResolver(null)}
        onResolver={handleResolverNovedad}
      />

      {/* Indicadores */}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <IndicadorDespacho
          etiqueta="Valor del pedido"
          valor={money(despacho.valorPedido)}
          detalle={`${lineas.length} producto${lineas.length === 1 ? "" : "s"}`}
        />
        <IndicadorDespacho
          etiqueta="Entrega estimada"
          valor={fecha(despacho.fechaEntregaEstimada) ?? "Sin fecha"}
          detalle={
            despacho.fechaEntregaReal
              ? `Entregado el ${fecha(despacho.fechaEntregaReal)}`
              : atrasado
                ? "Fecha vencida"
                : undefined
          }
          alerta={atrasado}
        />
        <IndicadorDespacho
          etiqueta="Preparado"
          valor={`${avance.pctPreparado}%`}
          progreso={avance.pctPreparado}
          detalle={
            avance.unidad
              ? `${formatCantidadPeso(avance.preparada, avance.unidad)} de ${formatCantidadPeso(avance.solicitada, avance.unidad)}`
              : undefined
          }
        />
        <IndicadorDespacho
          etiqueta="Entregado"
          valor={`${avance.pctEntregado}%`}
          progreso={avance.pctEntregado}
          detalle={
            novedadesAbiertas > 0
              ? `${novedadesAbiertas} novedad${novedadesAbiertas === 1 ? "" : "es"} abierta${novedadesAbiertas === 1 ? "" : "s"}`
              : avance.unidad
                ? `${formatCantidadPeso(avance.entregada, avance.unidad)} de ${formatCantidadPeso(avance.solicitada, avance.unidad)}`
                : undefined
          }
          alerta={novedadesAbiertas > 0}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <SeccionDespacho
            titulo="Productos"
            accion={
              avance.lineasConFaltante > 0 ? (
                <span className="text-[11px] font-semibold text-slate-700">
                  {avance.lineasConFaltante} línea{avance.lineasConFaltante === 1 ? "" : "s"} con
                  faltante
                </span>
              ) : undefined
            }
          >
            <p className="text-[11px] text-slate-500">
              Se puede preparar o entregar menos de lo solicitado, nunca más.
            </p>
            {puedeGestionar && exigeMotivo && (
              <div className="mt-2 space-y-1">
                <Label className="text-xs">Motivo de la corrección (obligatorio)</Label>
                <Input
                  value={motivoCorreccion}
                  onChange={(e) => setMotivoCorreccion(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
            )}
            <div className="mt-3 overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-100/80">
                  <TableRow className="hover:bg-slate-100/80">
                    <TableHead className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      Producto
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      Solicitado
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      Preparado
                    </TableHead>
                    <TableHead className="text-right text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      Entregado
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lineas.map((l) => (
                    <TableRow key={l.id} className="hover:bg-slate-50/80">
                      <TableCell className="text-xs">
                        <p className="font-semibold text-slate-800">
                          {l.descripcion ?? `Ítem ${l.itemRowId}`}
                        </p>
                        {l.referencia && (
                          <p className="text-[11px] text-slate-400">{l.referencia}</p>
                        )}
                      </TableCell>
                      <TableCell className="num text-right text-xs text-slate-600">
                        {formatCantidadPeso(Number(l.cantidadSolicitada), l.unidadMedida)}
                      </TableCell>
                      {(["cantidadPreparada", "cantidadEntregada"] as const).map((campo) => {
                        const clave = `${l.id}:${campo}`;
                        const valorActual = l[campo];
                        return (
                          <TableCell key={campo} className="text-right">
                            {puedeGestionar && !inmutable ? (
                              <div className="flex flex-col items-end">
                                <div className="flex items-center justify-end gap-1.5">
                                  <Input
                                    type="number"
                                    min={0}
                                    max={Number(l.cantidadSolicitada)}
                                    value={
                                      borrador[clave] ??
                                      (valorActual !== null ? String(valorActual) : "")
                                    }
                                    onChange={(e) =>
                                      setBorrador((prev) => ({ ...prev, [clave]: e.target.value }))
                                    }
                                    className="h-7 w-24 text-right text-xs"
                                    disabled={guardandoLineaId === clave}
                                  />
                                  <Button
                                    size="xs"
                                    variant="outline"
                                    className="h-7 text-[10px]"
                                    disabled={guardandoLineaId === clave}
                                    onClick={() => handleGuardarCantidad(l, campo)}
                                  >
                                    {guardandoLineaId === clave ? "..." : "Guardar"}
                                  </Button>
                                </div>
                                <p className="mt-0.5 text-[10px] text-slate-400">
                                  {textoEquivalencia(
                                    borrador[clave] ?? valorActual,
                                    l.unidadMedida,
                                  )}
                                </p>
                              </div>
                            ) : (
                              <span className="num text-xs text-slate-600">
                                {valorActual !== null
                                  ? formatCantidadPeso(Number(valorActual), l.unidadMedida)
                                  : "—"}
                              </span>
                            )}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </SeccionDespacho>

          <SeccionDespacho
            titulo={`Novedades (${novedades.length})`}
            accion={
              novedadesAbiertas > 0 ? (
                <span className="text-[11px] font-semibold text-slate-700">
                  {novedadesAbiertas} abierta{novedadesAbiertas === 1 ? "" : "s"}
                </span>
              ) : undefined
            }
          >
            {novedades.length === 0 ? (
              <p className="text-xs text-slate-500">Sin novedades registradas.</p>
            ) : (
              <div className="space-y-2">
                {novedades.map((n) => (
                  <div
                    key={n.id}
                    className={cn(
                      "rounded-lg border p-3",
                      n.estado === "ABIERTA"
                        ? "border-amber-200 bg-amber-50"
                        : "border-slate-200 bg-slate-50",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-slate-800">
                        {n.tipo.replaceAll("_", " ")}
                      </p>
                      <EstadoBadge estado={n.estado} />
                    </div>
                    <p className="mt-1 text-xs text-slate-600">{n.descripcion}</p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      {n.usuario} · {new Date(n.createdAt).toLocaleString("es-CO")}
                    </p>
                    {n.estado === "ABIERTA" && puedeGestionar && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="mt-2"
                        onClick={() => setNovedadAResolver(n.id)}
                      >
                        Marcar como resuelta
                      </Button>
                    )}
                    {n.estado === "RESUELTA" && (
                      <p className="mt-1 text-[11px] text-emerald-700">
                        Resuelta por {n.resueltaPor} — {n.observacionResolucion}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </SeccionDespacho>
        </div>

        <div className="space-y-4">
          <SeccionDespacho titulo="Entrega">
            <DatosDespacho
              filas={[
                { etiqueta: "Dirección", valor: despacho.direccionEntrega },
                { etiqueta: "Contacto", valor: despacho.contactoEntrega },
                { etiqueta: "Teléfono", valor: despacho.telefonoContacto },
                { etiqueta: "Bodega", valor: despacho.bodegaNombre },
                { etiqueta: "Entrega estimada", valor: fecha(despacho.fechaEntregaEstimada) },
                { etiqueta: "Entrega real", valor: fecha(despacho.fechaEntregaReal) },
                { etiqueta: "Recibido por", valor: despacho.recibidoPor },
              ]}
            />
          </SeccionDespacho>
          <SeccionDespacho titulo="Transporte">
            <DatosDespacho
              filas={[
                { etiqueta: "Vehículo", valor: despacho.vehiculoPlaca },
                { etiqueta: "Tipo", valor: despacho.vehiculoTipo },
                { etiqueta: "Conductor", valor: despacho.conductorNombre },
                { etiqueta: "Teléfono", valor: despacho.conductorTelefono },
                { etiqueta: "Cargue", valor: fecha(despacho.fechaCargue) },
                { etiqueta: "Despacho", valor: fecha(despacho.fechaDespacho) },
              ]}
            />
          </SeccionDespacho>
          <SeccionDespacho titulo="Origen">
            <DatosDespacho
              filas={[
                { etiqueta: origen, valor: docRef },
                {
                  etiqueta: "Pedido",
                  valor: pedido ? (
                    <Link
                      to="/comercial/pedidos/$id"
                      params={{ id: pedido.id }}
                      className="text-blue-700 hover:underline"
                    >
                      {pedido.erpNumero ?? pedido.numero} · {pedido.estado}
                    </Link>
                  ) : null,
                },
                { etiqueta: "Vendedor", valor: pedido?.vendedorNombre },
                { etiqueta: "Responsable", valor: despacho.responsable },
              ]}
            />
          </SeccionDespacho>
          <SeccionDespacho titulo="Historial">
            <HistorialDespacho eventos={eventos} />
          </SeccionDespacho>
        </div>
      </div>
    </AppShell>
  );
}
