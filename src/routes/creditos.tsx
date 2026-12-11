import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Cloud,
  DollarSign,
  Download,
  Eye,
  Wallet,
  AlertTriangle,
  Clock,
} from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";

import { AppShell } from "@/components/app-shell";
import { PanelCobranza } from "@/components/creditos/panel-cobranza";
import { PanelChequesPosfechados } from "@/components/creditos/panel-cheques-posfechados";
import { PanelConciliacion } from "@/components/creditos/conciliacion/panel-conciliacion";
import { DetalleFacturaDialog } from "@/components/creditos/detalle-factura-dialog";
import { TablaDocumentosCartera } from "@/components/creditos/tabla-documentos-cartera";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EstadoBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatCard } from "@/components/ui/stat-card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useCarteraSiesa, useCupoCliente, type DocumentoCarteraSiesa } from "@/hooks/use-creditos";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { requirePermisoGuard } from "@/lib/route-guards";
import { hasPermission } from "@/lib/session";
import { useSession } from "@/lib/session-context";
import { money } from "@/lib/data";
import {
  PARAMETROS_ESTADO_CUENTA,
  SELECCION_COMPLETA,
  descargarEstadoCuentaPdf,
  type SeleccionEstadoCuenta,
} from "@/lib/estado-cuenta";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const OPCIONES_ESTADO_SIESA = ["Todos", "Al día", "Por vencer", "Vencido"];

export const Route = createFileRoute("/creditos")({
  beforeLoad: requirePermisoGuard(PERMISOS_SISTEMA.CREDITOS_VER),
  // ?buscar=<NIT o nombre> abre la cartera ya filtrada (p. ej. desde el icono de retención).
  validateSearch: (search: Record<string, unknown>): { buscar?: string; cliente?: number } => ({
    buscar: typeof search.buscar === "string" && search.buscar.trim() ? search.buscar : undefined,
    cliente:
      typeof search.cliente === "number" && Number.isInteger(search.cliente)
        ? search.cliente
        : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Cartera | RicoSoft" },
      {
        name: "description",
        content:
          "Saldos y vencimientos de la cartera de clientes desde Siesa y conciliación bancaria.",
      },
      { property: "og:title", content: "Cartera | RicoSoft" },
      {
        property: "og:description",
        content: "Cartera por cliente, vencida y por vencer, en un solo panel.",
      },
    ],
  }),
  component: Creditos,
});

function Creditos() {
  const [pestana, setPestana] = useState("cartera");
  const { buscar, cliente } = Route.useSearch();
  const { user } = useSession();
  const puedeGenerarPlanos = hasPermission(user, PERMISOS_SISTEMA.CREDITOS_CONCILIAR);

  // Llegando desde el icono de retención de un pedido: SOLO el informe de ese cliente.
  if (cliente != null) {
    return (
      <AppShell title="Cartera" description="Informe de cartera del cliente">
        <InformeClienteCartera clienteRowId={cliente} />
      </AppShell>
    );
  }

  return (
    <AppShell title="Cartera" description="Saldos y vencimientos de la cartera de clientes">
      <Tabs value={pestana} onValueChange={setPestana}>
        <TabsList className="flex h-auto justify-start gap-1 bg-slate-100 p-1">
          <TabsTrigger value="cartera" className="text-xs">
            Cartera Siesa
          </TabsTrigger>
          <TabsTrigger value="cobranza" className="text-xs">
            Cobranza
          </TabsTrigger>
          <TabsTrigger value="conciliacion" className="text-xs">
            Conciliación bancaria
          </TabsTrigger>
          {puedeGenerarPlanos && (
            <TabsTrigger value="cheques" className="text-xs">
              Cheques posfechados
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="cartera" className="mt-4">
          {/* Cartera real en vivo desde Siesa. Ver PanelCarteraSiesa más abajo. */}
          <PanelCarteraSiesa busquedaInicial={buscar} />
        </TabsContent>

        <TabsContent value="cobranza" className="mt-4">
          <PanelCobranza />
        </TabsContent>

        <TabsContent value="conciliacion" className="mt-4">
          <PanelConciliacion />
        </TabsContent>

        {puedeGenerarPlanos && (
          <TabsContent value="cheques" className="mt-4">
            <PanelChequesPosfechados />
          </TabsContent>
        )}
      </Tabs>
    </AppShell>
  );
}

/**
 * Informe de cartera de UN cliente (abierto desde el icono de retención de un pedido): cupo
 * total, cartera, pedidos pendientes, cupo disponible, bloqueos y documentos abiertos, con
 * descarga del estado de cuenta. Mismos datos que el análisis de cliente del CRM. Se muestra
 * aunque el cliente no tenga documentos abiertos (lo habitual en una retención por cupo).
 */
function InformeClienteCartera({ clienteRowId }: { clienteRowId: number }) {
  const { cupo, loading } = useCupoCliente(clienteRowId);
  const [descargando, setDescargando] = useState(false);
  const [errorPdf, setErrorPdf] = useState("");
  const [seleccion, setSeleccion] = useState<SeleccionEstadoCuenta>(SELECCION_COMPLETA);
  const [abierto, setAbierto] = useState(false);
  const [documentoAbierto, setDocumentoAbierto] = useState<DocumentoCarteraSiesa | null>(null);
  const si = (v?: boolean) => (v ? "Sí" : "No");
  const router = useRouter();
  // Vuelve a la pantalla de origen (Pedidos o el detalle del pedido), no a la cartera general.
  // Si se abrió el enlace directo, sin historial, se cae a la cartera.
  const volver = (
    <button
      type="button"
      onClick={() =>
        window.history.length > 1
          ? router.history.back()
          : void router.navigate({ to: "/creditos" })
      }
      className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
    >
      <ChevronLeft className="h-3.5 w-3.5" /> Volver
    </button>
  );
  if (loading || !cupo || !cupo.disponible) {
    return (
      <div className="space-y-3">
        {volver}
        <div className="panel rounded-lg border-slate-200 bg-white p-6 text-center text-xs text-slate-500 shadow-2xs">
          {loading
            ? "Cargando informe del cliente..."
            : (cupo?.motivo ?? "No se pudo leer el informe del cliente.")}
        </div>
      </div>
    );
  }
  const pedidos = cupo.pedidosPendientes ?? { cantidad: 0, valor: 0 };
  const excedido = (cupo.cupoDisponible ?? 0) < 0;
  const tarjetas: { label: string; value: string; detalle?: string; alerta?: boolean }[] = [
    { label: "Cupo total", value: money(cupo.cupoCredito ?? 0) },
    {
      label: "Cartera abierta",
      value: money(cupo.carteraTotal ?? 0),
      detalle: `${cupo.carteraDocumentos ?? 0} documentos`,
    },
    {
      label: "Cartera vencida",
      value: money(cupo.carteraVencida ?? 0),
      alerta: (cupo.carteraVencida ?? 0) > 0,
    },
    {
      label: "Pedidos pendientes",
      value: money(pedidos.valor),
      detalle: `${pedidos.cantidad} ${pedidos.cantidad === 1 ? "pedido" : "pedidos"}`,
    },
    {
      label: "Cupo disponible",
      value: money(cupo.cupoDisponible ?? 0),
      alerta: excedido || (cupo.cupoCredito ?? 0) === 0,
    },
    { label: "Bloqueo por cupo", value: si(cupo.bloqueadoCupo) },
    { label: "Bloqueo por mora", value: si(cupo.bloqueadoMora) },
  ];

  const hayParametros = Object.values(seleccion).some(Boolean);

  const descargar = async () => {
    setDescargando(true);
    setErrorPdf("");
    try {
      await descargarEstadoCuentaPdf(
        {
          nombre: cupo.nombre,
          nit: cupo.nit,
          cupoCredito: cupo.cupoCredito ?? 0,
          carteraTotal: cupo.carteraTotal ?? 0,
          carteraVencida: cupo.carteraVencida ?? 0,
          carteraDocumentos: cupo.carteraDocumentos ?? 0,
          pedidosPendientes: pedidos,
          cupoDisponible: cupo.cupoDisponible ?? 0,
          bloqueadoCupo: cupo.bloqueadoCupo,
          bloqueadoMora: cupo.bloqueadoMora,
          bloqueadoEstado: cupo.bloqueadoEstado,
          documentos: cupo.documentos ?? [],
        },
        seleccion,
      );
      setAbierto(false);
    } catch {
      setErrorPdf("No se pudo generar el estado de cuenta.");
    } finally {
      setDescargando(false);
    }
  };

  return (
    <div className="space-y-3">
      {volver}
      <div className="panel overflow-hidden rounded-lg border-slate-200 bg-white shadow-sm">
        <div className="px-4 py-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Estado de crédito de {cupo.nombre ?? "el cliente"} (Siesa)
            </p>
            <div className="flex items-center gap-2">
              {errorPdf && <span className="text-xs text-estado-danger-fg">{errorPdf}</span>}
              <Popover open={abierto} onOpenChange={setAbierto}>
                <PopoverTrigger asChild>
                  <Button size="xs" variant="outline" className="h-7 gap-1 text-xs font-bold">
                    <Download className="h-3 w-3" /> Descargar estado de cartera
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-72 space-y-3 p-3">
                  <p className="text-xs font-bold text-slate-900">¿Qué parámetros incluir?</p>
                  <div className="space-y-2">
                    {PARAMETROS_ESTADO_CUENTA.map((p) => (
                      <label
                        key={p.clave}
                        className="flex cursor-pointer items-center gap-2 text-xs text-slate-700"
                      >
                        <Checkbox
                          checked={seleccion[p.clave]}
                          onCheckedChange={(v) =>
                            setSeleccion((s) => ({ ...s, [p.clave]: v === true }))
                          }
                        />
                        {p.etiqueta}
                      </label>
                    ))}
                  </div>
                  <Button
                    size="xs"
                    className="h-8 w-full gap-1 text-xs font-bold"
                    disabled={descargando || !hayParametros}
                    onClick={() => void descargar()}
                  >
                    <Download className="h-3 w-3" />
                    {descargando ? "Generando..." : "Descargar PDF"}
                  </Button>
                </PopoverContent>
              </Popover>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
            {tarjetas.map((k) => (
              <div key={k.label} className="rounded-lg border border-slate-200 bg-white p-3">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  {k.label}
                </p>
                <p
                  className={cn(
                    "num mt-1 text-sm font-bold",
                    k.alerta ? "text-estado-danger-fg" : "text-slate-900",
                  )}
                >
                  {k.value}
                </p>
                {k.detalle && <p className="text-xs text-slate-500"># {k.detalle}</p>}
              </div>
            ))}
          </div>

          <p className="mb-2 mt-5 text-xs font-bold uppercase tracking-wider text-slate-500">
            Documentos abiertos ({cupo.documentos?.length ?? 0})
          </p>
          {(cupo.documentos?.length ?? 0) === 0 ? (
            <p className="rounded-md border border-slate-200 bg-slate-50 py-6 text-center text-xs text-slate-500">
              Este cliente no tiene documentos abiertos en cartera.
            </p>
          ) : (
            <TablaDocumentosCartera
              documentos={cupo.documentos ?? []}
              className="max-h-96"
              onVerDetalle={setDocumentoAbierto}
            />
          )}
        </div>
      </div>
      <DetalleFacturaDialog
        clienteRowId={clienteRowId}
        documento={documentoAbierto}
        onCerrar={() => setDocumentoAbierto(null)}
      />
    </div>
  );
}

/**
 * Cartera real por cliente, en vivo desde Siesa — de solo lectura. A
 * diferencia de los cupos llevados a mano en RicoSoft, esto es la cartera de
 * verdad, calculada de los saldos abiertos reales; por eso no tiene botones
 * de "Registrar pago" ni "Paz y salvo" — esas acciones se hacen en Siesa,
 * RicoSoft nunca le escribe.
 */
function PanelCarteraSiesa({ busquedaInicial }: { busquedaInicial?: string }) {
  const { items, resumen, disponible, motivo, total, page, totalPages, loading, refresh } =
    useCarteraSiesa(busquedaInicial);
  const [search, setSearch] = useState(busquedaInicial ?? "");
  const [estadoFiltro, setEstadoFiltro] = useState("Todos");
  const [clienteExpandido, setClienteExpandido] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Llegando con ?buscar=: si la búsqueda devuelve un único cliente, se abre su desglose.
  useEffect(() => {
    if (!busquedaInicial || loading || items.length !== 1) return;
    setClienteExpandido(`${items[0].cliente}-${items[0].nit}`);
  }, [busquedaInicial, loading, items]);

  const handleBuscar = (valor: string) => {
    setSearch(valor);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(
      () => refresh({ search: valor, estado: estadoFiltro, page: 1 }),
      300,
    );
  };

  const handleEstadoFiltro = (valor: string) => {
    setEstadoFiltro(valor);
    refresh({ search, estado: valor, page: 1 });
  };

  if (!disponible) {
    return (
      <div className="mt-6 panel bg-white border-slate-200 rounded-lg shadow-2xs p-6 text-center text-xs text-slate-500">
        {motivo || "No fue posible conectar con Siesa en este momento."}
      </div>
    );
  }

  const totalDistribucion = resumen ? resumen.vencido + resumen.porVencer + resumen.alDia : 0;
  const pctVencido = totalDistribucion > 0 ? (resumen!.vencido / totalDistribucion) * 100 : 0;
  const pctPorVencer = totalDistribucion > 0 ? (resumen!.porVencer / totalDistribucion) * 100 : 0;
  const pctAlDia = totalDistribucion > 0 ? (resumen!.alDia / totalDistribucion) * 100 : 0;

  return (
    <div className="panel bg-white border-slate-200 rounded-lg overflow-hidden shadow-sm">
      <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50/80 px-4 py-3">
        <Cloud className="h-4 w-4 text-blue-600" />
        <div>
          <h2 className="text-sm font-bold text-slate-900">Cartera Siesa — tiempo real</h2>
          <p className="text-xs text-slate-500">
            Cifras reales leídas directamente de Siesa. Solo lectura.
          </p>
        </div>
      </div>

      {/* KPIs: siempre reflejan TODA la cartera (no la página ni el filtro
          actual) — cálculo 100% backend, ver GET /creditos/cartera-siesa. */}
      <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 p-4">
        <StatCard label="Por recaudar" value={money(resumen?.porRecaudar ?? 0)} icon={Wallet} />
        <StatCard
          label="Vencido"
          value={money(resumen?.vencido ?? 0)}
          icon={AlertTriangle}
          enfasis={(resumen?.vencido ?? 0) > 0 ? "atencion" : "default"}
        />
        <StatCard label="Por vencer" value={money(resumen?.porVencer ?? 0)} icon={Clock} />
        <StatCard label="Al día" value={money(resumen?.alDia ?? 0)} icon={DollarSign} />
      </div>

      {/* Barra de distribución: hace evidente que Por recaudar = Vencido +
          Por vencer + Al día, sin fórmula ni gráfica. */}
      {totalDistribucion > 0 && (
        <div className="px-4 pb-4">
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full bg-slate-900"
              style={{ width: `${pctVencido}%` }}
              title="Vencido"
            />
            <div
              className="h-full bg-slate-400"
              style={{ width: `${pctPorVencer}%` }}
              title="Por vencer"
            />
            <div className="h-full bg-slate-200" style={{ width: `${pctAlDia}%` }} title="Al día" />
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            Vencido {Math.round(pctVencido)}% · Por vencer {Math.round(pctPorVencer)}% · Al día{" "}
            {Math.round(pctAlDia)}% del total por recaudar
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-200 bg-slate-50/60 px-4 py-2">
        <div className="flex flex-wrap gap-2">
          <Select value={estadoFiltro} onValueChange={handleEstadoFiltro}>
            <SelectTrigger className="h-8 w-36 text-xs bg-white">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {OPCIONES_ESTADO_SIESA.map((op) => (
                <SelectItem key={op} value={op} className="text-xs">
                  {op}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            placeholder="Buscar por cliente o NIT..."
            value={search}
            onChange={(e) => handleBuscar(e.target.value)}
            className="h-8 w-full max-w-xs bg-white text-xs border-slate-300 shadow-2xs"
          />
        </div>
        <p className="text-xs text-slate-500">
          El filtro y la búsqueda afectan solo la tabla, no los KPIs de arriba.
        </p>
      </div>

      <Table>
        <TableHeader className="bg-slate-100/80">
          <TableRow className="hover:bg-slate-100/80">
            <TableHead className="w-8 px-2 py-3.5" />
            <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3.5">
              Cliente
            </TableHead>
            <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3.5 text-right">
              Saldo por recaudar
            </TableHead>
            <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3.5 text-right">
              Saldo vencido
            </TableHead>
            <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3.5">
              Próximo vencimiento
            </TableHead>
            <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3.5 text-right">
              Días de mora
            </TableHead>
            <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3.5">
              Estado
            </TableHead>
            <TableHead className="text-xs uppercase tracking-wider text-slate-600 font-bold px-4 py-3.5 text-right">
              Acción
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="text-slate-800 font-medium">
          {items.length === 0 ? (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={8} className="p-0">
                <div className="py-12 text-center text-xs text-slate-500">
                  {loading
                    ? "Cargando cartera..."
                    : busquedaInicial && search === busquedaInicial
                      ? `Sin saldo pendiente en cartera para "${busquedaInicial}": no tiene documentos abiertos en Siesa.`
                      : "No hay clientes con saldo pendiente."}
                </div>
              </TableCell>
            </TableRow>
          ) : (
            items.map((c) => {
              const clave = `${c.cliente}-${c.nit}`;
              const expandido = clienteExpandido === clave;
              return (
                <Fragment key={clave}>
                  <TableRow
                    className={cn(
                      "cursor-pointer",
                      c.diasMora > 0 && "border-l-2 border-l-red-500 bg-red-50/40",
                    )}
                    onClick={() => setClienteExpandido(expandido ? null : clave)}
                  >
                    <TableCell className="px-2 py-3 text-slate-500">
                      {expandido ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <p className="flex items-center gap-1.5 font-bold text-xs text-slate-900">
                        {c.diasMora > 0 && (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-estado-danger-fg" />
                        )}
                        {c.cliente}
                      </p>
                      {c.nit && <p className="text-xs font-mono text-slate-500">NIT {c.nit}</p>}
                    </TableCell>
                    <TableCell className="num px-4 py-3 text-right font-bold text-slate-900 text-xs">
                      {money(c.saldo)}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "num px-4 py-3 text-right text-xs",
                        c.vencido > 0 ? "font-bold text-estado-danger-fg" : "text-slate-500",
                      )}
                    >
                      {c.vencido > 0 ? money(c.vencido) : "—"}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <p className="font-mono text-xs text-slate-500">
                        {new Date(c.vence).toLocaleDateString("es-CO")}
                      </p>
                      <p className="text-xs text-slate-500">{c.estado}</p>
                    </TableCell>
                    <TableCell
                      className={cn(
                        "num px-4 py-3 text-right text-xs",
                        c.diasMora > 0 ? "font-bold text-estado-danger-fg" : "text-slate-600",
                      )}
                    >
                      {c.diasMora > 0 ? `${c.diasMora} días` : "—"}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <EstadoBadge estado={c.estado} />
                    </TableCell>
                    <TableCell className="px-4 py-3 text-right">
                      {c.clienteRowId != null ? (
                        // La fila despliega el desglose; el botón abre el informe completo del cliente.
                        <Link
                          to="/creditos"
                          search={{ cliente: c.clienteRowId }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Button
                            size="xs"
                            variant="outline"
                            className="h-7 gap-1 text-xs font-bold"
                          >
                            <Eye className="h-3 w-3" /> Ver detalle
                          </Button>
                        </Link>
                      ) : (
                        <span className="text-xs text-slate-500">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                  {expandido && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={8} className="bg-slate-50/80 px-4 py-4">
                        <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                          Desglose de cartera
                        </p>
                        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                          <div>
                            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                              Total por recaudar
                            </p>
                            <p className="num mt-0.5 text-sm font-bold text-slate-900">
                              {money(c.saldo)}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                              Vencido
                            </p>
                            <p className="num mt-0.5 text-sm font-bold text-slate-900">
                              {money(c.vencido)}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                              Por vencer
                            </p>
                            <p className="num mt-0.5 text-sm font-bold text-slate-900">
                              {money(c.porVencer)}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                              Al día
                            </p>
                            <p className="num mt-0.5 text-sm font-bold text-slate-900">
                              {money(c.alDia)}
                            </p>
                          </div>
                        </div>
                        <p className="mb-2 mt-4 text-xs font-bold uppercase tracking-wider text-slate-500">
                          Documentos abiertos ({c.documentos?.length ?? 0})
                        </p>
                        <TablaDocumentosCartera
                          documentos={c.documentos ?? []}
                          className="max-h-96"
                        />
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })
          )}
        </TableBody>
      </Table>

      {total > 0 && (
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/80 px-4 py-3">
          <p className="text-xs font-semibold text-slate-500">
            {items.length} de {total} clientes con cartera pendiente — página {page} de {totalPages}
          </p>
          <div className="flex items-center gap-2">
            <Button
              size="xs"
              variant="outline"
              disabled={page <= 1 || loading}
              onClick={() => refresh({ search, estado: estadoFiltro, page: page - 1 })}
              className="h-7 gap-1 text-xs font-bold"
            >
              <ChevronLeft className="h-3 w-3" /> Anterior
            </Button>
            <Button
              size="xs"
              variant="outline"
              disabled={page >= totalPages || loading}
              onClick={() => refresh({ search, estado: estadoFiltro, page: page + 1 })}
              className="h-7 gap-1 text-xs font-bold"
            >
              Siguiente <ChevronRight className="h-3 w-3" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
