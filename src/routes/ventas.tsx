import { createFileRoute, Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Info,
  Search,
  Users,
} from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";

import { AppShell } from "@/components/app-shell";
import { DetalleFacturaVentaDialog } from "@/components/creditos/detalle-factura-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PanelColapsable } from "@/components/ui/panel-colapsable";
import { DetallePedidoTrazabilidadDialog } from "@/components/detalle-pedido-trazabilidad-dialog";
import {
  FilaGrupo,
  OPCION_SIN_AGRUPAR,
  SelectorAgrupacion,
} from "@/components/ui/selector-agrupacion";
import {
  useCentroComercial,
  useDisponibilidadComercial,
  useBusquedaProductos,
  useContextoProducto,
  useLotesProducto,
  useDocumentosLoteProducto,
  usePedidosPendientesFacturar,
  type PedidoPendienteFacturar,
  type DisponibilidadComercial,
  type ItemBusqueda,
  type ContextoProducto,
  type DocumentoLoteProducto,
  type LoteProducto,
  type RespuestaLotesProducto,
} from "@/hooks/use-ventas";
import { compact, formatCantidad, formatCantidadKgTon, money } from "@/lib/data";
import { agruparFilas } from "@/lib/agrupar";
import {
  agruparPendientesPorCliente,
  claveAgrupacionPendiente,
  filtrarPedidosPendientes,
  filtrarPorAntiguedad,
  ordenarPendientes,
  resumenAntiguedad,
  totalesPendientes,
  tramoAntiguedad,
  type CampoOrdenPendientes,
  type CriterioAgrupacionPendientes,
  type TramoAntiguedad,
} from "@/lib/pedidos-pendientes";
import { cn } from "@/lib/utils";
import { useSession } from "@/lib/session-context";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { requirePermisoGuard } from "@/lib/route-guards";
import { BloqueCargando } from "@/components/ui/bloque-cargando";

const ETIQUETA_ESTADO_IMP = {
  ELABORACION: "en elaboración",
  APROBADO: "aprobado",
  COSTOS_PROCESADOS: "costos procesados",
  CUMPLIDO: "cumplido",
  ANULADO: "anulado",
} as const;

export const Route = createFileRoute("/ventas")({
  beforeLoad: requirePermisoGuard(PERMISOS_SISTEMA.VENTAS_VER),
  head: () => ({
    meta: [
      { title: "Ventas | RicoSoft" },
      {
        name: "description",
        content:
          "Centro Operativo Comercial: disponibilidad real, riesgo de quiebre y clientes que requieren seguimiento hoy.",
      },
      { property: "og:title", content: "Ventas | RicoSoft" },
      { property: "og:description", content: "¿Qué debo atender hoy en ventas?" },
    ],
  }),
  component: Ventas,
});

const ESTADO_INFO: Record<DisponibilidadComercial["estado"], { label: string; classes: string }> = {
  disponible: {
    label: "Disponible para venta",
    classes: "bg-estado-success-bg border-estado-success-border text-estado-success-fg",
  },
  requiere_produccion: {
    label: "Requiere producción",
    classes: "bg-blue-50 border-blue-200 text-blue-700",
  },
  requiere_produccion_y_compra: {
    label: "Requiere producción y compra",
    classes: "bg-estado-warning-bg border-estado-warning-border text-estado-warning-fg",
  },
  requiere_compra_directa: {
    label: "Requiere compra directa",
    classes: "bg-estado-danger-bg border-estado-danger-border text-estado-danger-fg",
  },
};

/** Autocompletado de producto por descripción/referencia — busca en vivo contra el maestro de Siesa (debounce 300ms). */
function AutocompletadoProducto({
  seleccionado,
  onSeleccionar,
}: {
  seleccionado: ItemBusqueda | null;
  onSeleccionar: (item: ItemBusqueda | null) => void;
}) {
  const { buscar, loading } = useBusquedaProductos();
  const [texto, setTexto] = useState("");
  const [sugerencias, setSugerencias] = useState<ItemBusqueda[]>([]);
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (seleccionado) return; // no re-buscar mientras hay uno elegido
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (texto.trim().length < 2) {
      setSugerencias([]);
      return;
    }
    debounceRef.current = setTimeout(async () => {
      const res = await buscar(texto);
      if (!res.disponible) {
        setMotivo(res.motivo ?? "No disponible.");
        setSugerencias([]);
      } else {
        setMotivo(null);
        setSugerencias(res.items ?? []);
      }
      setAbierto(true);
    }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texto, seleccionado]);

  return (
    <div className="relative space-y-1">
      <Label className="text-xs font-semibold text-slate-500 uppercase">
        Referencia o producto
      </Label>
      {seleccionado ? (
        <div className="flex h-9 w-64 items-center justify-between rounded-md border border-slate-300 bg-slate-50 px-2 text-xs">
          <span className="truncate font-semibold text-slate-800">
            {seleccionado.descripcion ?? seleccionado.referencia}
          </span>
          <button
            type="button"
            className="ml-2 shrink-0 text-slate-500 hover:text-slate-700"
            onClick={() => {
              onSeleccionar(null);
              setTexto("");
            }}
          >
            ×
          </button>
        </div>
      ) : (
        <Input
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onFocus={() => sugerencias.length > 0 && setAbierto(true)}
          onBlur={() => setTimeout(() => setAbierto(false), 150)}
          className="h-9 w-64 text-xs"
          placeholder="Escribe para buscar (ej. duoplock, PET JADE...)"
        />
      )}
      {!seleccionado && abierto && (loading || sugerencias.length > 0 || motivo) && (
        <div className="absolute z-10 mt-1 w-64 rounded-md border border-slate-200 bg-white shadow-lg">
          {loading && <p className="p-2 text-xs text-slate-500">Buscando...</p>}
          {!loading && motivo && <p className="p-2 text-xs text-slate-500">{motivo}</p>}
          {!loading &&
            sugerencias.map((item) => (
              <button
                key={item.itemRowId}
                type="button"
                className="block w-full truncate px-2 py-1.5 text-left text-xs hover:bg-slate-50"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onSeleccionar(item);
                  setAbierto(false);
                }}
              >
                <span className="font-semibold text-slate-800">{item.descripcion}</span>
                {item.referencia && <span className="text-slate-500"> · {item.referencia}</span>}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

/** "¿Cuánto cuesta?" y "¿a quién se le vende?" — se muestra apenas se elige un producto en el autocompletado. */
function PanelContextoProducto({ contexto }: { contexto: ContextoProducto }) {
  if (!contexto.disponible) {
    return <p className="mt-3 text-xs text-slate-500">{contexto.motivo}</p>;
  }
  return (
    <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
        <span>
          Costo actual:{" "}
          <span className="num font-semibold">
            {contexto.costoUnitario !== null ? money(contexto.costoUnitario ?? 0) : "sin dato"}
          </span>
        </span>
        <span>
          Precio promedio ({contexto.ventanaPrecioDias}d):{" "}
          <span className="num font-semibold">
            {contexto.precioPromedioVenta !== null
              ? money(contexto.precioPromedioVenta ?? 0)
              : "sin ventas recientes"}
          </span>
        </span>
        <span>
          Margen promedio:{" "}
          <span className="num font-semibold">
            {contexto.margenPromedioPct !== null ? `${contexto.margenPromedioPct}%` : "—"}
          </span>
        </span>
      </div>
      {(contexto.clientes ?? []).length > 0 && (
        <div className="mt-2 border-t border-slate-200 pt-2">
          <p className="flex items-center gap-1 text-xs font-bold text-slate-600">
            <Users className="h-3 w-3" /> A quién se le vende
          </p>
          <ul className="mt-1 space-y-0.5">
            {(contexto.clientes ?? []).slice(0, 5).map((c) => (
              <li
                key={c.clienteRowId ?? c.clienteNombre}
                className="flex items-center justify-between text-xs"
              >
                <span className="min-w-0 truncate text-slate-600">
                  {c.clienteNombre ?? "Cliente sin nombre"}
                </span>
                <span className="num shrink-0 text-slate-500">
                  {formatCantidad(c.cantidadHistorica, "KG")}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {(contexto.clientes ?? []).length === 0 && (
        <p className="mt-2 text-xs text-slate-500">
          Sin clientes con compras recientes de este producto.
        </p>
      )}
    </div>
  );
}

function PanelDisponibilidad() {
  const { consultar, loading } = useDisponibilidadComercial();
  const { consultar: consultarContexto } = useContextoProducto();
  const [itemSeleccionado, setItemSeleccionado] = useState<ItemBusqueda | null>(null);
  const itemActual = useRef<number | null>(null);
  const [contexto, setContexto] = useState<ContextoProducto | null>(null);
  const [cantidad, setCantidad] = useState("");
  const [resultado, setResultado] = useState<DisponibilidadComercial | null>(null);
  const [motivo, setMotivo] = useState<string | null>(null);

  const handleSeleccionar = async (item: ItemBusqueda | null) => {
    itemActual.current = item?.itemRowId ?? null;
    setItemSeleccionado(item);
    setMotivo(null);
    setResultado(null);
    setContexto(null);
    if (item) {
      const ctx = await consultarContexto(item.itemRowId);
      if (itemActual.current === item.itemRowId) setContexto(ctx);
    }
  };

  const handleConsultar = async () => {
    if (!itemSeleccionado || !cantidad) return;
    setMotivo(null);
    setResultado(null);
    try {
      const res = await consultar(itemSeleccionado.itemRowId, Number(cantidad));
      if (itemActual.current !== itemSeleccionado.itemRowId) return;
      if (!res.disponible) {
        setMotivo(res.motivo ?? "No disponible.");
      } else {
        setResultado(res.resultado ?? null);
      }
    } catch (error) {
      if (itemActual.current === itemSeleccionado.itemRowId) {
        setMotivo(
          error instanceof Error ? error.message : "No se pudo consultar la disponibilidad.",
        );
      }
    }
  };

  return (
    <div className="panel p-5 bg-white border-slate-200 shadow-2xs">
      <h2 className="text-sm font-bold text-slate-900">¿Puedo vender esto?</h2>
      <p className="text-xs text-slate-500">
        Busca el producto, revisa costo/precio/margen y a quién se le vende, y consulta
        disponibilidad real antes de comprometer un pedido.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <AutocompletadoProducto seleccionado={itemSeleccionado} onSeleccionar={handleSeleccionar} />
        <div className="space-y-1">
          <Label className="text-xs font-semibold text-slate-500 uppercase">
            Cantidad solicitada
          </Label>
          <Input
            type="number"
            value={cantidad}
            onChange={(e) => setCantidad(e.target.value)}
            className="h-9 w-40 text-xs"
          />
        </div>
        <Button
          size="sm"
          onClick={handleConsultar}
          disabled={!itemSeleccionado || !cantidad || loading}
        >
          <Search className="mr-1 h-3.5 w-3.5" /> {loading ? "Consultando..." : "Consultar"}
        </Button>
      </div>

      {itemSeleccionado && contexto && <PanelContextoProducto contexto={contexto} />}

      {motivo && <p className="mt-4 text-xs text-slate-500">{motivo}</p>}

      {resultado && (
        <div className={cn("mt-4 rounded-lg border p-4", ESTADO_INFO[resultado.estado].classes)}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold">
                {resultado.descripcion ?? `Ítem ${resultado.itemRowId}`}
              </p>
              <p className="text-xs opacity-80">{resultado.referencia}</p>
            </div>
            <span className="rounded-full bg-white/70 px-2 py-0.5 text-xs font-bold">
              {ESTADO_INFO[resultado.estado].label}
            </span>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
            <span>
              Solicitado:{" "}
              <span className="num font-semibold">
                {formatCantidad(resultado.cantidadSolicitada, resultado.unidadMedida)}
              </span>
            </span>
            <span>
              Existencia:{" "}
              <span className="num font-semibold">
                {formatCantidad(resultado.cantidadExistente, resultado.unidadMedida)}
              </span>
            </span>
            <span>
              Comprometido:{" "}
              <span className="num font-semibold">
                {formatCantidad(resultado.cantidadComprometida, resultado.unidadMedida)}
              </span>
            </span>
            <span>
              Disponible libre en Siesa:{" "}
              <span className="num font-semibold">
                {formatCantidad(resultado.disponibleLibre, resultado.unidadMedida)}
              </span>
            </span>
            {resultado.deficit > 0 && (
              <span>
                Déficit:{" "}
                <span className="num font-semibold">
                  {formatCantidad(resultado.deficit, resultado.unidadMedida)}
                </span>
              </span>
            )}
            {resultado.capacidadProductiva !== null && (
              <span>
                Capacidad productiva:{" "}
                <span className="num font-semibold">
                  {formatCantidad(resultado.capacidadProductiva, resultado.unidadMedida)}
                </span>
              </span>
            )}
            {resultado.materialLimitante && (
              <span>
                Material limitante:{" "}
                <span className="font-semibold">{resultado.materialLimitante}</span>
              </span>
            )}
          </div>

          {resultado.bodegas && resultado.bodegas.length > 0 && (
            <section className="mt-3 space-y-1" aria-label="Existencia por bodega">
              <h3 className="text-xs font-bold">Existencia por bodega</h3>
              <div className="overflow-x-auto rounded-md bg-white/70">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-slate-500">
                      <th className="px-2 py-1 font-semibold">Bodega</th>
                      <th className="px-2 py-1 text-right font-semibold">Existencia</th>
                      <th className="px-2 py-1 text-right font-semibold">Comprometido</th>
                      <th className="px-2 py-1 text-right font-semibold">Disponible</th>
                      <th className="px-2 py-1 text-right font-semibold">Por entrar</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resultado.bodegas.map((b) => (
                      <tr key={b.bodegaRowId} className="border-t border-slate-100">
                        <td className="px-2 py-1">
                          <span className="font-mono text-slate-500">{b.codigo}</span> {b.nombre}
                        </td>
                        <td className="num px-2 py-1 text-right">
                          {formatCantidad(b.cantidadExistente, resultado.unidadMedida)}
                        </td>
                        <td className="num px-2 py-1 text-right">
                          {formatCantidad(b.cantidadComprometida, resultado.unidadMedida)}
                        </td>
                        <td className="num px-2 py-1 text-right font-semibold">
                          {formatCantidad(b.disponibleLibre, resultado.unidadMedida)}
                        </td>
                        <td className="num px-2 py-1 text-right">
                          {formatCantidad(b.cantidadPendienteEntrar, resultado.unidadMedida)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-300 font-bold">
                      <td className="px-2 py-1">Total</td>
                      <td className="num px-2 py-1 text-right">
                        {formatCantidad(resultado.cantidadExistente, resultado.unidadMedida)}
                      </td>
                      <td className="num px-2 py-1 text-right">
                        {formatCantidad(resultado.cantidadComprometida, resultado.unidadMedida)}
                      </td>
                      <td className="num px-2 py-1 text-right">
                        {formatCantidad(resultado.disponibleLibre, resultado.unidadMedida)}
                      </td>
                      <td className="px-2 py-1" />
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="text-xs text-slate-500">
                El total de Siesa se calcula sobre la suma de todas las bodegas; el disponible del
                total se calcula con las sumas, no con la suma de los disponibles.
              </p>
            </section>
          )}

          <section className="mt-3 space-y-2" aria-label="Próximos ingresos de importación">
            <h3 className="text-xs font-bold">Próximos ingresos de importación</h3>
            {resultado.ingresosImportacion?.length ? (
              resultado.ingresosImportacion.map((fila) => (
                <div key={fila.loteId + fila.itemId} className="rounded-md bg-white/70 p-2 text-xs">
                  <p className="font-semibold">
                    {fila.orden} · {fila.embarque}
                  </p>
                  <p>
                    Por recibir {formatCantidad(fila.porRecibir, resultado.unidadMedida)}
                    {" · "}Recibido pendiente de registrar en Siesa{" "}
                    {formatCantidad(fila.recibidaSinConciliar, resultado.unidadMedida)}
                  </p>
                  <p>
                    {fila.fechaDisponibilidad
                      ? `Disponible estimado el ${fila.fechaDisponibilidad} · ${fila.evidenciaFecha}`
                      : "Fecha de disponibilidad por confirmar"}
                  </p>
                  {fila.etaPuerto && (
                    <p>
                      ETA puerto{" "}
                      {new Date(fila.etaPuerto).toLocaleDateString("es-CO", { timeZone: "UTC" })} ·{" "}
                      {fila.fuenteEta}
                    </p>
                  )}
                  {fila.siesa && (
                    <p className="text-slate-700">
                      Siesa {fila.siesa.documento} · {ETIQUETA_ESTADO_IMP[fila.siesa.estado]}
                      {fila.siesa.fechaArribo ? ` · arribo ${fila.siesa.fechaArribo}` : ""}
                      {" · "}importada{" "}
                      {formatCantidad(fila.siesa.importada, resultado.unidadMedida)}
                      {" · "}ya en inventario{" "}
                      {formatCantidad(fila.siesa.entrada, resultado.unidadMedida)}
                    </p>
                  )}
                  <p>
                    Actualizado{" "}
                    {new Date(fila.actualizadoEn).toLocaleString("es-CO", {
                      timeZone: "America/Bogota",
                    })}
                  </p>
                </div>
              ))
            ) : (
              <p className="text-xs">Sin ingresos pendientes registrados para este producto.</p>
            )}
          </section>

          {resultado.necesidadesCompra.length > 0 && (
            <div className="mt-3 space-y-1">
              <p className="text-xs font-bold">Materias primas a comprar:</p>
              {resultado.necesidadesCompra.map((n) => (
                <p key={n.componenteRowId} className="text-xs">
                  {n.descripcion ?? `Ítem ${n.componenteRowId}`} — faltan {compact(n.deficit)}
                </p>
              ))}
            </div>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            {(resultado.estado === "requiere_produccion" ||
              resultado.estado === "requiere_produccion_y_compra") && (
              <Link
                to="/plan-produccion"
                className="rounded-md bg-white/80 px-3 py-1.5 text-xs font-bold hover:bg-white"
              >
                Crear plan de producción
              </Link>
            )}
            {(resultado.estado === "requiere_produccion_y_compra" ||
              resultado.estado === "requiere_compra_directa") && (
              <Link
                to="/solicitudes-compra"
                search={{
                  item:
                    resultado.necesidadesCompra[0]?.descripcion ??
                    resultado.descripcion ??
                    "Insumo sin descripción",
                  cantidad: resultado.necesidadesCompra[0]?.deficit ?? resultado.deficit,
                }}
                className="rounded-md bg-white/80 px-3 py-1.5 text-xs font-bold hover:bg-white"
              >
                Generar solicitud de compra
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Fecha local YYYY-MM-DD desplazada `dias` respecto a hoy (formato de <input type="date">). */
function fechaLocal(dias: number): string {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mes}-${dia}`;
}

/** Fechas que llegan del servidor como ISO a medianoche UTC: se muestran por su parte de fecha, sin desfase de zona. */
function fechaCorta(iso: string | null): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

const SIN_LOTE = "__sin_lote__";

const cabeceraLote =
  "px-3 py-2 text-xs font-bold tracking-wide text-slate-600 uppercase whitespace-nowrap";

/** Lotes facturados de un producto: participación por lote y, al abrir un lote, sus facturas. */
function TablaLotes({
  filas,
  unidad,
  expandido,
  documentos,
  onToggle,
  onVerFactura,
}: {
  filas: LoteProducto[];
  unidad: string | null;
  expandido: string | null;
  documentos: Record<string, DocumentoLoteProducto[] | string>;
  onToggle: (lote: string | null) => void;
  onVerFactura: (documento: DocumentoLoteProducto) => void;
}) {
  if (filas.length === 0) {
    return <p className="mt-4 text-xs text-slate-500">No hay ventas facturadas en este rango.</p>;
  }
  const total = filas.reduce((acc, f) => acc + f.cantidad, 0);
  return (
    <div className="mt-5">
      <p className="text-xs text-slate-600">
        <span className="font-bold text-slate-900">{filas.length}</span>{" "}
        {filas.length === 1 ? "lote" : "lotes"} · total facturado{" "}
        <span className="font-bold text-slate-900">{formatCantidadKgTon(total, unidad)}</span>.
        Pulsa un lote para ver sus facturas.
      </p>
      <Table className="mt-2">
        <TableHeader className="bg-slate-100">
          <TableRow>
            <TableHead className={cabeceraLote}>Lote</TableHead>
            <TableHead className={`${cabeceraLote} text-right`}>Cantidad vendida</TableHead>
            <TableHead className={cabeceraLote}>Participación</TableHead>
            <TableHead className={`${cabeceraLote} text-right`}>Facturas</TableHead>
            <TableHead className={`${cabeceraLote} text-right`}>Clientes</TableHead>
            <TableHead className={cabeceraLote}>Primera venta</TableHead>
            <TableHead className={cabeceraLote}>Última venta</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="text-xs text-slate-800">
          {filas.map((f) => {
            const clave = f.lote ?? SIN_LOTE;
            const abierto = expandido === clave;
            const docs = documentos[clave];
            const porcentaje = total > 0 ? (f.cantidad / total) * 100 : 0;
            const Chevron = abierto ? ChevronDown : ChevronRight;
            return (
              <Fragment key={clave}>
                <TableRow
                  className={cn(f.documentos > 0 && "cursor-pointer", abierto && "bg-blue-50/60")}
                  onClick={() => f.documentos > 0 && onToggle(f.lote)}
                >
                  <TableCell className="px-3 py-2">
                    <button
                      type="button"
                      className="flex items-center gap-1.5 font-mono font-semibold text-slate-900"
                      aria-expanded={abierto}
                      disabled={f.documentos === 0}
                    >
                      <Chevron className="h-3.5 w-3.5 text-slate-500" />
                      {f.lote ?? "Sin lote"}
                    </button>
                  </TableCell>
                  <TableCell className="num px-3 py-2 text-right font-semibold whitespace-nowrap">
                    {formatCantidadKgTon(f.cantidad, unidad)}
                  </TableCell>
                  <TableCell className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full rounded-full bg-blue-600"
                          style={{ width: `${Math.min(100, Math.max(0, porcentaje))}%` }}
                        />
                      </div>
                      <span className="num w-10 text-right text-slate-600">
                        {porcentaje.toFixed(1).replace(".", ",")}%
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="num px-3 py-2 text-right">{f.documentos}</TableCell>
                  <TableCell className="num px-3 py-2 text-right">{f.clientes}</TableCell>
                  <TableCell className="px-3 py-2 whitespace-nowrap">
                    {fechaCorta(f.primeraFecha)}
                  </TableCell>
                  <TableCell className="px-3 py-2 whitespace-nowrap">
                    {fechaCorta(f.ultimaFecha)}
                  </TableCell>
                </TableRow>
                {abierto && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={7} className="border-l-2 border-blue-600 bg-slate-50 p-3">
                      {docs === undefined && <BloqueCargando etiqueta="Cargando facturas..." />}
                      {typeof docs === "string" && <p className="text-xs text-slate-500">{docs}</p>}
                      {Array.isArray(docs) && docs.length === 0 && (
                        <p className="text-xs text-slate-500">No hay facturas para este lote.</p>
                      )}
                      {Array.isArray(docs) && docs.length > 0 && (
                        <Table>
                          <TableHeader>
                            <TableRow className="hover:bg-transparent">
                              <TableHead className={cabeceraLote}>Factura</TableHead>
                              <TableHead className={cabeceraLote}>Fecha</TableHead>
                              <TableHead className={cabeceraLote}>Cliente</TableHead>
                              <TableHead className={cabeceraLote}>NIT</TableHead>
                              <TableHead className={`${cabeceraLote} text-right`}>
                                Cantidad
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody className="text-xs text-slate-700">
                            {docs.map((d) => (
                              <TableRow key={d.docRowId} className="bg-white">
                                <TableCell className="px-3 py-1.5 whitespace-nowrap">
                                  <button
                                    type="button"
                                    className="font-mono font-semibold text-blue-700 hover:underline"
                                    onClick={() => onVerFactura(d)}
                                    title="Ver la factura"
                                  >
                                    {d.numero ?? `Doc. ${d.docRowId}`}
                                  </button>
                                </TableCell>
                                <TableCell className="px-3 py-1.5 whitespace-nowrap">
                                  {fechaCorta(d.fecha)}
                                </TableCell>
                                <TableCell className="px-3 py-1.5 font-semibold">
                                  {d.clienteNombre ?? "—"}
                                </TableCell>
                                <TableCell className="px-3 py-1.5 font-mono">
                                  {d.clienteNit ?? "—"}
                                </TableCell>
                                <TableCell className="num px-3 py-1.5 text-right whitespace-nowrap">
                                  {formatCantidadKgTon(d.cantidad, unidad)}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      )}
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * ¿De qué lote se está vendiendo cada producto? Lotes de las líneas
 * facturadas en el rango; cada lote se expande para ver sus facturas.
 * Solo lectura (Siesa).
 */
function PanelLotesProducto() {
  const { consultar, loading } = useLotesProducto();
  const { consultar: consultarDocumentos } = useDocumentosLoteProducto();
  const [item, setItem] = useState<ItemBusqueda | null>(null);
  const [desde, setDesde] = useState(() => fechaLocal(-365));
  const [hasta, setHasta] = useState(() => fechaLocal(0));
  const [consulta, setConsulta] = useState<{
    itemRowId: number;
    desde: string;
    hasta: string;
    unidad: string | null;
  } | null>(null);
  const [respuesta, setRespuesta] = useState<RespuestaLotesProducto | null>(null);
  const [motivo, setMotivo] = useState<string | null>(null);
  const [expandido, setExpandido] = useState<string | null>(null);
  const [documentos, setDocumentos] = useState<Record<string, DocumentoLoteProducto[] | string>>(
    {},
  );
  const [facturaAbierta, setFacturaAbierta] = useState<DocumentoLoteProducto | null>(null);
  const busquedaActual = useRef(0);

  const limpiarResultados = () => {
    busquedaActual.current += 1;
    setConsulta(null);
    setRespuesta(null);
    setMotivo(null);
    setExpandido(null);
    setDocumentos({});
    setFacturaAbierta(null);
  };

  const handleBuscar = async () => {
    if (!item) return;
    if (desde > hasta) {
      limpiarResultados();
      setMotivo("La fecha inicial no puede ser posterior a la fecha final.");
      return;
    }
    limpiarResultados();
    const id = busquedaActual.current;
    try {
      const res = await consultar(item.itemRowId, desde, hasta);
      if (id !== busquedaActual.current) return;
      if (!res.disponible) {
        setMotivo(res.motivo ?? "No disponible.");
        return;
      }
      setRespuesta(res);
      setConsulta({ itemRowId: item.itemRowId, desde, hasta, unidad: item.unidadMedida });
    } catch (error) {
      if (id === busquedaActual.current) {
        setMotivo(error instanceof Error ? error.message : "No se pudieron consultar los lotes.");
      }
    }
  };

  const handleToggleLote = async (lote: string | null) => {
    if (!consulta) return;
    const clave = lote ?? SIN_LOTE;
    if (expandido === clave) {
      setExpandido(null);
      return;
    }
    setExpandido(clave);
    if (documentos[clave]) return;
    const id = busquedaActual.current;
    try {
      const res = await consultarDocumentos(
        consulta.itemRowId,
        lote,
        consulta.desde,
        consulta.hasta,
      );
      if (id !== busquedaActual.current) return;
      setDocumentos((prev) => ({
        ...prev,
        [clave]: res.disponible ? (res.documentos ?? []) : (res.motivo ?? "No disponible."),
      }));
    } catch (error) {
      if (id === busquedaActual.current) {
        setDocumentos((prev) => ({
          ...prev,
          [clave]: error instanceof Error ? error.message : "No se pudieron cargar las facturas.",
        }));
      }
    }
  };

  return (
    <div className="panel mt-4 p-5 bg-white border-slate-200 shadow-2xs">
      <h2 className="text-sm font-bold text-slate-900">Lotes por producto</h2>
      <p className="text-xs text-slate-500">
        Busca un producto y revisa de qué lote se ha facturado en el rango de fechas.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <AutocompletadoProducto
          seleccionado={item}
          onSeleccionar={(nuevo) => {
            setItem(nuevo);
            limpiarResultados();
          }}
        />
        <div className="space-y-1">
          <Label className="text-xs font-semibold text-slate-500 uppercase">Desde</Label>
          <Input
            type="date"
            value={desde}
            onChange={(e) => setDesde(e.target.value)}
            className="h-9 w-40 text-xs"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs font-semibold text-slate-500 uppercase">Hasta</Label>
          <Input
            type="date"
            value={hasta}
            onChange={(e) => setHasta(e.target.value)}
            className="h-9 w-40 text-xs"
          />
        </div>
        <Button size="sm" onClick={handleBuscar} disabled={!item || !desde || !hasta || loading}>
          <Search className="mr-1 h-3.5 w-3.5" /> {loading ? "Buscando..." : "Ver lotes"}
        </Button>
      </div>

      {motivo && <p className="mt-4 text-xs text-slate-500">{motivo}</p>}

      {respuesta && consulta && (
        <TablaLotes
          filas={respuesta.facturado ?? []}
          unidad={consulta.unidad}
          expandido={expandido}
          documentos={documentos}
          onToggle={handleToggleLote}
          onVerFactura={setFacturaAbierta}
        />
      )}

      <DetalleFacturaVentaDialog
        docRowId={facturaAbierta?.docRowId ?? null}
        titulo={facturaAbierta?.numero}
        onCerrar={() => setFacturaAbierta(null)}
      />
    </div>
  );
}

/** Barra de avance de facturación (0-100 %). */
function AvanceFacturado({ porcentaje }: { porcentaje: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-200">
        <div
          className="h-full rounded-full bg-emerald-600"
          style={{ width: `${Math.min(100, Math.max(0, porcentaje))}%` }}
        />
      </div>
      <span className="num w-12 text-right text-slate-600">
        {porcentaje.toFixed(1).replace(".", ",")}%
      </span>
    </div>
  );
}

/** Días abierto; desde 61 días se marca con ícono y texto (no solo color). */
function DiasAbierto({ dias }: { dias: number }) {
  const t = tramoAntiguedad(dias);
  if (t !== "61-90" && t !== "90+") return <span className="text-slate-700">{dias}</span>;
  const critico = t === "90+";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-bold",
        critico
          ? "bg-estado-danger-bg text-estado-danger-fg"
          : "bg-estado-warning-bg text-estado-warning-fg",
      )}
      title={critico ? "Más de 90 días abierto" : "Más de 60 días abierto"}
    >
      <AlertTriangle className="h-3 w-3" aria-hidden />
      {dias}
      <span className="sr-only">{critico ? " (más de 90 días)" : " (más de 60 días)"}</span>
    </span>
  );
}

const cabeceraPend =
  "px-3 py-2 text-xs font-bold tracking-wide whitespace-nowrap text-slate-600 uppercase";

/**
 * Pedidos de venta con saldo por facturar, frente a lo ya facturado. Valores sin IVA (misma base
 * que Analítica). Por pedido o agrupado por cliente. Solo lectura (Siesa).
 */
function PanelPedidosPendientes() {
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  // El rango se aplica solo si es válido (desde <= hasta): el servidor rechaza uno invertido.
  const rangoValido = !desde || !hasta || desde <= hasta;
  const [rangoAplicado, setRangoAplicado] = useState<{ desde?: string; hasta?: string }>({});
  useEffect(() => {
    if (rangoValido) setRangoAplicado({ desde: desde || undefined, hasta: hasta || undefined });
  }, [desde, hasta, rangoValido]);
  const { datos, loading, error, refresh } = usePedidosPendientesFacturar(rangoAplicado);
  const [vista, setVista] = useState<"pedido" | "cliente">("pedido");
  const [filtro, setFiltro] = useState("");
  const [agrupacion, setAgrupacion] = useState<CriterioAgrupacionPendientes>("ninguno");
  const [campoOrden, setCampoOrden] = useState<CampoOrdenPendientes>("pendiente");
  const [direccion, setDireccion] = useState<"asc" | "desc">("desc");
  const [detalle, setDetalle] = useState<PedidoPendienteFacturar | null>(null);
  const [tramo, setTramo] = useState<TramoAntiguedad | null>(null);

  const porTexto = useMemo(
    () => filtrarPedidosPendientes(datos?.pedidos ?? [], filtro),
    [datos, filtro],
  );
  // Los tramos se cuentan sobre la búsqueda (no sobre el tramo elegido) para que sigan visibles.
  const tramos = useMemo(() => resumenAntiguedad(porTexto), [porTexto]);
  const pedidos = useMemo(() => filtrarPorAntiguedad(porTexto, tramo), [porTexto, tramo]);
  const totales = useMemo(() => totalesPendientes(pedidos), [pedidos]);
  const hayFiltro = filtro.trim() !== "" || tramo !== null;
  const gruposPedidos = useMemo(
    () =>
      agruparFilas(
        ordenarPendientes(pedidos, campoOrden, direccion),
        claveAgrupacionPendiente(agrupacion),
      ),
    [pedidos, campoOrden, direccion, agrupacion],
  );
  const clientes = useMemo(() => agruparPendientesPorCliente(pedidos), [pedidos]);
  const resumen = datos?.resumen;
  const mesFacturado = datos?.facturadoMes
    ? new Date(datos.facturadoMes.desde).toLocaleDateString("es-CO", {
        timeZone: "UTC",
        month: "long",
        year: "numeric",
      })
    : "";

  return (
    <PanelColapsable
      className="mt-4"
      title="Pedidos pendientes de facturar"
      description="Lo pedido que aún no se factura, frente a lo ya facturado. Valores sin IVA."
      actions={
        resumen ? (
          <span className="rounded-full bg-estado-warning-bg px-2 py-0.5 text-xs font-bold text-estado-warning-fg">
            {money(resumen.valorPendiente)}
          </span>
        ) : undefined
      }
    >
      {loading && !datos && <BloqueCargando etiqueta="Cargando pedidos..." />}
      {!loading && error && (
        <p className="text-xs text-estado-danger-fg">
          {error}{" "}
          <button type="button" className="font-semibold underline" onClick={refresh}>
            Reintentar
          </button>
        </p>
      )}
      {datos && !datos.disponible && (
        <p className="text-xs text-slate-500">{datos.motivo ?? "No disponible."}</p>
      )}

      {datos?.disponible && resumen && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <p className="text-xs font-bold tracking-wider text-slate-500 uppercase">
                Pendiente por facturar
              </p>
              <p className="num mt-1 text-lg font-bold text-slate-900">
                {money(resumen.valorPendiente)}
              </p>
              <p className="text-xs text-slate-500">
                {resumen.pedidos} {resumen.pedidos === 1 ? "pedido" : "pedidos"} ·{" "}
                {resumen.clientes} {resumen.clientes === 1 ? "cliente" : "clientes"}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <p className="text-xs font-bold tracking-wider text-slate-500 uppercase">
                Ya facturado de estos pedidos
              </p>
              <p className="num mt-1 text-lg font-bold text-slate-900">
                {money(resumen.valorFacturado)}
              </p>
              <p className="text-xs text-slate-500">
                {resumen.porcentajeFacturado.toFixed(1).replace(".", ",")}% de{" "}
                {money(resumen.valorPedido)} pedidos
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <p className="text-xs font-bold tracking-wider text-slate-500 uppercase">
                Facturado en el mes
              </p>
              <p className="num mt-1 text-lg font-bold text-slate-900">
                {money(datos.facturadoMes?.neto ?? 0)}
              </p>
              <p className="text-xs text-slate-500">
                {datos.facturadoMes?.documentos ?? 0} facturas · {mesFacturado}
              </p>
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-bold tracking-wider text-slate-500 uppercase">
              Antigüedad de lo pendiente
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {tramos.map((t) => {
                const activo = tramo === t.clave;
                const viejo = t.clave === "61-90" || t.clave === "90+";
                return (
                  <button
                    key={t.clave}
                    type="button"
                    aria-pressed={activo}
                    onClick={() => setTramo(activo ? null : t.clave)}
                    disabled={t.pedidos === 0 && !activo}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                      activo
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white hover:bg-slate-50",
                    )}
                  >
                    <span
                      className={cn(
                        "flex items-center gap-1 text-xs font-semibold",
                        activo
                          ? "text-white"
                          : viejo && t.pedidos > 0
                            ? t.clave === "90+"
                              ? "text-estado-danger-fg"
                              : "text-estado-warning-fg"
                            : "text-slate-500",
                      )}
                    >
                      {viejo && t.pedidos > 0 && <AlertTriangle className="h-3 w-3" />}
                      {t.etiqueta}
                    </span>
                    <span className="num mt-0.5 block text-sm font-bold">
                      {money(t.valorPendiente)}
                    </span>
                    <span
                      className={cn("block text-xs", activo ? "text-slate-300" : "text-slate-500")}
                    >
                      {t.pedidos} {t.pedidos === 1 ? "pedido" : "pedidos"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div className="inline-flex rounded-md border border-slate-300 p-0.5 text-xs">
              {(
                [
                  ["pedido", "Por pedido"],
                  ["cliente", "Por cliente"],
                ] as const
              ).map(([clave, etiqueta]) => (
                <button
                  key={clave}
                  type="button"
                  aria-pressed={vista === clave}
                  onClick={() => setVista(clave)}
                  className={cn(
                    "rounded px-3 py-1 font-semibold",
                    vista === clave
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:bg-slate-100",
                  )}
                >
                  {etiqueta}
                </button>
              ))}
            </div>
            <Input
              value={filtro}
              onChange={(e) => setFiltro(e.target.value)}
              className="h-8 w-64 text-xs"
              placeholder="Buscar cliente, NIT, vendedor o pedido"
              aria-label="Buscar pedidos pendientes"
            />
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-500 uppercase">Desde</Label>
              <Input
                type="date"
                value={desde}
                onChange={(e) => setDesde(e.target.value)}
                className="h-8 w-36 text-xs"
                aria-label="Pedidos desde"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-500 uppercase">Hasta</Label>
              <Input
                type="date"
                value={hasta}
                onChange={(e) => setHasta(e.target.value)}
                className="h-8 w-36 text-xs"
                aria-label="Pedidos hasta"
              />
            </div>
            {(desde || hasta) && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-8 text-xs"
                onClick={() => {
                  setDesde("");
                  setHasta("");
                }}
              >
                Quitar fechas
              </Button>
            )}
            {vista === "pedido" && (
              <>
                <SelectorAgrupacion
                  value={agrupacion}
                  onChange={(v) => setAgrupacion(v as CriterioAgrupacionPendientes)}
                  opciones={[
                    OPCION_SIN_AGRUPAR,
                    { value: "cliente", label: "Agrupar por cliente" },
                    { value: "vendedor", label: "Agrupar por vendedor" },
                    { value: "mes", label: "Agrupar por mes" },
                  ]}
                />
                <div className="flex items-center gap-1.5">
                  <select
                    value={campoOrden}
                    onChange={(e) => setCampoOrden(e.target.value as CampoOrdenPendientes)}
                    aria-label="Ordenar por"
                    className="h-9 rounded-md border border-slate-300 bg-white px-2 text-xs"
                  >
                    <option value="pendiente">Ordenar: pendiente</option>
                    <option value="valorPedido">Ordenar: valor del pedido</option>
                    <option value="fecha">Ordenar: fecha</option>
                    <option value="dias">Ordenar: días abierto</option>
                    <option value="avance">Ordenar: avance</option>
                    <option value="cliente">Ordenar: cliente</option>
                  </select>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-9 text-xs"
                    aria-label={direccion === "desc" ? "Orden descendente" : "Orden ascendente"}
                    onClick={() => setDireccion((d) => (d === "desc" ? "asc" : "desc"))}
                  >
                    {direccion === "desc" ? (
                      <>
                        <ArrowDown className="h-3.5 w-3.5" /> Mayor a menor
                      </>
                    ) : (
                      <>
                        <ArrowUp className="h-3.5 w-3.5" /> Menor a mayor
                      </>
                    )}
                  </Button>
                </div>
              </>
            )}
          </div>
          {!rangoValido && (
            <p className="text-xs text-estado-danger-fg">
              La fecha inicial no puede ser posterior a la fecha final.
            </p>
          )}

          {hayFiltro && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
              <span>
                Mostrando{" "}
                <strong className="text-slate-900">
                  {totales.pedidos} {totales.pedidos === 1 ? "pedido" : "pedidos"}
                </strong>{" "}
                · pendiente{" "}
                <strong className="num text-slate-900">{money(totales.valorPendiente)}</strong> de{" "}
                <span className="num">{money(totales.valorPedido)}</span> pedidos
              </span>
              <button
                type="button"
                className="font-semibold text-slate-900 underline"
                onClick={() => {
                  setFiltro("");
                  setTramo(null);
                }}
              >
                Quitar filtros
              </button>
            </div>
          )}

          {pedidos.length === 0 ? (
            <p className="text-xs text-slate-500">
              {hayFiltro
                ? "Ningún pedido coincide con los filtros."
                : "No hay pedidos pendientes de facturar."}
            </p>
          ) : (
            <div className="max-h-96 overflow-auto rounded-md border border-slate-200">
              {vista === "pedido" ? (
                <Table>
                  <TableHeader className="sticky top-0 bg-slate-100">
                    <TableRow className="hover:bg-slate-100">
                      <TableHead className={cabeceraPend}>Pedido</TableHead>
                      <TableHead className={cabeceraPend}>Fecha</TableHead>
                      <TableHead className={cabeceraPend}>Cliente</TableHead>
                      <TableHead className={cabeceraPend}>Vendedor</TableHead>
                      <TableHead className={`${cabeceraPend} text-right`}>Valor pedido</TableHead>
                      <TableHead className={`${cabeceraPend} text-right`}>Facturado</TableHead>
                      <TableHead className={`${cabeceraPend} text-right`}>Pendiente</TableHead>
                      <TableHead className={cabeceraPend}>Avance</TableHead>
                      <TableHead className={`${cabeceraPend} text-right`}>Días</TableHead>
                      <TableHead className={cabeceraPend}>
                        <span className="sr-only">Detalle</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="text-xs text-slate-800">
                    {gruposPedidos.map((g) => (
                      <Fragment key={g.clave || "todos"}>
                        {g.clave !== "" && (
                          <FilaGrupo clave={g.clave} cantidad={g.filas.length} colSpan={10} />
                        )}
                        {g.filas.map((p) => (
                          <TableRow
                            key={p.pedidoRowId}
                            className="cursor-pointer"
                            onClick={() => setDetalle(p)}
                          >
                            <TableCell className="px-3 py-2 font-mono font-semibold">
                              {p.consecutivo ?? "—"}
                            </TableCell>
                            <TableCell className="px-3 py-2 whitespace-nowrap">
                              {fechaCorta(p.fecha)}
                            </TableCell>
                            <TableCell className="px-3 py-2">
                              <div className="max-w-[220px] truncate font-semibold">
                                {p.clienteNombre ?? "Sin cliente"}
                              </div>
                            </TableCell>
                            <TableCell className="px-3 py-2">
                              <div className="max-w-[160px] truncate">
                                {p.vendedorNombre ?? "—"}
                              </div>
                            </TableCell>
                            <TableCell className="num px-3 py-2 text-right">
                              {money(p.valorPedido)}
                            </TableCell>
                            <TableCell className="num px-3 py-2 text-right">
                              {money(p.valorFacturado)}
                            </TableCell>
                            <TableCell className="num px-3 py-2 text-right font-bold text-slate-900">
                              {money(p.valorPendiente)}
                            </TableCell>
                            <TableCell className="px-3 py-2">
                              <AvanceFacturado porcentaje={p.porcentajeFacturado} />
                            </TableCell>
                            <TableCell className="num px-3 py-2 text-right">
                              <DiasAbierto dias={p.diasAbierto} />
                            </TableCell>
                            <TableCell className="px-3 py-2 text-right">
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-7 text-xs"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDetalle(p);
                                }}
                              >
                                Ver detalle
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </Fragment>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <Table>
                  <TableHeader className="sticky top-0 bg-slate-100">
                    <TableRow className="hover:bg-slate-100">
                      <TableHead className={cabeceraPend}>Cliente</TableHead>
                      <TableHead className={`${cabeceraPend} text-right`}>Pedidos</TableHead>
                      <TableHead className={`${cabeceraPend} text-right`}>Valor pedidos</TableHead>
                      <TableHead className={`${cabeceraPend} text-right`}>Facturado</TableHead>
                      <TableHead className={`${cabeceraPend} text-right`}>Pendiente</TableHead>
                      <TableHead className={cabeceraPend}>Avance</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="text-xs text-slate-800">
                    {clientes.map((c) => (
                      <TableRow
                        key={c.clave}
                        className="cursor-pointer"
                        title="Ver los pedidos de este cliente"
                        onClick={() => {
                          setFiltro(c.clienteNit ?? c.clienteNombre ?? "");
                          setVista("pedido");
                        }}
                      >
                        <TableCell className="px-3 py-2">
                          <button
                            type="button"
                            className="max-w-[260px] truncate text-left font-semibold underline-offset-2 hover:underline"
                            onClick={(e) => {
                              e.stopPropagation();
                              setFiltro(c.clienteNit ?? c.clienteNombre ?? "");
                              setVista("pedido");
                            }}
                          >
                            {c.clienteNombre ?? "Sin cliente"}
                          </button>
                          {c.clienteNit && (
                            <div className="font-mono text-xs text-slate-500">{c.clienteNit}</div>
                          )}
                        </TableCell>
                        <TableCell className="num px-3 py-2 text-right">{c.pedidos}</TableCell>
                        <TableCell className="num px-3 py-2 text-right">
                          {money(c.valorPedido)}
                        </TableCell>
                        <TableCell className="num px-3 py-2 text-right">
                          {money(c.valorFacturado)}
                        </TableCell>
                        <TableCell className="num px-3 py-2 text-right font-bold text-slate-900">
                          {money(c.valorPendiente)}
                        </TableCell>
                        <TableCell className="px-3 py-2">
                          <AvanceFacturado porcentaje={c.porcentajeFacturado} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          )}
        </div>
      )}
      <DetallePedidoTrazabilidadDialog
        clienteRowId={detalle?.clienteRowId ?? null}
        pedidoRowId={detalle && detalle.clienteRowId !== null ? detalle.pedidoRowId : null}
        titulo={detalle ? `Pedido ${detalle.consecutivo ?? detalle.pedidoRowId}` : undefined}
        pedidoComercialId={detalle?.pedidoComercialId}
        onClose={() => setDetalle(null)}
      />
    </PanelColapsable>
  );
}

function Ventas() {
  const { user } = useSession();
  const { centro, loading } = useCentroComercial();

  return (
    <AppShell
      title="Ventas"
      description="Centro Operativo Comercial — qué puedo vender, qué no puedo comprometer y qué cliente requiere atención hoy"
    >
      <PanelDisponibilidad key={user?.tenantId ?? "sin-empresa"} />
      <PanelLotesProducto key={`lotes-${user?.tenantId ?? "sin-empresa"}`} />
      <PanelPedidosPendientes key={`pendientes-${user?.tenantId ?? "sin-empresa"}`} />

      {loading && <BloqueCargando className="mt-4" etiqueta="Cargando..." />}

      {!loading && !centro.disponible && (
        <div className="mt-4 panel p-5 bg-white border-slate-200 shadow-2xs text-xs text-slate-500">
          {centro.motivo ?? "Centro Comercial no disponible."}
        </div>
      )}

      {!loading && centro.disponible && (
        <>
          {(centro.productosEnRiesgoQuiebre ?? []).length > 0 && (
            <PanelColapsable
              className="mt-4"
              defaultOpen={false}
              title={
                <span className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-estado-orange-fg" /> No comprometer sin
                  revisar
                </span>
              }
              description="Productos con riesgo real de quedarse sin stock — revisa antes de prometer una fecha de entrega"
              actions={
                <span className="rounded-full bg-estado-orange-bg px-2 py-0.5 text-xs font-bold text-estado-orange-fg">
                  {(centro.productosEnRiesgoQuiebre ?? []).length}
                </span>
              }
            >
              <div className="space-y-2">
                {(centro.productosEnRiesgoQuiebre ?? []).slice(0, 10).map((p) => (
                  <div
                    key={p.itemRowId}
                    className="rounded-lg border border-estado-orange-border bg-estado-orange-bg px-3 py-2"
                  >
                    <p className="text-xs font-bold text-estado-orange-fg">{p.titulo}</p>
                    <p className="mt-0.5 text-xs text-slate-600">{p.motivo}</p>
                  </div>
                ))}
              </div>
              <Link
                to="/inventario"
                className="mt-3 inline-block text-xs font-semibold text-blue-700 hover:underline"
              >
                Ver Centro de Decisiones
              </Link>
            </PanelColapsable>
          )}

          {(centro.productosEnRiesgoQuiebre ?? []).length === 0 && (
            <div className="mt-4 panel p-5 bg-white border-slate-200 shadow-2xs text-xs text-slate-500">
              Nada urgente que atender hoy — sin productos en riesgo de quiebre.
            </div>
          )}

          <div className="mt-4 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs text-slate-500">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Clientes en riesgo (inactivos y con caídas fuertes) ahora vive en{" "}
              <Link to="/oportunidades" className="font-semibold text-blue-700 hover:underline">
                Oportunidades
              </Link>
              . Ventas es el centro operativo comercial — para tendencias, márgenes, top clientes/
              productos y evolución mensual, usa{" "}
              <Link to="/analitica" className="font-semibold text-blue-700 hover:underline">
                Analítica
              </Link>
              . RicoSoft todavía no tiene un modelo propio de Pedido/Cotización de venta — el
              histórico y las cifras de este módulo vienen en vivo de Siesa (v470_ventas +
              t461_cm_docto_factura_venta), igual que el resto del sistema.
            </span>
          </div>
        </>
      )}
    </AppShell>
  );
}
