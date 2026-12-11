import { useEffect, useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { FileText, MoreHorizontal, Search, X } from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { EstadoBadge } from "@/components/ui/badge";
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
import { requirePermisoGuard } from "@/lib/route-guards";
import { useDocumentosComerciales, type DocumentoBandeja } from "@/hooks/use-comercial";
import { CampoSugerencias } from "@/components/campo-sugerencias";
import { AvisoRetencionPedido } from "@/components/aviso-retencion-pedido";
import { AvisoProformaPedido } from "@/components/aviso-proforma-pedido";
import { terminoBusquedaCartera } from "@/lib/cartera-busqueda";
import { formatearFechaDocumento } from "@/lib/fecha-local";
import { estadoBandejaPedido } from "@/lib/estado-pedido-bandeja";
import {
  ESTADOS_FILTRO_PEDIDO,
  ESTADOS_FILTRO_PROFORMA,
  FILTROS_VACIOS,
  contarFiltrosActivos,
  filtrosActivosVisibles,
  parametrosDeFiltros,
  type FiltrosBandeja,
} from "@/lib/filtros-bandeja-comercial";

export const Route = createFileRoute("/comercial/gestion")({
  beforeLoad: requirePermisoGuard(PERMISOS_SISTEMA.PEDIDOS_COMERCIALES_VER),
  // ?tab= se acepta pero se ignora: Gestión Comercial solo muestra Pedidos (las proformas y
  // facturas se ven desde cada pedido); así no se rompen los enlaces antiguos (?tab=facturas…).
  validateSearch: (search: Record<string, unknown>): { tab?: string } => ({
    tab: typeof search.tab === "string" ? search.tab : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Gestión Comercial | RicoSoft" },
      {
        name: "description",
        content: "Bandeja de Pedidos comerciales.",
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
      <AvisoProformaPedido proformaNumero={doc.documentoRelacionado} />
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
  const visibles = filtrosActivosVisibles(filtros, money);
  const cambiar = (campo: keyof FiltrosBandeja) => (valor: string) =>
    onFiltros({ ...filtros, [campo]: valor });
  const estados = esPedidos ? ESTADOS_FILTRO_PEDIDO : ESTADOS_FILTRO_PROFORMA;

  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xl flex-1">
          <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <Input
            placeholder="Número, cliente, documento ERP..."
            aria-label="Buscar pedidos"
            className={cn("pl-7", search ? "pr-[4.5rem]" : "pr-11")}
            value={search}
            onChange={(e) => onSearch(e.target.value)}
          />
          {search && (
            <button
              type="button"
              aria-label="Borrar búsqueda"
              title="Borrar búsqueda"
              onClick={() => onSearch("")}
              className="absolute right-9 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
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
                  <span className="rounded-full bg-blue-600 px-1.5 text-xs font-semibold leading-4 text-white">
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
      {visibles.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Filtros aplicados">
          {visibles.map((f) => (
            <span
              key={f.campo}
              className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-slate-50 py-0.5 pl-2.5 pr-1 text-xs text-slate-700"
            >
              {f.etiqueta}
              <button
                type="button"
                aria-label={`Quitar filtro ${f.etiqueta}`}
                onClick={() => onFiltros({ ...filtros, [f.campo]: "" })}
                className="flex h-5 w-5 items-center justify-center rounded-full text-slate-500 hover:bg-slate-200 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
          {visibles.length > 1 && (
            <button
              type="button"
              onClick={() => onFiltros(FILTROS_VACIOS)}
              className="text-xs font-semibold text-slate-900 underline underline-offset-2"
            >
              Quitar todos
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Bandeja de documentos comerciales (Todos/Cotizaciones/Proformas/Pedidos).
 * Se monta solo en estas pestañas: "Comprometido en Siesa" no dispara esta
 * consulta. */
function BandejaDocumentos({ tipo }: { tipo: DocumentoBandeja["tipo"] | "todos" }) {
  const esBandejaPedidos = tipo === "pedido";
  const navigate = useNavigate();
  // Lo que se escribe (texto) y lo que se consulta (search): se espera a que el usuario deje de
  // escribir para no lanzar una consulta (con Siesa) por cada tecla.
  const [texto, setTexto] = useState("");
  const [search, setSearch] = useState("");
  const [filtros, setFiltros] = useState<FiltrosBandeja>(FILTROS_VACIOS);
  const [page, setPage] = useState(1);
  const pageSize = 25;
  useEffect(() => {
    const id = setTimeout(() => {
      const limpio = texto.trim();
      setSearch((actual) => {
        if (actual !== limpio) setPage(1);
        return limpio;
      });
    }, 300);
    return () => clearTimeout(id);
  }, [texto]);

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
  // Al cambiar de página o filtro se conservan las filas anteriores (atenuadas) hasta que llegan
  // las nuevas; la fila de "Cargando" solo aparece si todavía no hay nada que mostrar.
  const recargando = loading && items.length > 0;
  const primero = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const ultimo = Math.min(total, page * pageSize);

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
        search={texto}
        onSearch={setTexto}
        filtros={filtros}
        onFiltros={(f) => {
          setFiltros(f);
          setPage(1);
        }}
      />

      <div
        className="mt-4 overflow-hidden rounded-lg border border-slate-200 bg-white"
        aria-busy={loading}
      >
        <div className={cn("overflow-x-auto transition-opacity", recargando && "opacity-60")}>
          <Table density="compact">
            <TableHeader>
              <TableRow>
                <TableHead>Pedido</TableHead>
                <TableHead>Cliente</TableHead>
                <TableHead>Fecha</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead numeric>Valor</TableHead>
                <TableHead numeric>
                  <span className="sr-only">Acciones</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && !recargando && <TableMessageRow colSpan={6} kind="loading" />}
              {!loading && error && <TableMessageRow colSpan={6} kind="error" title={error} />}
              {!loading && !error && items.length === 0 && (
                <TableMessageRow
                  colSpan={6}
                  kind="empty"
                  icon={FileText}
                  title={
                    contarFiltrosActivos(filtros) > 0 || search
                      ? "Ningún documento coincide con la búsqueda o los filtros."
                      : "Sin documentos comerciales todavía."
                  }
                />
              )}
              {(!loading || recargando) &&
                !error &&
                items.map((doc) => (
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
                    <TableCell className="font-mono font-semibold">
                      {/* Pedido: solo el número del CRM (PDV); el consecutivo interno ya no se
                        muestra (sin documento ERP aún, "—"). */}
                      {doc.tipo === "pedido"
                        ? (doc.erp ?? (
                            <span className="text-slate-500" title="Aún sin documento en Siesa">
                              —<span className="sr-only">Sin documento en Siesa</span>
                            </span>
                          ))
                        : doc.numero}
                    </TableCell>
                    <TableCell>
                      <div className="max-w-[280px] truncate font-medium" title={doc.cliente}>
                        {doc.cliente}
                      </div>
                      {doc.clienteNit && (
                        <div className="font-mono text-xs text-slate-500">{doc.clienteNit}</div>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {formatearFechaDocumento(doc.fecha)}
                    </TableCell>
                    <TableCell>
                      <EstadoDocumento doc={doc} conSiesa={esBandejaPedidos} />
                    </TableCell>
                    <TableCell numeric className="font-semibold tabular-nums">
                      {money(doc.valor)}
                    </TableCell>
                    <TableCell numeric>
                      {/* La fila entera abre el detalle; "Ver" se conserva y no dispara el clic de la fila. */}
                      <Button size="sm" variant="ghost" asChild>
                        <Link to={rutaDocumento(doc)} onClick={(e) => e.stopPropagation()}>
                          Ver
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span aria-live="polite">
          {total === 0
            ? "Sin pedidos"
            : `Mostrando ${primero}–${ultimo} de ${total} ${total === 1 ? "pedido" : "pedidos"}`}
          {recargando && " · actualizando…"}
        </span>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={page <= 1 || loading}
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
            disabled={page >= totalPaginas || loading}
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
  return (
    <AppShell
      title="Gestión Comercial"
      description="Pedidos comerciales. Entra a un pedido para ver su proforma y sus facturas."
    >
      <BandejaDocumentos key="pedido" tipo="pedido" />
    </AppShell>
  );
}
