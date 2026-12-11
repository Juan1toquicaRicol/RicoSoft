import { Fragment, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Cloud, FileText } from "lucide-react";

import { EstadoBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useCarteraSiesa } from "@/hooks/use-creditos";
import { money } from "@/lib/data";
import { cn } from "@/lib/utils";
import { ENCABEZADO, formatFecha } from "./conciliacion/utilidades";
import { BotonExpandir, BuscadorClientes, Paginacion, ResumenCartera } from "./piezas-cartera";
import { TablaDocumentosCartera } from "./tabla-documentos-cartera";

/**
 * Cartera real por cliente, en vivo desde Siesa — de solo lectura. A
 * diferencia de los cupos llevados a mano en RicoSoft, esto es la cartera de
 * verdad, calculada de los saldos abiertos reales; por eso no tiene botones
 * de "Registrar pago" ni "Paz y salvo" — esas acciones se hacen en Siesa,
 * RicoSoft nunca le escribe.
 */
export function PanelCarteraSiesa({ busquedaInicial }: { busquedaInicial?: string }) {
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
      <div className="panel rounded-lg border-slate-200 bg-white p-6 text-center text-xs text-slate-500 shadow-2xs">
        {motivo || "No fue posible conectar con Siesa en este momento."}
      </div>
    );
  }

  return (
    <div className="panel overflow-hidden rounded-lg border-slate-200 bg-white shadow-sm">
      <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
        <span className="rounded-lg bg-blue-800 p-2 text-white">
          <Cloud className="h-4 w-4" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-sm font-bold text-slate-900">Cartera Siesa — tiempo real</h2>
          <p className="text-xs text-slate-500">
            Facturas de venta abiertas, leídas directamente de Siesa. Solo lectura.
          </p>
        </div>
      </div>

      {/* Totales de TODA la cartera (no la página ni el filtro) — cálculo 100%
          backend, ver GET /creditos/cartera-siesa. */}
      {resumen && (
        <ResumenCartera resumen={resumen} estado={estadoFiltro} onEstado={handleEstadoFiltro} />
      )}

      <BuscadorClientes
        search={search}
        onSearch={handleBuscar}
        estado={estadoFiltro}
        onQuitarEstado={() => handleEstadoFiltro("Todos")}
      />

      <Table>
        <TableHeader className="bg-slate-100/80">
          <TableRow className="hover:bg-slate-100/80">
            <TableHead className="w-10 px-2 py-3" />
            <TableHead className={ENCABEZADO}>Cliente</TableHead>
            <TableHead className={cn(ENCABEZADO, "text-right")}>Saldo por recaudar</TableHead>
            <TableHead className={cn(ENCABEZADO, "text-right")}>Saldo vencido</TableHead>
            <TableHead className={ENCABEZADO}>Próximo vencimiento</TableHead>
            <TableHead className={cn(ENCABEZADO, "text-right")}>Días de mora</TableHead>
            <TableHead className={ENCABEZADO}>Estado</TableHead>
            <TableHead className={cn(ENCABEZADO, "text-right")}>Informe</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="text-slate-800">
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
                    className={cn("cursor-pointer", expandido && "bg-slate-50")}
                    onClick={() => setClienteExpandido(expandido ? null : clave)}
                  >
                    <TableCell
                      className={cn(
                        "border-l-4 px-2 py-2",
                        c.diasMora > 0 ? "border-l-red-600" : "border-l-transparent",
                      )}
                    >
                      <BotonExpandir abierto={expandido} nombre={c.cliente} />
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <p className="text-xs font-bold text-slate-900">{c.cliente}</p>
                      {c.nit && <p className="num text-xs text-slate-500">NIT {c.nit}</p>}
                    </TableCell>
                    <TableCell className="num whitespace-nowrap px-4 py-3 text-right text-sm font-bold text-slate-900">
                      {money(c.saldo)}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "num whitespace-nowrap px-4 py-3 text-right text-xs",
                        c.vencido > 0 ? "font-bold text-estado-danger-fg" : "text-slate-400",
                      )}
                    >
                      {c.vencido > 0 ? money(c.vencido) : "—"}
                    </TableCell>
                    <TableCell className="num px-4 py-3 text-xs text-slate-600">
                      {formatFecha(c.vence)}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "num whitespace-nowrap px-4 py-3 text-right text-xs",
                        c.diasMora > 0 ? "font-bold text-estado-danger-fg" : "text-slate-400",
                      )}
                    >
                      {c.diasMora > 0 ? `${c.diasMora} días` : "—"}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <EstadoBadge estado={c.estado} />
                    </TableCell>
                    <TableCell className="px-4 py-3 text-right">
                      {c.clienteRowId != null ? (
                        // La fila despliega los documentos; el botón abre el informe del cliente.
                        <Button
                          asChild
                          size="xs"
                          variant="outline"
                          className="h-8 gap-1.5 text-xs font-bold"
                        >
                          <Link
                            to="/creditos"
                            search={{ cliente: c.clienteRowId }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <FileText className="h-3.5 w-3.5" aria-hidden="true" /> Ver
                          </Link>
                        </Button>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                  {expandido && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={8} className="bg-slate-50 px-4 pb-4 pt-1">
                        <dl className="mb-3 flex flex-wrap gap-x-8 gap-y-2 text-xs">
                          {[
                            ["Vencido", c.vencido],
                            ["Por vencer", c.porVencer],
                            ["Al día", c.alDia],
                          ].map(([etiqueta, valor]) => (
                            <div key={etiqueta as string} className="flex items-baseline gap-2">
                              <dt className="text-slate-500">{etiqueta}</dt>
                              <dd className="num font-bold text-slate-900">
                                {money(valor as number)}
                              </dd>
                            </div>
                          ))}
                          <div className="flex items-baseline gap-2">
                            <dt className="text-slate-500">Documentos abiertos</dt>
                            <dd className="num font-bold text-slate-900">
                              {c.documentos?.length ?? 0}
                            </dd>
                          </div>
                        </dl>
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
        <Paginacion
          texto={`${items.length} de ${total} clientes con cartera pendiente`}
          page={page}
          totalPages={totalPages}
          loading={loading}
          onPagina={(p) => refresh({ search, estado: estadoFiltro, page: p })}
        />
      )}
    </div>
  );
}
