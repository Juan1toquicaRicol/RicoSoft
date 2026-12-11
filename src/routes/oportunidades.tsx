import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronDown, Info, Loader2, Phone, TrendingDown } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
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
import { useOportunidadComercial, type OportunidadCliente } from "@/hooks/use-oportunidades";
import {
  useCentroComercial,
  useHistoricoComprasCliente,
  type ClienteEnRiesgo,
} from "@/hooks/use-ventas";
import {
  useSeguimientoOportunidad,
  useProximosSeguimientos,
  RESULTADOS_TERMINALES,
  type AccionContacto,
  type ResultadoContacto,
} from "@/hooks/use-oportunidades";
import { useCatalogo } from "@/hooks/use-catalogos";
import { formatCantidad, money } from "@/lib/data";
import { cn } from "@/lib/utils";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { requirePermisoGuard } from "@/lib/route-guards";
import { BloqueCargando } from "@/components/ui/bloque-cargando";

export const Route = createFileRoute("/oportunidades")({
  beforeLoad: requirePermisoGuard(PERMISOS_SISTEMA.ANALITICA_VER),
  head: () => ({
    meta: [
      { title: "Oportunidades | RicoSoft" },
      {
        name: "description",
        content:
          "Oportunidad comercial: qué le podemos vender a cada cliente con el inventario disponible hoy, según su historial real de compras — con seguimiento comercial.",
      },
      { property: "og:title", content: "Oportunidades | RicoSoft" },
      {
        property: "og:description",
        content: "A quién le podemos vender el inventario disponible.",
      },
    ],
  }),
  component: Oportunidades,
});

function Oportunidades() {
  const { oportunidad, loading } = useOportunidadComercial();
  const { centro: centroComercial, loading: cargandoCentroComercial } = useCentroComercial();
  const {
    pendientes,
    loading: cargandoPendientes,
    refresh: refrescarPendientes,
  } = useProximosSeguimientos();

  return (
    <AppShell
      title="Oportunidades"
      description="Clientes que ya compran productos que tenemos disponibles hoy — según su historial real de compras en Siesa"
    >
      {/* "¿Qué cliente estoy perdiendo?" primero — antes que a quién le
          podemos vender y que los seguimientos pendientes. */}
      {!cargandoCentroComercial &&
        centroComercial.disponible &&
        ((centroComercial.clientesInactivos ?? []).length > 0 ||
          (centroComercial.caidasClientesTop ?? []).length > 0) && (
          <div className="mb-4 panel p-5 bg-white border-slate-200 shadow-2xs">
            <div className="flex items-center gap-2">
              <TrendingDown className="h-4 w-4 text-estado-danger-fg" />
              <h2 className="text-sm font-bold text-slate-900">Clientes en riesgo</h2>
            </div>
            <p className="text-xs text-slate-500">
              Clientes recurrentes que dejaron de comprar y caídas fuertes en clientes top —
              estimado a partir del histórico de compras
            </p>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-estado-danger-border bg-red-50/60 p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-estado-danger-fg">
                  Venta estimada en riesgo
                </p>
                <p className="num mt-1 text-xl font-bold text-estado-danger-fg">
                  {money(centroComercial.totalVentaEnRiesgo ?? 0)}
                </p>
                <p className="mt-1 text-xs text-estado-danger-fg">
                  Estimado: promedio mensual histórico × días de inactividad
                </p>
              </div>
              <div className="rounded-xl border border-estado-warning-border bg-amber-50/60 p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-estado-warning-fg">
                  Material estimado en riesgo
                </p>
                <p className="num mt-1 text-xl font-bold text-estado-warning-fg">
                  {formatCantidad(centroComercial.totalKilosEnRiesgo ?? 0, "KG")}
                </p>
                <p className="mt-1 text-xs text-estado-warning-fg">
                  Solo productos vendidos por kilo
                </p>
              </div>
            </div>

            {(centroComercial.clientesInactivos ?? []).length > 0 && (
              <div className="mt-5 overflow-x-auto">
                <Table>
                  <TableHeader className="bg-slate-100/80">
                    <TableRow className="hover:bg-slate-100/80">
                      <TableHead className="w-8" />
                      <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold">
                        Cliente
                      </TableHead>
                      <TableHead className="text-right text-xs uppercase tracking-wider text-slate-600 font-bold">
                        Inactivo hace
                      </TableHead>
                      <TableHead className="text-right text-xs uppercase tracking-wider text-slate-600 font-bold">
                        Promedio mensual
                      </TableHead>
                      <TableHead className="text-right text-xs uppercase tracking-wider text-slate-600 font-bold">
                        Venta estimada perdida
                      </TableHead>
                      <TableHead className="text-right text-xs uppercase tracking-wider text-slate-600 font-bold">
                        Kilos estimados
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(centroComercial.clientesInactivos ?? []).map((c) => (
                      <FilaClienteEnRiesgo key={c.clienteRowId} cliente={c} />
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}

            {(centroComercial.caidasClientesTop ?? []).length > 0 && (
              <div className="mt-5 border-t border-slate-200 pt-4">
                <h3 className="text-xs font-bold text-slate-900">Caídas fuertes este mes</h3>
                <ul className="mt-2 space-y-1.5">
                  {(centroComercial.caidasClientesTop ?? []).map((c) => (
                    <li
                      key={c.clienteRowId ?? c.clienteNombre}
                      className="flex items-center justify-between text-xs"
                    >
                      <span className="min-w-0 truncate text-slate-700">
                        {c.clienteNombre ?? "Cliente sin nombre"}
                      </span>
                      <span className="num shrink-0 font-semibold text-estado-danger-fg">
                        -{c.caidaPct}% ({money(c.netoMesAnterior)} → {money(c.netoUltimoMes)})
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-4 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs text-slate-500">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Para riesgo de quiebre de inventario, usa{" "}
                <Link to="/ventas" className="font-semibold text-blue-700 hover:underline">
                  Ventas
                </Link>
                , el centro operativo comercial.
              </span>
            </div>
          </div>
        )}

      {/* "¿Qué debo hacer hoy?" — antes que la lista completa de oportunidades. */}
      {!cargandoPendientes && pendientes.length > 0 && (
        <div className="mb-4 panel p-5 bg-white border-slate-200 shadow-2xs">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Phone className="h-4 w-4 text-blue-700" /> Próximos seguimientos
          </h2>
          <p className="text-xs text-slate-500">Lo que quedó pendiente de contactar</p>
          <ul className="mt-3 space-y-2">
            {pendientes.slice(0, 8).map((s) => (
              <li
                key={s.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-800">{s.clienteNombre}</p>
                  <p className="text-xs text-slate-500">{s.proximaAccion}</p>
                </div>
                <span className="num shrink-0 font-semibold text-slate-600">
                  {s.proximoSeguimientoFecha
                    ? new Date(s.proximoSeguimientoFecha).toLocaleDateString("es-CO", {
                        timeZone: "UTC",
                      })
                    : "—"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {loading && <BloqueCargando etiqueta="Cargando..." />}

      {!loading && !oportunidad.disponible && (
        <div className="panel p-5 bg-white border-slate-200 shadow-2xs text-xs text-slate-500">
          {oportunidad.motivo ?? "Oportunidad comercial no disponible."}
        </div>
      )}

      {!loading && oportunidad.disponible && (
        <>
          <div className="panel p-5 bg-white border-slate-200 shadow-2xs">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">A quién le podemos vender</h2>
                <p className="text-xs text-slate-500">
                  Clientes que ya compran productos que tenemos disponibles hoy — hasta ~1 mes de su
                  ritmo de compra histórico
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs font-semibold text-slate-500">Potencial total</p>
                <p className="num text-lg font-bold text-blue-700">
                  {money(oportunidad.totalPotencialVenta ?? 0)}
                </p>
              </div>
            </div>

            {(oportunidad.clientes ?? []).length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">
                No hay coincidencias entre lo disponible y el historial de compras reciente.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {(oportunidad.clientes ?? []).map((cl) => (
                  <TarjetaOportunidadCliente
                    key={cl.clienteRowId ?? cl.clienteNombre}
                    cliente={cl}
                    onSeguimientoRegistrado={refrescarPendientes}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="mt-4 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs text-slate-500">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Cruza qué le compra cada cliente (últimos 12 meses reales) contra qué hay disponible
              hoy — la cantidad ofertable se limita a ~1 mes de ritmo histórico de compra, nunca
              más. El seguimiento comercial (llamadas, cotizaciones, próxima acción) es una capa
              ligera de gestión de contacto, no un CRM completo.
            </span>
          </div>
        </>
      )}
    </AppShell>
  );
}

/**
 * Fila expandible de "Clientes en riesgo": al desplegar, responde "¿qué
 * dejó de comprar este cliente?" y "¿cuánto compraba antes?" sin sacar al
 * vendedor de Oportunidades. Reutiliza GET /ventas/clientes/:id/historico
 * (carga perezosa, solo al abrir) — ningún cálculo nuevo en frontend.
 */
function FilaClienteEnRiesgo({ cliente: c }: { cliente: ClienteEnRiesgo }) {
  const [abierto, setAbierto] = useState(false);
  const { consultar, loading } = useHistoricoComprasCliente();
  const [historico, setHistorico] = useState<Awaited<ReturnType<typeof consultar>> | null>(null);

  const handleToggle = async () => {
    const next = !abierto;
    setAbierto(next);
    if (next && !historico) {
      try {
        setHistorico(await consultar(c.clienteRowId));
      } catch {
        // El hook ya expone `error`; el detalle simplemente no se llena.
      }
    }
  };

  return (
    <>
      <TableRow className="cursor-pointer hover:bg-slate-50/80" onClick={handleToggle}>
        <TableCell className="w-8">
          <ChevronDown
            className={`h-3.5 w-3.5 text-slate-500 transition-transform ${abierto ? "rotate-180" : ""}`}
          />
        </TableCell>
        <TableCell className="text-xs font-semibold text-slate-800">
          {c.clienteNombre ?? "Cliente sin nombre"}
        </TableCell>
        <TableCell className="text-right text-xs">
          <span
            className={cn(
              "num font-semibold",
              c.severidad === "alta" ? "text-estado-danger-fg" : "text-estado-warning-fg",
            )}
          >
            {c.diasInactivo} días
          </span>
        </TableCell>
        <TableCell className="num text-right text-xs text-slate-600">
          {money(c.promedioMensualNeto)}
        </TableCell>
        <TableCell className="num text-right text-xs font-bold text-slate-900">
          {money(c.ventaEstimadaPerdida)}
        </TableCell>
        <TableCell className="num text-right text-xs text-slate-600">
          {c.kilosEstimadosPerdidos > 0 ? formatCantidad(c.kilosEstimadosPerdidos, "KG") : "—"}
        </TableCell>
      </TableRow>
      {abierto && (
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={6} className="bg-slate-50/60 px-6 py-4">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Qué le compraba este cliente (últimos 12 meses)
            </p>
            {loading && !historico && (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando historial de compras...
              </p>
            )}
            {historico && !historico.disponible && (
              <p className="mt-2 text-xs text-slate-500">
                {historico.motivo ?? "Sin datos disponibles."}
              </p>
            )}
            {historico?.disponible &&
              ((historico.productos ?? []).length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">
                  Sin compras registradas en el período.
                </p>
              ) : (
                <div className="mt-2 overflow-x-auto">
                  <Table>
                    <TableHeader className="bg-slate-100">
                      <TableRow className="hover:bg-slate-100">
                        <TableHead className="text-xs uppercase tracking-wider text-slate-500 font-bold">
                          Producto
                        </TableHead>
                        <TableHead className="text-right text-xs uppercase tracking-wider text-slate-500 font-bold">
                          Cantidad
                        </TableHead>
                        <TableHead className="text-right text-xs uppercase tracking-wider text-slate-500 font-bold">
                          Valor histórico
                        </TableHead>
                        <TableHead className="text-right text-xs uppercase tracking-wider text-slate-500 font-bold">
                          Veces comprado
                        </TableHead>
                        <TableHead className="text-right text-xs uppercase tracking-wider text-slate-500 font-bold">
                          Última compra
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(historico.productos ?? []).map((p) => (
                        <TableRow key={p.itemRowId}>
                          <TableCell className="text-xs text-slate-700">
                            {p.descripcion ?? p.referencia ?? "Producto sin descripción"}
                          </TableCell>
                          <TableCell className="num text-right text-xs text-slate-600">
                            {formatCantidad(p.cantidadHistorica, p.unidadMedida)}
                          </TableCell>
                          <TableCell className="num text-right text-xs text-slate-600">
                            {money(p.netoHistorico)}
                          </TableCell>
                          <TableCell className="num text-right text-xs text-slate-600">
                            {p.numCompras}
                          </TableCell>
                          <TableCell className="text-right text-xs text-slate-500">
                            {new Date(p.ultimaCompra).toLocaleDateString("es-CO", {
                              timeZone: "UTC",
                            })}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ))}
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

const TABS = ["compras", "seguimiento"] as const;
type Tab = (typeof TABS)[number];

function TarjetaOportunidadCliente({
  cliente: cl,
  onSeguimientoRegistrado,
}: {
  cliente: OportunidadCliente;
  onSeguimientoRegistrado: () => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [tab, setTab] = useState<Tab>("compras");
  const clienteRowId = cl.clienteRowId;

  const { consultar: consultarHistorico, loading: cargandoHistorico } =
    useHistoricoComprasCliente();
  const [historico, setHistorico] = useState<Awaited<ReturnType<typeof consultarHistorico>> | null>(
    null,
  );

  const seguimiento = useSeguimientoOportunidad(abierto ? clienteRowId : null);
  const { data: resultadosCatalogo } = useCatalogo("RESULTADO_CONTACTO_OPORTUNIDAD");
  const etiquetaResultado = (clave: string) =>
    resultadosCatalogo.find((r) => r.clave === clave)?.etiqueta ?? clave;

  const handleToggle = async () => {
    const next = !abierto;
    setAbierto(next);
    if (next && !historico && clienteRowId !== null) {
      try {
        setHistorico(await consultarHistorico(clienteRowId));
      } catch {
        // El hook ya expone `error`.
      }
    }
  };

  return (
    <div className="rounded-xl border border-slate-200">
      <div
        className="flex cursor-pointer items-center justify-between gap-3 p-4"
        onClick={handleToggle}
      >
        <div className="flex min-w-0 items-center gap-2">
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform ${abierto ? "rotate-180" : ""}`}
          />
          <span className="min-w-0 truncate text-xs font-bold text-slate-800">
            {cl.clienteNombre ?? "Cliente sin nombre"}
          </span>
          {seguimiento.estadoActual && (
            <Badge
              variant="outline"
              className="border-slate-200 bg-slate-50 text-xs text-slate-600"
            >
              {etiquetaResultado(seguimiento.estadoActual)}
            </Badge>
          )}
        </div>
        <span className="num shrink-0 text-xs font-bold text-blue-700">
          {money(cl.potencialTotal)}
        </span>
      </div>

      {!abierto && (
        <ul className="space-y-1 px-4 pb-4">
          {cl.productos.slice(0, 3).map((p) => (
            <li key={p.itemRowId} className="flex items-center justify-between text-xs">
              <span className="min-w-0 truncate text-slate-600">
                {p.descripcion ?? "Producto sin descripción"}
              </span>
              <span className="num shrink-0 text-slate-500">
                {formatCantidad(p.cantidadOfertable, p.unidadMedida)} · {money(p.potencialVenta)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {abierto && (
        <div className="border-t border-slate-200 p-4">
          <div className="mb-1">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Productos con oportunidad
            </p>
            <ul className="mt-1 space-y-1">
              {cl.productos.map((p) => (
                <li key={p.itemRowId} className="flex items-center justify-between text-xs">
                  <span className="min-w-0 truncate text-slate-600">
                    {p.descripcion ?? "Producto sin descripción"}
                    {p.referencia && <span className="text-slate-500"> · {p.referencia}</span>}
                  </span>
                  <span className="num shrink-0 text-slate-500">
                    {formatCantidad(p.cantidadOfertable, p.unidadMedida)} ·{" "}
                    {money(p.potencialVenta)}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-4 flex gap-4 border-b border-slate-200 text-xs font-semibold text-slate-500">
            <button
              type="button"
              onClick={() => setTab("compras")}
              className={`cursor-pointer border-b-2 pb-2 ${tab === "compras" ? "border-blue-700 text-blue-700" : "border-transparent hover:text-slate-800"}`}
            >
              Histórico de compras
            </button>
            <button
              type="button"
              onClick={() => setTab("seguimiento")}
              className={`cursor-pointer border-b-2 pb-2 ${tab === "seguimiento" ? "border-blue-700 text-blue-700" : "border-transparent hover:text-slate-800"}`}
            >
              Seguimiento comercial
            </button>
          </div>

          {tab === "compras" && (
            <div className="pt-3">
              {cargandoHistorico && !historico && (
                <p className="flex items-center gap-1.5 text-xs text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando historial de compras...
                </p>
              )}
              {historico && !historico.disponible && (
                <p className="text-xs text-slate-500">
                  {historico.motivo ?? "Sin datos disponibles."}
                </p>
              )}
              {historico?.disponible &&
                ((historico.productos ?? []).length === 0 ? (
                  <p className="text-xs text-slate-500">Sin compras registradas en el período.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-slate-100/80">
                        <TableRow className="hover:bg-slate-100/80">
                          <TableHead className="text-xs uppercase tracking-wider text-slate-500 font-bold">
                            Producto
                          </TableHead>
                          <TableHead className="text-right text-xs uppercase tracking-wider text-slate-500 font-bold">
                            Cantidad
                          </TableHead>
                          <TableHead className="text-right text-xs uppercase tracking-wider text-slate-500 font-bold">
                            Valor histórico
                          </TableHead>
                          <TableHead className="text-right text-xs uppercase tracking-wider text-slate-500 font-bold">
                            Veces
                          </TableHead>
                          <TableHead className="text-right text-xs uppercase tracking-wider text-slate-500 font-bold">
                            Última compra
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(historico.productos ?? []).map((p) => (
                          <TableRow key={p.itemRowId}>
                            <TableCell className="text-xs text-slate-700">
                              {p.descripcion ?? p.referencia ?? "Producto sin descripción"}
                            </TableCell>
                            <TableCell className="num text-right text-xs text-slate-600">
                              {formatCantidad(p.cantidadHistorica, p.unidadMedida)}
                            </TableCell>
                            <TableCell className="num text-right text-xs text-slate-600">
                              {money(p.netoHistorico)}
                            </TableCell>
                            <TableCell className="num text-right text-xs text-slate-600">
                              {p.numCompras}
                            </TableCell>
                            <TableCell className="text-right text-xs text-slate-500">
                              {new Date(p.ultimaCompra).toLocaleDateString("es-CO", {
                                timeZone: "UTC",
                              })}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                ))}
            </div>
          )}

          {tab === "seguimiento" && (
            <SeguimientoComercial
              clienteNombre={cl.clienteNombre ?? "Cliente sin nombre"}
              seguimiento={seguimiento}
              onRegistrado={onSeguimientoRegistrado}
            />
          )}
        </div>
      )}
    </div>
  );
}

function SeguimientoComercial({
  clienteNombre,
  seguimiento,
  onRegistrado,
}: {
  clienteNombre: string;
  seguimiento: ReturnType<typeof useSeguimientoOportunidad>;
  onRegistrado: () => void;
}) {
  const [mostrarForm, setMostrarForm] = useState(false);
  const [accion, setAccion] = useState<AccionContacto>("Llamada");
  const [resultado, setResultado] = useState<ResultadoContacto>("Contactado");
  const [comentario, setComentario] = useState("");
  const [proximaAccion, setProximaAccion] = useState("");
  const [proximaFecha, setProximaFecha] = useState("");
  const [guardando, setGuardando] = useState(false);

  const {
    data: accionesCatalogo,
    isLoading: cargandoAcciones,
    error: errorAcciones,
  } = useCatalogo("ACCION_CONTACTO_OPORTUNIDAD");
  const {
    data: resultadosCatalogo,
    isLoading: cargandoResultados,
    error: errorResultados,
  } = useCatalogo("RESULTADO_CONTACTO_OPORTUNIDAD");
  const etiquetaResultado = (clave: string) =>
    resultadosCatalogo.find((r) => r.clave === clave)?.etiqueta ?? clave;

  const esTerminal = RESULTADOS_TERMINALES.has(resultado);

  const handleGuardar = async () => {
    if (!esTerminal && (!proximaAccion.trim() || !proximaFecha)) {
      toast.error(
        "Una oportunidad activa requiere próxima acción y fecha (solo se omiten si el resultado es 'No interesado' o 'Venta realizada').",
      );
      return;
    }
    setGuardando(true);
    try {
      await seguimiento.registrar({
        clienteNombre,
        accion,
        resultado,
        comentario: comentario.trim() || undefined,
        proximaAccion: esTerminal ? undefined : proximaAccion.trim(),
        proximoSeguimientoFecha: esTerminal ? undefined : new Date(proximaFecha).toISOString(),
      });
      toast.success("Seguimiento registrado.");
      setMostrarForm(false);
      setComentario("");
      setProximaAccion("");
      setProximaFecha("");
      onRegistrado();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error al registrar el seguimiento.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="pt-3">
      {seguimiento.proximoSeguimiento && (
        <div className="mb-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs">
          <p className="font-bold text-blue-800">
            Próximo paso: {seguimiento.proximoSeguimiento.accion}
          </p>
          <p className="text-blue-700">
            {new Date(seguimiento.proximoSeguimiento.fecha).toLocaleDateString("es-CO", {
              timeZone: "UTC",
            })}
          </p>
        </div>
      )}

      {!mostrarForm ? (
        <Button size="sm" variant="outline" onClick={() => setMostrarForm(true)}>
          + Registrar seguimiento
        </Button>
      ) : (
        <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">Acción de contacto</Label>
              <Select
                value={accion}
                disabled={cargandoAcciones}
                onValueChange={(v) => setAccion(v as AccionContacto)}
              >
                <SelectTrigger className="h-8 bg-white text-xs">
                  <SelectValue placeholder={cargandoAcciones ? "Cargando..." : undefined} />
                </SelectTrigger>
                <SelectContent className="bg-white">
                  {accionesCatalogo.map((a) => (
                    <SelectItem key={a.id} value={a.clave} className="text-xs">
                      {a.etiqueta}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errorAcciones && (
                <p className="text-xs text-estado-danger-fg">No se pudieron cargar las acciones.</p>
              )}
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Resultado</Label>
              <Select
                value={resultado}
                disabled={cargandoResultados}
                onValueChange={(v) => setResultado(v as ResultadoContacto)}
              >
                <SelectTrigger className="h-8 bg-white text-xs">
                  <SelectValue placeholder={cargandoResultados ? "Cargando..." : undefined} />
                </SelectTrigger>
                <SelectContent className="bg-white">
                  {resultadosCatalogo.map((r) => (
                    <SelectItem key={r.id} value={r.clave} className="text-xs">
                      {r.etiqueta}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errorResultados && (
                <p className="text-xs text-estado-danger-fg">
                  No se pudieron cargar los resultados.
                </p>
              )}
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Comentario (opcional)</Label>
            <Textarea
              value={comentario}
              onChange={(e) => setComentario(e.target.value)}
              rows={2}
              className="bg-white text-xs"
            />
          </div>
          {!esTerminal && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Próxima acción *</Label>
                <Input
                  value={proximaAccion}
                  onChange={(e) => setProximaAccion(e.target.value)}
                  placeholder="Ej. Enviar cotización"
                  className="h-8 bg-white text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Fecha de seguimiento *</Label>
                <Input
                  type="date"
                  value={proximaFecha}
                  onChange={(e) => setProximaFecha(e.target.value)}
                  className="h-8 bg-white text-xs"
                />
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setMostrarForm(false)}
              disabled={guardando}
            >
              Cancelar
            </Button>
            <Button size="sm" onClick={handleGuardar} disabled={guardando}>
              {guardando ? "Guardando..." : "Guardar"}
            </Button>
          </div>
        </div>
      )}

      <div className="mt-4">
        <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Historial</p>
        {seguimiento.loading && seguimiento.seguimientos.length === 0 && (
          <BloqueCargando className="mt-1" etiqueta="Cargando..." />
        )}
        {seguimiento.seguimientos.length === 0 && !seguimiento.loading ? (
          <p className="mt-1 text-xs text-slate-500">Sin seguimiento registrado todavía.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {seguimiento.seguimientos.map((s) => (
              <li key={s.id} className="rounded-lg border border-slate-200 px-3 py-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800">
                    {s.accion} · {etiquetaResultado(s.resultado)}
                  </span>
                  <span className="text-xs text-slate-500">
                    {new Date(s.createdAt).toLocaleString("es-CO", { timeZone: "UTC" })}
                  </span>
                </div>
                {s.comentario && <p className="mt-1 text-slate-600">{s.comentario}</p>}
                <p className="mt-1 text-xs text-slate-500">{s.usuario}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
