import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronDown, ChevronLeft, ChevronRight, Info } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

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
import {
  useHistoricoVentas,
  useVentasAnuales,
  useVentasGerencial,
  useVentasPorVendedor,
} from "@/hooks/use-analitica";
import { compact, formatCantidad, money } from "@/lib/data";
import { CURSOR_BARRA, ESTILO_TOOLTIP, PROPS_BARRA, PROPS_EJE, resumenSerie } from "@/lib/graficas";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { requirePermisoGuard } from "@/lib/route-guards";
import { hasPermission } from "@/lib/session";
import { useSession } from "@/lib/session-context";

const HISTORICO_PAGE_SIZE = 20;

const DESCRIPCION_ANALITICA =
  "Resumen de ventas basado en datos de Siesa y análisis personalizados";

const MESES_CORTOS_VENTAS = [
  "",
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
];

export const Route = createFileRoute("/analitica")({
  beforeLoad: requirePermisoGuard(PERMISOS_SISTEMA.ANALITICA_VER),
  head: () => ({
    meta: [
      { title: "Analítica | RicoSoft" },
      {
        name: "description",
        content: DESCRIPCION_ANALITICA,
      },
      { property: "og:title", content: "Analítica | RicoSoft" },
      {
        property: "og:description",
        content: DESCRIPCION_ANALITICA,
      },
    ],
  }),
  component: Analitica,
});

/** "Desde DD/MM/YYYY hasta DD/MM/YYYY" del mes calendario indicado — para que el usuario siempre sepa qué período está viendo, no solo "este mes". */
function formatearRangoMes(anio: number, mes: number): string {
  const inicio = new Date(Date.UTC(anio, mes - 1, 1));
  const fin = new Date(Date.UTC(anio, mes, 0));
  const fmt = (d: Date) =>
    d.toLocaleDateString("es-CO", {
      timeZone: "UTC",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  return `Desde ${fmt(inicio)} hasta ${fmt(fin)}`;
}

function Analitica() {
  return (
    <AppShell title="Analítica" description={DESCRIPCION_ANALITICA}>
      <AnaliticaResumen />
    </AppShell>
  );
}

/** Falla de red/servidor de una sección (distinta de una respuesta válida "sin datos"), con reintento solo de esa sección. */
function ErrorSeccion({
  titulo,
  mensaje,
  onReintentar,
  className = "",
}: {
  titulo: string;
  mensaje: string;
  onReintentar: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-300 bg-white p-4 text-xs text-slate-700 shadow-2xs ${className}`}
    >
      <div>
        <p className="font-bold text-slate-900">{titulo}</p>
        <p className="mt-0.5 text-slate-500">{mensaje}</p>
      </div>
      <Button size="sm" variant="outline" onClick={onReintentar}>
        Reintentar
      </Button>
    </div>
  );
}

/**
 * Contenido histórico de Analítica (los paneles fijos previos a la P0 de
 * constructor de análisis): sigue reutilizando exactamente los mismos hooks
 * y endpoints de siempre — la lógica/cálculos no se tocan, solo se movieron
 * a este componente. "Mis análisis" y el constructor viven ahora en
 * Comercial · Objetivos.
 */
/** Ventas netas de enero a diciembre, con selector de año (GET /analitica/ventas/anual). */
function EvolucionVentasAnual() {
  const [anio, setAnio] = useState<number | null>(null);
  const { datos, loading, error } = useVentasAnuales(anio);
  const anios = datos.aniosDisponibles ?? [];
  const anioActual = datos.anio ?? anio;
  const posicion = anioActual != null ? anios.indexOf(anioActual) : -1;
  // aniosDisponibles va del más reciente al más antiguo.
  const anterior = posicion >= 0 ? anios[posicion + 1] : undefined;
  const siguiente = posicion > 0 ? anios[posicion - 1] : undefined;
  const serie = (datos.meses ?? []).map((m) => ({
    mes: MESES_CORTOS_VENTAS[m.mes],
    neto: m.neto,
  }));

  return (
    <div className="panel p-5 bg-white border-slate-200 shadow-2xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Evolución de ventas</h2>
          <p className="text-xs text-slate-500">Ventas netas de enero a diciembre</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            onClick={() => anterior != null && setAnio(anterior)}
            disabled={anterior == null || loading}
            aria-label="Año anterior"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <select
            className="h-8 rounded-md border border-slate-200 bg-white px-2 text-sm font-semibold text-slate-900"
            value={anioActual ?? ""}
            onChange={(e) => setAnio(Number(e.target.value))}
            disabled={anios.length === 0 || loading}
            aria-label="Año de ventas"
          >
            {anios.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            onClick={() => siguiente != null && setAnio(siguiente)}
            disabled={siguiente == null || loading}
            aria-label="Año siguiente"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {datos.disponible && datos.totalNeto != null && (
        <p className="mt-2 text-xs text-slate-500">
          Total del año:{" "}
          <span className="text-sm font-bold text-slate-900 tabular-nums">
            {money(datos.totalNeto)}
          </span>
        </p>
      )}

      {loading ? (
        <div role="status" className="mt-4 h-[220px] animate-pulse rounded-md bg-slate-100">
          <span className="sr-only">Cargando ventas del año…</span>
        </div>
      ) : error || !datos.disponible ? (
        <p className="mt-4 text-xs text-slate-500">
          {error || datos.motivo || "No hay datos de ventas para este año."}
        </p>
      ) : (
        <div
          className="mt-4 h-[220px]"
          role="img"
          aria-label={resumenSerie(
            `Ventas netas ${anioActual}`,
            serie
              .filter((p) => p.neto != null)
              .map((p) => ({ etiqueta: p.mes, valor: p.neto as number })),
            money,
          )}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={serie}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="mes" {...PROPS_EJE} interval={0} />
              <YAxis {...PROPS_EJE} width={56} tickFormatter={(v) => compact(v)} />
              <Tooltip
                contentStyle={ESTILO_TOOLTIP}
                cursor={CURSOR_BARRA}
                formatter={(v: number) => [money(v), "Venta neta"]}
              />
              <Bar dataKey="neto" fill="var(--chart-1)" {...PROPS_BARRA} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      {!loading && datos.disponible && serie.some((p) => p.neto == null) && (
        <p className="mt-2 text-xs text-slate-500">Los meses que aún no llegan aparecen vacíos.</p>
      )}
    </div>
  );
}

function AnaliticaResumen() {
  const {
    ventas,
    loading: cargandoVentas,
    error: errorVentas,
    refresh: recargarVentas,
  } = useVentasGerencial();
  const vendedoresVentas = useVentasPorVendedor();
  // Abrir la factura de una venta de hoy usa GET /ventas/facturas/:id (ventas.ver); sin ese permiso
  // el número se muestra pero no es un enlace.
  const { user } = useSession();
  const puedeVerFacturas = hasPermission(user, PERMISOS_SISTEMA.VENTAS_VER);
  const [facturaAbierta, setFacturaAbierta] = useState<{
    id: number;
    numero: string | null;
  } | null>(null);
  const cargandoVendedores = vendedoresVentas.loading;
  const errorVendedores = vendedoresVentas.error;

  const [historicoBusqueda, setHistoricoBusqueda] = useState("");
  const [historicoBusquedaDebounced, setHistoricoBusquedaDebounced] = useState("");
  const [historicoDesde, setHistoricoDesde] = useState("");
  const [historicoHasta, setHistoricoHasta] = useState("");
  const [historicoPage, setHistoricoPage] = useState(1);

  // Drill-down (P0 Comercial): KPI/gráfico -> cliente/vendedor/producto ->
  // documento Siesa. Clic en una fila de cualquiera de las tablas de
  // "Inteligencia" filtra el histórico de abajo a esa entidad exacta —
  // nunca texto libre, siempre el rowid ya resuelto por el backend.
  const [drillDown, setDrillDown] = useState<{
    tipo: "cliente" | "vendedor" | "producto";
    id: number;
    nombre: string;
  } | null>(null);

  // El histórico puede ser pesado (85.000+ documentos) y no debe competir
  // con la información operacional del día — se carga solo cuando el
  // usuario lo pide explícitamente, o cuando hace drill-down desde otra
  // sección (eso también cuenta como pedirlo).
  const [historicoCargado, setHistoricoCargado] = useState(false);

  const historico = useHistoricoVentas(
    {
      desde: historicoDesde || undefined,
      hasta: historicoHasta || undefined,
      search: historicoBusquedaDebounced || undefined,
      page: historicoPage,
      pageSize: HISTORICO_PAGE_SIZE,
      clienteRowId: drillDown?.tipo === "cliente" ? drillDown.id : undefined,
      vendedorRowId: drillDown?.tipo === "vendedor" ? drillDown.id : undefined,
      itemRowId: drillDown?.tipo === "producto" ? drillDown.id : undefined,
    },
    historicoCargado,
  );

  // useHistoricoVentas arranca con loading=false mientras está deshabilitado: en el primer render
  // tras pedirlo habría un instante "sin cargar y sin datos" que se vería como "No disponible.".
  // Se trata como cargando hasta que el hook haya reportado loading=true al menos una vez.
  const [historicoVioCarga, setHistoricoVioCarga] = useState(false);
  useEffect(() => {
    if (historico.loading) setHistoricoVioCarga(true);
  }, [historico.loading]);
  const cargandoHistorico = historico.loading || !historicoVioCarga;

  useEffect(() => {
    setHistoricoPage(1);
  }, [drillDown]);

  useEffect(() => {
    if (drillDown) setHistoricoCargado(true);
  }, [drillDown]);

  useEffect(() => {
    const t = setTimeout(() => setHistoricoBusquedaDebounced(historicoBusqueda), 300);
    return () => clearTimeout(t);
  }, [historicoBusqueda]);
  useEffect(() => {
    setHistoricoPage(1);
  }, [historicoDesde, historicoHasta, historicoBusquedaDebounced]);

  return (
    <>
      {ventas.disponible && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs text-slate-500">
          <span>
            Clientes en riesgo (inactivos y con caídas fuertes) ahora vive en{" "}
            <Link to="/oportunidades" className="font-semibold text-blue-700 hover:underline">
              Oportunidades
            </Link>
            .
          </span>
        </div>
      )}

      {ventas.disponible && ventas.periodoActual && (
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {/* "¿Qué está pasando AHORA?" primero — actividad de hoy antes
              que cualquier corte mensual/histórico. */}
          <div className="panel p-4 bg-white border-slate-200 shadow-2xs sm:col-span-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Total de ventas hoy
            </p>
            <p className="num mt-1 text-3xl font-bold text-slate-900">
              {vendedoresVentas.resumenHoy ? money(vendedoresVentas.resumenHoy.neto) : "—"}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              {vendedoresVentas.resumenHoy
                ? `${vendedoresVentas.resumenHoy.documentos} documentos hoy`
                : errorVendedores
                  ? "No se pudo cargar"
                  : "Sin datos de hoy"}
            </p>
          </div>
          <div className="panel p-4 bg-white border-slate-200 shadow-2xs">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Ventas hoy · kg/Toneladas
            </p>
            <p className="num mt-1 text-lg font-bold text-slate-900">
              {vendedoresVentas.resumenHoy
                ? formatCantidad(vendedoresVentas.resumenHoy.kilos, "KG")
                : "—"}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">Solo productos vendidos por kilo</p>
          </div>
          <div className="panel p-4 bg-white border-slate-200 shadow-2xs sm:col-span-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Venta del mes
            </p>
            <p className="num mt-1 text-lg font-bold text-slate-900">
              {money(ventas.periodoActual.neto)}
            </p>
            {ventas.variacionNetaPct !== null && ventas.variacionNetaPct !== undefined && (
              <p
                className={`mt-0.5 text-xs font-semibold ${ventas.variacionNetaPct >= 0 ? "text-blue-700" : "text-slate-500"}`}
              >
                {ventas.variacionNetaPct >= 0 ? "+" : ""}
                {ventas.variacionNetaPct}% vs. mes anterior
              </p>
            )}
          </div>
          <div className="panel p-4 bg-white border-slate-200 shadow-2xs">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Ventas mes · kg/Toneladas
            </p>
            <p className="num mt-1 text-lg font-bold text-slate-900">
              {vendedoresVentas.resumenMes
                ? formatCantidad(vendedoresVentas.resumenMes.kilos, "KG")
                : "—"}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">Solo productos vendidos por kilo</p>
          </div>
        </div>
      )}

      {ventas.disponible && <EvolucionVentasAnual />}

      {cargandoVentas && !ventas.disponible && (
        <div
          role="status"
          className="panel p-5 bg-white border-slate-200 shadow-2xs text-xs text-slate-500"
        >
          Cargando ventas…
        </div>
      )}

      {!cargandoVentas && errorVentas && (
        <ErrorSeccion
          titulo="No se pudieron cargar las ventas"
          mensaje={
            ventas.disponible
              ? `${errorVentas} Se muestran los últimos datos cargados.`
              : errorVentas
          }
          onReintentar={recargarVentas}
        />
      )}

      {!cargandoVentas && !errorVentas && !ventas.disponible && (
        <div className="panel p-5 bg-white border-slate-200 shadow-2xs text-xs text-slate-500">
          {ventas.motivo ?? "Ventas no disponibles."}
        </div>
      )}

      {cargandoVendedores && vendedoresVentas.vendedores.length === 0 && (
        <div role="status" className="mt-4 text-xs text-slate-500">
          Cargando ventas por vendedor…
        </div>
      )}

      {!cargandoVendedores && errorVendedores && (
        <ErrorSeccion
          className="mt-4"
          titulo="No se pudieron cargar las ventas del día y por vendedor"
          mensaje={
            vendedoresVentas.disponible
              ? `${errorVendedores} Se muestran los últimos datos cargados.`
              : errorVendedores
          }
          onReintentar={vendedoresVentas.refresh}
        />
      )}

      {!cargandoVendedores && !errorVendedores && !vendedoresVentas.disponible && (
        <div className="panel mt-4 p-5 bg-white border-slate-200 shadow-2xs text-xs text-slate-500">
          {vendedoresVentas.motivo ?? "Ventas por vendedor no disponibles."}
        </div>
      )}

      {/* "¿Cómo van las ventas de HOY?" — prioridad visual inmediatamente
          debajo de la evolución mensual: la actividad del día pesa más que
          cualquier análisis histórico (jerarquía: ahora > atención > acción
          > por qué > histórico). */}
      {vendedoresVentas.disponible && vendedoresVentas.detalleHoy.length > 0 && (
        <PanelColapsable
          className="mt-4"
          title="Detalle de hoy, por hora"
          description="Ritmo de venta del día — ayuda a detectar horas fuertes y horas débiles"
        >
          <div className="max-h-80 overflow-y-auto overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-100/80">
                <TableRow className="hover:bg-slate-100/80">
                  <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold">
                    Hora
                  </TableHead>
                  <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold">
                    Factura
                  </TableHead>
                  <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold">
                    Vendedor
                  </TableHead>
                  <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold">
                    Cliente
                  </TableHead>
                  <TableHead className="text-right text-xs uppercase tracking-wider text-slate-600 font-bold">
                    Neto
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {vendedoresVentas.detalleHoy.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell className="num text-xs text-slate-600">
                      {new Date(v.hora).toLocaleTimeString("es-CO", {
                        timeZone: "UTC",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-xs">
                      {v.numero && puedeVerFacturas ? (
                        <button
                          type="button"
                          className="font-semibold text-blue-700 hover:underline"
                          onClick={() => setFacturaAbierta({ id: v.id, numero: v.numero })}
                          title="Ver la factura"
                        >
                          {v.numero}
                        </button>
                      ) : (
                        <span className="text-slate-700">{v.numero ?? "—"}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-slate-700">
                      {v.vendedorNombre ?? "—"}
                    </TableCell>
                    <TableCell className="text-xs text-slate-700">
                      <div className="min-w-0 truncate max-w-[220px]">
                        {v.clienteNombre ?? "Sin cliente"}
                      </div>
                    </TableCell>
                    <TableCell className="num text-right text-xs font-semibold text-slate-900">
                      {money(v.neto)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <DetalleFacturaVentaDialog
            docRowId={facturaAbierta?.id ?? null}
            titulo={facturaAbierta?.numero}
            onCerrar={() => setFacturaAbierta(null)}
          />
        </PanelColapsable>
      )}

      {vendedoresVentas.disponible && vendedoresVentas.vendedores.length > 0 && (
        <PanelColapsable
          className="mt-4"
          title="Ventas diarias por vendedor"
          description={`Ranking por venta · ${ventas.periodoActual ? formatearRangoMes(ventas.periodoActual.anio, ventas.periodoActual.mes) : "mes actual"}${cargandoVendedores ? " · cargando…" : ""}`}
        >
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-100/80">
                <TableRow className="hover:bg-slate-100/80">
                  <TableHead className="w-8">
                    <span className="sr-only">Detalle</span>
                  </TableHead>
                  <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold">
                    Vendedor
                  </TableHead>
                  <TableHead className="text-right text-xs uppercase tracking-wider text-slate-600 font-bold">
                    Hoy
                  </TableHead>
                  <TableHead className="text-right text-xs uppercase tracking-wider text-slate-600 font-bold">
                    Ayer
                  </TableHead>
                  <TableHead className="text-right text-xs uppercase tracking-wider text-slate-600 font-bold">
                    Últimos 7 días
                  </TableHead>
                  <TableHead className="text-right text-xs uppercase tracking-wider text-slate-600 font-bold">
                    Mes actual
                  </TableHead>
                  <TableHead className="text-right text-xs uppercase tracking-wider text-slate-600 font-bold">
                    Ventas
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {vendedoresVentas.vendedores.map((v) => (
                  <FilaVendedor
                    key={v.vendedorRowId ?? v.vendedorNombre}
                    vendedor={v}
                    detalleHoy={vendedoresVentas.detalleHoy}
                    onVerHistorico={() =>
                      v.vendedorRowId &&
                      setDrillDown({
                        tipo: "vendedor",
                        id: v.vendedorRowId,
                        nombre: v.vendedorNombre ?? "Vendedor",
                      })
                    }
                  />
                ))}
              </TableBody>
            </Table>
          </div>
        </PanelColapsable>
      )}

      <div className="mt-6 mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
          <Info className="h-3.5 w-3.5" /> Histórico de ventas
        </div>
        {drillDown && (
          <button
            onClick={() => setDrillDown(null)}
            className="cursor-pointer rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100"
            title="Quitar filtro"
          >
            Filtrado por {drillDown.tipo}: {drillDown.nombre} ✕
          </button>
        )}
      </div>

      <div className="panel bg-white border-slate-200 rounded-lg overflow-hidden shadow-2xs">
        {!historicoCargado ? (
          <div className="flex flex-col items-center gap-3 p-10 text-center">
            <p className="max-w-md text-xs text-slate-500">
              El histórico completo de documentos de venta puede ser pesado — se carga solo cuando
              lo pides, para no competir con la información operacional del día.
            </p>
            <Button onClick={() => setHistoricoCargado(true)} className="gap-2">
              Cargar ventas históricas
            </Button>
          </div>
        ) : historico.error && !cargandoHistorico && historico.items.length === 0 ? (
          <ErrorSeccion
            className="m-4"
            titulo="No se pudo cargar el histórico de ventas"
            mensaje={historico.error}
            onReintentar={historico.refresh}
          />
        ) : !historico.disponible && !cargandoHistorico ? (
          <div className="p-5 text-xs text-slate-500">{historico.motivo ?? "No disponible."}</div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 border-b border-slate-200 p-4 sm:grid-cols-2 lg:flex lg:items-end lg:justify-between bg-slate-50/80">
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold text-slate-500 uppercase">Desde</Label>
                  <Input
                    type="date"
                    value={historicoDesde}
                    onChange={(e) => setHistoricoDesde(e.target.value)}
                    className="h-9 text-xs border-slate-300 bg-white"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold text-slate-500 uppercase">Hasta</Label>
                  <Input
                    type="date"
                    value={historicoHasta}
                    onChange={(e) => setHistoricoHasta(e.target.value)}
                    className="h-9 text-xs border-slate-300 bg-white"
                  />
                </div>
              </div>
              <Input
                value={historicoBusqueda}
                onChange={(e) => setHistoricoBusqueda(e.target.value)}
                placeholder="Buscar por cliente, NIT o vendedor..."
                className="h-9 w-full max-w-xs bg-white text-xs border-slate-300 shadow-2xs"
              />
            </div>

            <p className="border-b border-slate-200 bg-slate-50/80 px-4 pb-3 text-xs text-slate-500">
              Mostrando {historicoDesde || "los últimos 12 meses"}
              {historicoDesde ? "" : " (por defecto)"}
              {historicoHasta ? ` hasta ${historicoHasta}` : ""}.
            </p>

            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-100/80">
                  <TableRow className="hover:bg-slate-100/80">
                    <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold">
                      Fecha
                    </TableHead>
                    <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold">
                      Cliente
                    </TableHead>
                    <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold">
                      Vendedor
                    </TableHead>
                    <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold">
                      Referencia
                    </TableHead>
                    <TableHead className="text-right text-xs uppercase tracking-wider text-slate-600 font-bold">
                      Neto
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {cargandoHistorico && (
                    <TableRow>
                      <TableCell colSpan={5} className="py-8 text-center text-xs text-slate-500">
                        Cargando...
                      </TableCell>
                    </TableRow>
                  )}
                  {!cargandoHistorico && historico.error && (
                    <TableRow>
                      <TableCell colSpan={5} className="py-6">
                        <ErrorSeccion
                          titulo="No se pudo cargar esta página del histórico"
                          mensaje={historico.error}
                          onReintentar={historico.refresh}
                        />
                      </TableCell>
                    </TableRow>
                  )}
                  {!cargandoHistorico && !historico.error && historico.items.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={5} className="py-8 text-center text-xs text-slate-500">
                        No hay ventas registradas para estos filtros.
                      </TableCell>
                    </TableRow>
                  )}
                  {historico.items.map((doc) => (
                    <TableRow key={doc.id}>
                      <TableCell className="text-xs text-slate-600">
                        {new Date(doc.fecha).toLocaleDateString("es-CO", { timeZone: "UTC" })}
                      </TableCell>
                      <TableCell className="text-xs font-semibold text-slate-800">
                        <div className="min-w-0 truncate max-w-[220px]">
                          {doc.clienteNombre ?? "Sin cliente"}
                        </div>
                        {doc.clienteNit && (
                          <div className="text-xs text-slate-500">{doc.clienteNit}</div>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600">
                        {doc.vendedorNombre ?? "—"}
                      </TableCell>
                      <TableCell className="text-xs text-slate-500">
                        {doc.referencia || "—"}
                      </TableCell>
                      <TableCell className="num text-right text-xs font-bold text-slate-900">
                        {money(doc.neto)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            {historico.total > 0 && (
              <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/80 px-4 py-3 text-xs text-slate-500">
                <p>
                  {historico.items.length} de {historico.total} documentos — página {historicoPage}{" "}
                  de {historico.totalPages}
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={historicoPage <= 1 || cargandoHistorico}
                    onClick={() => setHistoricoPage((p) => Math.max(1, p - 1))}
                    className="gap-1"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" /> Anterior
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={historicoPage >= historico.totalPages || cargandoHistorico}
                    onClick={() => setHistoricoPage((p) => Math.min(historico.totalPages, p + 1))}
                    className="gap-1"
                  >
                    Siguiente <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

interface VendedorRanking {
  vendedorRowId: number | null;
  vendedorNombre: string | null;
  hoy: number;
  ayer: number;
  ultimos7Dias: number;
  mesActual: number;
  documentosMesActual: number;
}

interface VentaDeHoyItem {
  id: number;
  hora: string;
  vendedorRowId: number | null;
  vendedorNombre: string | null;
  clienteRowId: number | null;
  clienteNombre: string | null;
  neto: number;
}

/**
 * Fila expandible de "Ventas diarias por vendedor": al desplegar, muestra
 * las ventas de HOY de ese vendedor (filtrado en cliente sobre el
 * detalleHoy ya traído por el backend — no es un cálculo nuevo, es un
 * filtro sobre datos ya agregados). Para el histórico completo del
 * período, un link reutiliza el drill-down ya existente hacia la tabla de
 * abajo, en vez de duplicar la consulta aquí.
 */
function FilaVendedor({
  vendedor: v,
  detalleHoy,
  onVerHistorico,
}: {
  vendedor: VendedorRanking;
  detalleHoy: VentaDeHoyItem[];
  onVerHistorico: () => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const detalleId = useId();
  const nombre = v.vendedorNombre ?? "Sin nombre";
  const ventasDeHoy = detalleHoy.filter((d) => d.vendedorRowId === v.vendedorRowId);

  return (
    <>
      {/* El clic en la fila se conserva para mouse; el teclado y los lectores de pantalla usan el botón. */}
      <TableRow className="cursor-pointer" onClick={() => setAbierto((a) => !a)}>
        <TableCell className="w-8">
          <button
            type="button"
            aria-expanded={abierto}
            aria-controls={detalleId}
            aria-label={`${abierto ? "Ocultar" : "Ver"} ventas de hoy de ${nombre}`}
            onClick={(e) => {
              e.stopPropagation();
              setAbierto((a) => !a);
            }}
            className="cursor-pointer rounded p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-1"
          >
            <ChevronDown
              aria-hidden="true"
              className={`h-3.5 w-3.5 text-slate-500 transition-transform ${abierto ? "rotate-180" : ""}`}
            />
          </button>
        </TableCell>
        <TableCell className="text-xs font-semibold text-slate-800">{nombre}</TableCell>
        <TableCell className="num text-right text-xs text-slate-600">{money(v.hoy)}</TableCell>
        <TableCell className="num text-right text-xs text-slate-600">{money(v.ayer)}</TableCell>
        <TableCell className="num text-right text-xs text-slate-600">
          {money(v.ultimos7Dias)}
        </TableCell>
        <TableCell className="num text-right text-xs font-bold text-slate-900">
          {money(v.mesActual)}
        </TableCell>
        <TableCell className="num text-right text-xs text-slate-500">
          {v.documentosMesActual}
        </TableCell>
      </TableRow>
      {abierto && (
        <TableRow id={detalleId} className="hover:bg-transparent">
          <TableCell colSpan={7} className="bg-slate-50/60 px-6 py-4">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Ventas de hoy de {v.vendedorNombre ?? "este vendedor"}
            </p>
            {ventasDeHoy.length === 0 ? (
              <p className="mt-1 text-xs text-slate-500">Sin ventas registradas hoy todavía.</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {ventasDeHoy.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-3 text-xs">
                    <span className="text-slate-500">
                      {new Date(d.hora).toLocaleTimeString("es-CO", {
                        timeZone: "UTC",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-slate-700">
                      {d.clienteNombre ?? "Sin cliente"}
                    </span>
                    <span className="num shrink-0 font-semibold text-slate-900">
                      {money(d.neto)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onVerHistorico();
              }}
              className="mt-3 cursor-pointer text-xs font-semibold text-blue-700 hover:underline"
            >
              Ver histórico completo de este vendedor ↓
            </button>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}
