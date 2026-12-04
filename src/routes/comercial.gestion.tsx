import { useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { FileText, MoreHorizontal, Search } from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { Badge, EstadoBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableMessageRow,
  TableRow,
} from "@/components/ui/table";
import { CLASES_TONO_ESTADO } from "@/lib/estado-tono";
import { cn } from "@/lib/utils";
import { money } from "@/lib/data";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { requireAnyPermisoGuard } from "@/lib/route-guards";
import { useDocumentosComerciales, type DocumentoBandeja } from "@/hooks/use-comercial";
import { BandejaFacturas } from "@/components/bandeja-facturas";
import { NuevoDocumentoMenu } from "@/components/nuevo-documento-menu";
import { CampoSugerencias } from "@/components/campo-sugerencias";
import { AvisoRetencionPedido } from "@/components/aviso-retencion-pedido";
import { terminoBusquedaCartera } from "@/lib/cartera-busqueda";
import { formatearFechaDocumento } from "@/lib/fecha-local";
import {
  tabDesdeUrl,
  tabEfectiva,
  tabsVisibles as calcularTabsVisibles,
  tabAUrl,
  type TabGestion,
} from "@/lib/gestion-comercial-tabs";
import { estadoBandejaPedido } from "@/lib/estado-pedido-bandeja";
import {
  ESTADOS_FILTRO_PEDIDO,
  ESTADOS_FILTRO_PROFORMA,
  FILTROS_VACIOS,
  contarFiltrosActivos,
  parametrosDeFiltros,
  type FiltrosBandeja,
} from "@/lib/filtros-bandeja-comercial";
import { useSession } from "@/lib/session-context";
import { hasPermission } from "@/lib/session";

// Basta con VER de UNA de las secciones que agrega esta bandeja (Proformas,
// Pedidos comerciales) — cada sección se filtra aparte más abajo, tanto en las
// pestañas visibles como en lo que devuelve el backend (ver documentos.controller.ts).
const PERMISOS_SECCION_COMERCIAL = [
  PERMISOS_SISTEMA.PROFORMAS_VER,
  PERMISOS_SISTEMA.PEDIDOS_COMERCIALES_VER,
];

export const Route = createFileRoute("/comercial/gestion")({
  beforeLoad: requireAnyPermisoGuard(PERMISOS_SECCION_COMERCIAL),
  // ?tab=pedidos|facturas|cotizaciones|proformas|todos abre esa pestaña (p. ej. el
  // enlace de la tarjeta "Comprometido en Siesa" de Inventario).
  validateSearch: (search: Record<string, unknown>): { tab?: string } => ({
    tab: typeof search.tab === "string" ? search.tab : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Gestión Comercial | RicoSoft" },
      {
        name: "description",
        content: "Bandeja de Proformas, Pedidos comerciales y Facturas.",
      },
    ],
  }),
  component: GestionComercial,
});

function rutaDocumento(doc: DocumentoBandeja): string {
  if (doc.tipo === "cotizacion") return `/comercial/cotizaciones/${doc.id}`;
  if (doc.tipo === "pedido") return `/comercial/pedidos/${doc.id}`;
  return `/comercial/proformas/${doc.id}`;
}

function etiquetaTipo(tipo: DocumentoBandeja["tipo"]): string {
  if (tipo === "cotizacion") return "Cotización";
  if (tipo === "pedido") return "Pedido";
  return "Proforma";
}

/** Estado de una fila, SIEMPRE con el semáforo oficial (EstadoBadge). En la pestaña
 * Pedidos: estado operativo UnoEE si tiene PDV vinculado, "Pendiente de envío a
 * ERP" si no, o el estado comercial si Siesa no respondió. En el resto de
 * pestañas: el estado comercial de siempre. */
function EstadoDocumento({ doc, conSiesa }: { doc: DocumentoBandeja; conSiesa: boolean }) {
  if (!conSiesa || doc.tipo !== "pedido") return <EstadoBadge estado={doc.estado} />;
  const siesa = doc.compromiso?.siesa;
  return (
    <>
      <EstadoBadge estado={estadoBandejaPedido(doc.estado, doc.compromiso).texto} />
      <AvisoRetencionPedido
        motivos={siesa?.motivosRetencion ?? []}
        retenidoPor={siesa?.retenidoPor}
        retenidoEl={siesa?.retenidoEl}
        clienteBusqueda={terminoBusquedaCartera(doc.clienteNit, doc.cliente)}
        clienteRowId={doc.clienteRowId}
      />
    </>
  );
}

const CLASE_SELECT =
  "flex h-9 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:border-blue-600";

function Campo({ id, etiqueta, children }: { id: string; etiqueta: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs font-semibold text-slate-700">
        {etiqueta}
      </Label>
      {children}
    </div>
  );
}

/** Búsqueda + botón "⋯" con los filtros avanzados (cliente, vendedor, estado, fecha, valor…). */
function BarraBusquedaFiltros({
  tipo,
  search,
  onSearch,
  filtros,
  onFiltros,
}: {
  tipo: DocumentoBandeja["tipo"] | "todos";
  search: string;
  onSearch: (v: string) => void;
  filtros: FiltrosBandeja;
  onFiltros: (f: FiltrosBandeja) => void;
}) {
  const esPedidos = tipo === "pedido";
  const activos = contarFiltrosActivos(filtros);
  const cambiar = (campo: keyof FiltrosBandeja) => (valor: string) =>
    onFiltros({ ...filtros, [campo]: valor });
  const estados = esPedidos ? ESTADOS_FILTRO_PEDIDO : ESTADOS_FILTRO_PROFORMA;

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <div className="relative w-full max-w-xl flex-1">
        <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
        <Input
          placeholder="Número, cliente, documento ERP..."
          className="pl-7 pr-11"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
        />
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="Filtros"
              title="Filtros"
              className="absolute right-1 top-1/2 flex h-7 min-w-7 -translate-y-1/2 items-center justify-center gap-0.5 rounded-md px-1 text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <MoreHorizontal className="h-4 w-4" />
              {activos > 0 && (
                <span className="rounded-full bg-blue-600 px-1.5 text-[10px] font-semibold leading-4 text-white">
                  {activos}
                </span>
              )}
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[min(92vw,28rem)] space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-slate-800">Filtros</p>
              <Button
                size="sm"
                variant="ghost"
                disabled={activos === 0}
                onClick={() => onFiltros(FILTROS_VACIOS)}
              >
                Limpiar
              </Button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Campo id="filtro-cliente" etiqueta="Cliente">
                <CampoSugerencias
                  id="filtro-cliente"
                  campo="cliente"
                  tipo={esPedidos ? "pedido" : "proforma"}
                  placeholder="Nombre del cliente"
                  value={filtros.cliente}
                  onChange={cambiar("cliente")}
                />
              </Campo>
              <Campo id="filtro-vendedor" etiqueta="Vendedor">
                <CampoSugerencias
                  id="filtro-vendedor"
                  campo="vendedor"
                  tipo={esPedidos ? "pedido" : "proforma"}
                  placeholder="Nombre del vendedor"
                  value={filtros.vendedor}
                  onChange={cambiar("vendedor")}
                />
              </Campo>
              <Campo id="filtro-estado" etiqueta="Estado">
                <select
                  id="filtro-estado"
                  className={CLASE_SELECT}
                  value={filtros.estado}
                  onChange={(e) => cambiar("estado")(e.target.value)}
                >
                  <option value="">Todos</option>
                  {estados.map((e) => (
                    <option key={e} value={e}>
                      {e}
                    </option>
                  ))}
                </select>
              </Campo>
              {esPedidos && (
                <Campo id="filtro-proforma" etiqueta="Proforma de origen">
                  <Input
                    id="filtro-proforma"
                    inputMode="numeric"
                    placeholder="N.º de proforma"
                    value={filtros.proforma}
                    onChange={(e) => cambiar("proforma")(e.target.value)}
                  />
                </Campo>
              )}
              <Campo id="filtro-desde" etiqueta="Fecha desde">
                <Input
                  id="filtro-desde"
                  type="date"
                  value={filtros.desde}
                  max={filtros.hasta || undefined}
                  onChange={(e) => cambiar("desde")(e.target.value)}
                />
              </Campo>
              <Campo id="filtro-hasta" etiqueta="Fecha hasta">
                <Input
                  id="filtro-hasta"
                  type="date"
                  value={filtros.hasta}
                  min={filtros.desde || undefined}
                  onChange={(e) => cambiar("hasta")(e.target.value)}
                />
              </Campo>
              <Campo id="filtro-valor-min" etiqueta="Valor mínimo">
                <Input
                  id="filtro-valor-min"
                  type="number"
                  min={0}
                  placeholder="0"
                  value={filtros.valorMin}
                  onChange={(e) => cambiar("valorMin")(e.target.value)}
                />
              </Campo>
              <Campo id="filtro-valor-max" etiqueta="Valor máximo">
                <Input
                  id="filtro-valor-max"
                  type="number"
                  min={0}
                  placeholder="Sin tope"
                  value={filtros.valorMax}
                  onChange={(e) => cambiar("valorMax")(e.target.value)}
                />
              </Campo>
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}

/** Bandeja de documentos comerciales (Todos/Cotizaciones/Proformas/Pedidos).
 * Se monta solo en estas pestañas: "Comprometido en Siesa" no dispara esta
 * consulta. */
function BandejaDocumentos({ tipo }: { tipo: DocumentoBandeja["tipo"] | "todos" }) {
  const esBandejaPedidos = tipo === "pedido";
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [filtros, setFiltros] = useState<FiltrosBandeja>(FILTROS_VACIOS);
  const [page, setPage] = useState(1);
  const pageSize = 25;

  // Cambiar de pestaña remonta el componente (key), así que la página vuelve a 1.
  const { items, total, compromisoDisponible, loading, error } = useDocumentosComerciales({
    tipo,
    // En la pestaña Pedidos cada fila muestra su estado operativo en Siesa.
    incluirCompromiso: esBandejaPedidos,
    search: search || undefined,
    filtros: parametrosDeFiltros(tipo, filtros),
    page,
    pageSize,
  });

  const totalPaginas = Math.max(1, Math.ceil(total / pageSize));

  return (
    <>
      {esBandejaPedidos && !compromisoDisponible && (
        <p
          role="status"
          className={cn("mt-3 rounded-md border px-3 py-2 text-xs", CLASES_TONO_ESTADO.warning)}
        >
          No fue posible consultar Siesa: se muestra el estado comercial de cada pedido.
        </p>
      )}

      <BarraBusquedaFiltros
        tipo={tipo}
        search={search}
        onSearch={(v) => {
          setSearch(v);
          setPage(1);
        }}
        filtros={filtros}
        onFiltros={(f) => {
          setFiltros(f);
          setPage(1);
        }}
      />

      <div className="mt-4 overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <Table density="compact">
            <TableHeader>
              <TableRow>
                <TableHead>Tipo</TableHead>
                <TableHead>Número</TableHead>
                <TableHead>Cliente</TableHead>
                <TableHead>Fecha</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead numeric>Valor</TableHead>
                <TableHead numeric>Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && <TableMessageRow colSpan={7} kind="loading" />}
              {!loading && error && <TableMessageRow colSpan={7} kind="error" title={error} />}
              {!loading && !error && items.length === 0 && (
                <TableMessageRow
                  colSpan={7}
                  kind="empty"
                  icon={FileText}
                  title={
                    contarFiltrosActivos(filtros) > 0 || search
                      ? "Ningún documento coincide con la búsqueda o los filtros."
                      : "Sin documentos comerciales todavía."
                  }
                />
              )}
              {items.map((doc) => (
                <TableRow
                  key={`${doc.tipo}-${doc.id}`}
                  className="cursor-pointer"
                  tabIndex={0}
                  onClick={() => navigate({ to: rutaDocumento(doc) })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && e.target === e.currentTarget) {
                      navigate({ to: rutaDocumento(doc) });
                    }
                  }}
                >
                  <TableCell>
                    <Badge variant="outline" className="gap-1">
                      <FileText className="h-3 w-3" /> {etiquetaTipo(doc.tipo)}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-medium">
                    {/* Pedido: solo el número del CRM (PDV); el consecutivo interno ya no se
                        muestra (sin documento ERP aún, "—"). */}
                    {doc.tipo === "pedido" ? (doc.erp ?? "—") : doc.numero}
                  </TableCell>
                  <TableCell>{doc.cliente}</TableCell>
                  <TableCell>{formatearFechaDocumento(doc.fecha)}</TableCell>
                  <TableCell>
                    <EstadoDocumento doc={doc} conSiesa={esBandejaPedidos} />
                  </TableCell>
                  <TableCell numeric>{money(doc.valor)}</TableCell>
                  <TableCell numeric>
                    {/* La fila entera abre el detalle; "Ver" se conserva y no dispara el clic de la fila. */}
                    <Link to={rutaDocumento(doc)} onClick={(e) => e.stopPropagation()}>
                      <Button size="sm" variant="ghost">
                        Ver
                      </Button>
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
        <span>{total} documentos</span>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Anterior
          </Button>
          <span>
            Página {page} de {totalPaginas}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={page >= totalPaginas}
            onClick={() => setPage((p) => Math.min(totalPaginas, p + 1))}
          >
            Siguiente
          </Button>
        </div>
      </div>
    </>
  );
}

function GestionComercial() {
  const { user } = useSession();
  const { tab: tabUrl } = Route.useSearch();
  // Cada pestaña exige sus propios permisos — un usuario con, por ejemplo,
  // solo pedidos_comerciales.ver entra a la bandeja (gracias al beforeLoad con
  // requireAnyPermisoGuard) pero no ve las pestañas de Cotizaciones/Proformas
  const tabsVisibles = calcularTabsVisibles((permiso) => hasPermission(user, permiso));

  const navigate = useNavigate();
  const [tab, setTab] = useState<TabGestion>(tabDesdeUrl(tabUrl) ?? "proforma");

  // La pestaña activa se refleja en la URL (sin apilar historial) para que al volver desde un
  // pedido, o desde el informe de cartera de su icono de retención, se regrese a la MISMA
  // pestaña y no a Proformas.
  const cambiarTab = (nueva: TabGestion) => {
    setTab(nueva);
    void navigate({ to: "/comercial/gestion", search: { tab: tabAUrl(nueva) }, replace: true });
  };

  // Si el tab activo deja de ser válido para este usuario (p. ej. un enlace
  // ?tab=pedidos sin pedidos_comerciales.ver) se cae a la primera pestaña visible.
  const tabEfectivo = tabEfectiva(tab, tabsVisibles);

  return (
    <AppShell
      title="Gestión Comercial"
      description="Proformas, Pedidos comerciales y Facturas."
      // "Nueva proforma" solo tiene sentido en la pestaña Proformas.
      actions={
        tabEfectivo === "pedido" || tabEfectivo === "factura" ? undefined : <NuevoDocumentoMenu />
      }
    >
      <div className="flex flex-wrap gap-1">
        {tabsVisibles.map((t) => (
          <Button
            key={t.value}
            size="sm"
            variant={tabEfectivo === t.value ? "default" : "outline"}
            onClick={() => cambiarTab(t.value)}
          >
            {t.label}
          </Button>
        ))}
      </div>

      {/* Facturas: facturas de venta de Siesa (otra fuente y otro permiso que la bandeja comercial). */}
      {tabEfectivo === "factura" ? (
        <BandejaFacturas key="factura" />
      ) : (
        <BandejaDocumentos key={tabEfectivo} tipo={tabEfectivo} />
      )}
    </AppShell>
  );
}
