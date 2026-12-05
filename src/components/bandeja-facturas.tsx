import { useEffect, useState, type ReactNode } from "react";
import { FileText, MoreHorizontal, Search } from "lucide-react";

import { DetalleFacturaVentaDialog } from "@/components/creditos/detalle-factura-dialog";
import { Badge } from "@/components/ui/badge";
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
import { useFacturasVenta, type FacturaVenta } from "@/hooks/use-ventas";
import { money } from "@/lib/data";
import { formatearFechaDocumento } from "@/lib/fecha-local";
import {
  FILTROS_FACTURAS_VACIOS,
  contarFiltrosFacturas,
  parametrosFiltrosFacturas,
  type FiltrosFacturas,
} from "@/lib/filtros-facturas";

const PAGE_SIZE = 25;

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

/** Búsqueda + botón "⋯" con los filtros avanzados (mismo patrón que la bandeja de Pedidos). */
function BarraBusquedaFacturas({
  search,
  onSearch,
  filtros,
  onFiltros,
}: {
  search: string;
  onSearch: (v: string) => void;
  filtros: FiltrosFacturas;
  onFiltros: (f: FiltrosFacturas) => void;
}) {
  const activos = contarFiltrosFacturas(filtros);
  const cambiar = (campo: keyof FiltrosFacturas) => (valor: string) =>
    onFiltros({ ...filtros, [campo]: valor });

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <div className="relative w-full max-w-xl flex-1">
        <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
        <Input
          placeholder="Número de factura, cliente, NIT o vendedor..."
          aria-label="Buscar facturas"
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
                onClick={() => onFiltros(FILTROS_FACTURAS_VACIOS)}
              >
                Limpiar
              </Button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Campo id="factura-cliente" etiqueta="Cliente">
                <Input
                  id="factura-cliente"
                  placeholder="Nombre o NIT del cliente"
                  value={filtros.cliente}
                  onChange={(e) => cambiar("cliente")(e.target.value)}
                />
              </Campo>
              <Campo id="factura-vendedor" etiqueta="Vendedor">
                <Input
                  id="factura-vendedor"
                  placeholder="Nombre del vendedor"
                  value={filtros.vendedor}
                  onChange={(e) => cambiar("vendedor")(e.target.value)}
                />
              </Campo>
              <Campo id="factura-desde" etiqueta="Fecha desde">
                <Input
                  id="factura-desde"
                  type="date"
                  value={filtros.desde}
                  max={filtros.hasta || undefined}
                  onChange={(e) => cambiar("desde")(e.target.value)}
                />
              </Campo>
              <Campo id="factura-hasta" etiqueta="Fecha hasta">
                <Input
                  id="factura-hasta"
                  type="date"
                  value={filtros.hasta}
                  min={filtros.desde || undefined}
                  onChange={(e) => cambiar("hasta")(e.target.value)}
                />
              </Campo>
              <Campo id="factura-valor-min" etiqueta="Valor mínimo (sin IVA)">
                <Input
                  id="factura-valor-min"
                  type="number"
                  min={0}
                  placeholder="0"
                  value={filtros.valorMin}
                  onChange={(e) => cambiar("valorMin")(e.target.value)}
                />
              </Campo>
              <Campo id="factura-valor-max" etiqueta="Valor máximo (sin IVA)">
                <Input
                  id="factura-valor-max"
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

/**
 * Bandeja de facturas de venta de Siesa (Gestión Comercial > Facturas): todas, de la más reciente
 * a la más antigua, paginadas y con búsqueda/filtros. Cada fila abre el detalle de la factura
 * (líneas con lote). Solo lectura. Se monta únicamente en esta pestaña.
 */
export function BandejaFacturas() {
  const [search, setSearch] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [filtros, setFiltros] = useState<FiltrosFacturas>(FILTROS_FACTURAS_VACIOS);
  const [page, setPage] = useState(1);
  const [abierta, setAbierta] = useState<FacturaVenta | null>(null);

  // La búsqueda consulta Siesa: se espera a que el usuario deje de escribir.
  useEffect(() => {
    const id = setTimeout(() => {
      setBusqueda(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [search]);

  const { items, total, motivo, loading, error } = useFacturasVenta({
    search: busqueda || undefined,
    filtros: parametrosFiltrosFacturas(filtros),
    page,
    pageSize: PAGE_SIZE,
  });

  const totalPaginas = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hayFiltros = contarFiltrosFacturas(filtros) > 0 || busqueda !== "";

  return (
    <>
      <BarraBusquedaFacturas
        search={search}
        onSearch={setSearch}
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
                <TableHead>Vendedor</TableHead>
                <TableHead>Fecha</TableHead>
                <TableHead numeric>Valor facturado</TableHead>
                <TableHead numeric>Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && <TableMessageRow colSpan={7} kind="loading" />}
              {!loading && error && <TableMessageRow colSpan={7} kind="error" title={error} />}
              {!loading && !error && motivo && (
                <TableMessageRow colSpan={7} kind="error" title={motivo} />
              )}
              {!loading && !error && !motivo && items.length === 0 && (
                <TableMessageRow
                  colSpan={7}
                  kind="empty"
                  icon={FileText}
                  title={
                    hayFiltros
                      ? "Ninguna factura coincide con la búsqueda o los filtros."
                      : "Sin facturas todavía."
                  }
                />
              )}
              {!loading &&
                items.map((f) => (
                  <TableRow
                    key={f.id}
                    className="cursor-pointer"
                    tabIndex={0}
                    onClick={() => setAbierta(f)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && e.target === e.currentTarget) setAbierta(f);
                    }}
                  >
                    <TableCell>
                      <Badge variant="outline" className="gap-1">
                        <FileText className="h-3 w-3" /> Factura
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono font-medium">
                      {f.numero ?? `Doc. ${f.id}`}
                    </TableCell>
                    <TableCell>{f.clienteNombre ?? "Sin cliente"}</TableCell>
                    <TableCell>{f.vendedorNombre ?? "—"}</TableCell>
                    <TableCell>{formatearFechaDocumento(f.fecha)}</TableCell>
                    <TableCell numeric>{money(f.total)}</TableCell>
                    <TableCell numeric>
                      {/* La fila entera abre la factura; "Ver" no dispara el clic de la fila dos veces. */}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={(e) => {
                          e.stopPropagation();
                          setAbierta(f);
                        }}
                      >
                        Ver
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
        <span>{total.toLocaleString("es-CO")} facturas</span>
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
            Página {page} de {totalPaginas.toLocaleString("es-CO")}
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

      <DetalleFacturaVentaDialog
        docRowId={abierta?.id ?? null}
        titulo={abierta?.numero}
        onCerrar={() => setAbierta(null)}
      />
    </>
  );
}
