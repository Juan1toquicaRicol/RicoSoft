import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { FileText } from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { EstadoBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { BarraFiltrosPedidos } from "@/components/comercial/barra-filtros-pedidos";
import { AvisoRetencionPedido } from "@/components/aviso-retencion-pedido";
import { AvisoProformaPedido } from "@/components/aviso-proforma-pedido";
import { terminoBusquedaCartera } from "@/lib/cartera-busqueda";
import { formatearFechaDocumento } from "@/lib/fecha-local";
import { estadoBandejaPedido } from "@/lib/estado-pedido-bandeja";
import {
  ESTADOS_FILTRO_PEDIDO,
  FILTROS_VACIOS,
  contarFiltrosActivos,
  parametrosDeFiltros,
  type FiltrosBandeja,
} from "@/lib/filtros-bandeja-comercial";

export const Route = createFileRoute("/comercial/gestion")({
  beforeLoad: requirePermisoGuard(PERMISOS_SISTEMA.PEDIDOS_COMERCIALES_VER),
  // ?tab= se acepta pero se ignora: Gestión Comercial solo muestra Pedidos (las proformas y
  // facturas se ven desde cada pedido); así no se rompen los enlaces antiguos (?tab=facturas…).
  // ?estado= abre la bandeja ya filtrada por ese estado (p. ej. "Cantidad Comprometida").
  validateSearch: (search: Record<string, unknown>): { tab?: string; estado?: string } => ({
    tab: typeof search.tab === "string" ? search.tab : undefined,
    estado:
      typeof search.estado === "string" && ESTADOS_FILTRO_PEDIDO.includes(search.estado)
        ? search.estado
        : undefined,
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
  const { estado: estadoDeUrl } = Route.useSearch();
  const [filtros, setFiltros] = useState<FiltrosBandeja>({
    ...FILTROS_VACIOS,
    estado: estadoDeUrl ?? "",
  });
  const [page, setPage] = useState(1);
  const pageSize = 25;
  // Si ya estás en la bandeja y llega otro enlace con estado, se aplica ese estado.
  useEffect(() => {
    if (estadoDeUrl === undefined) return;
    setFiltros((f) => ({ ...f, estado: estadoDeUrl }));
    setPage(1);
  }, [estadoDeUrl]);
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

      <BarraFiltrosPedidos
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
