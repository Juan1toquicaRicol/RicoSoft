import { Fragment, useRef, useState } from "react";
import { ArrowRight, Equal, Minus } from "lucide-react";

import { EstadoBadge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { useClientesConciliacion } from "@/hooks/use-conciliacion-cartera";
import { esMonedaExtranjera, infoObservacion, numeroDocumento } from "@/lib/conciliacion-cartera";
import { money } from "@/lib/data";
import { cn } from "@/lib/utils";
import { BotonExpandir, BuscadorClientes, Paginacion, ResumenCartera } from "../piezas-cartera";
import { ENCABEZADO, formatFecha } from "./utilidades";

type Datos = ReturnType<typeof useClientesConciliacion>;

/**
 * La copia de trabajo de la cartera, con la MISMA distribución que Créditos >
 * Cartera Siesa: totales que filtran, barra de distribución, búsqueda, y la tabla por
 * cliente con su desglose y los documentos. Lo propio de la conciliación se suma
 * sin cambiar esa estructura: el saldo por conciliar y lo aplicado sin verificar.
 * El saldo mostrado como oficial es siempre el de SIESA.
 */
export function VistaCartera({ datos, onVerListas }: { datos: Datos; onVerListas?: () => void }) {
  const { items, resumen, total, page, totalPages, loading, refresh } = datos;
  const [search, setSearch] = useState("");
  const [estadoFiltro, setEstadoFiltro] = useState("Todos");
  const [expandido, setExpandido] = useState<number | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const buscar = (valor: string) => {
    setSearch(valor);
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(
      () => refresh({ search: valor, estado: estadoFiltro, page: 1 }),
      300,
    );
  };
  const cambiarEstado = (valor: string) => {
    setEstadoFiltro(valor);
    refresh({ search, estado: valor, page: 1 });
  };

  return (
    <div>
      {/* Totales de toda la copia abierta (no la página ni el filtro). */}
      <ResumenCartera resumen={resumen} estado={estadoFiltro} onEstado={cambiarEstado} />

      {/* Lo propio de la conciliación, sobre el saldo oficial de SIESA. */}
      <div className="mx-4 mb-4 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
        <Cifra etiqueta="Saldo en SIESA" valor={money(resumen.porRecaudar)} />
        <Minus className="h-4 w-4 text-slate-400" aria-label="menos" />
        <Cifra
          etiqueta="Aplicado por reflejar"
          valor={money(resumen.descuentoPorReflejar)}
          nota="descuenta hasta que SIESA lo registre"
        />
        <Equal className="h-4 w-4 text-slate-400" aria-label="igual a" />
        <Cifra
          etiqueta="Por conciliar"
          valor={money(resumen.saldoPorConciliar)}
          nota="saldo de SIESA − lo aplicado sin verificar"
        />
        <button
          type="button"
          onClick={onVerListas}
          className="ml-auto flex cursor-pointer items-center gap-3 rounded-lg border border-slate-300 bg-white px-3 py-2 text-left transition-colors hover:border-blue-800 focus-visible:outline-2 focus-visible:outline-blue-800"
        >
          <span>
            <span className="block text-xs font-semibold text-slate-600">Listas para SIESA</span>
            <span className="num block text-base font-bold text-slate-900">
              {resumen.aplicacionesListas}
            </span>
          </span>
          <ArrowRight className="h-4 w-4 text-slate-500" aria-hidden="true" />
        </button>
      </div>

      <BuscadorClientes
        search={search}
        onSearch={buscar}
        estado={estadoFiltro}
        onQuitarEstado={() => cambiarEstado("Todos")}
      />

      <Table>
        <TableHeader className="bg-slate-100/80">
          <TableRow className="hover:bg-slate-100/80">
            <TableHead className="w-10 px-2 py-3" />
            <TableHead className={ENCABEZADO}>Cliente</TableHead>
            <TableHead className={cn(ENCABEZADO, "text-right")}>Saldo por recaudar</TableHead>
            <TableHead className={cn(ENCABEZADO, "text-right")}>Por conciliar</TableHead>
            <TableHead className={cn(ENCABEZADO, "text-right")}>Saldo vencido</TableHead>
            <TableHead className={ENCABEZADO}>Próximo vencimiento</TableHead>
            <TableHead className={cn(ENCABEZADO, "text-right")}>Días de mora</TableHead>
            <TableHead className={ENCABEZADO}>Estado</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="text-slate-800">
          {items.length === 0 ? (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={8} className="p-0">
                <div className="py-12 text-center text-xs text-slate-500">
                  {loading ? "Cargando cartera..." : "No hay clientes con saldo pendiente."}
                </div>
              </TableCell>
            </TableRow>
          ) : (
            items.map((c) => {
              const abierto = expandido === c.terceroRowId;
              return (
                <Fragment key={c.terceroRowId}>
                  <TableRow
                    className={cn("cursor-pointer", abierto && "bg-slate-50")}
                    onClick={() => setExpandido(abierto ? null : c.terceroRowId)}
                  >
                    <TableCell
                      className={cn(
                        "border-l-4 px-2 py-2",
                        c.diasMora > 0 ? "border-l-red-600" : "border-l-transparent",
                      )}
                    >
                      <BotonExpandir abierto={abierto} nombre={c.cliente} />
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <p className="text-xs font-bold text-slate-900">{c.cliente}</p>
                      {c.nit && <p className="num text-xs text-slate-500">NIT {c.nit}</p>}
                    </TableCell>
                    <TableCell className="num whitespace-nowrap px-4 py-3 text-right text-sm font-bold text-slate-900">
                      {money(c.saldo)}
                    </TableCell>
                    <TableCell className="num whitespace-nowrap px-4 py-3 text-right text-xs">
                      <span className="font-bold text-slate-900">{money(c.saldoPorConciliar)}</span>
                      {c.descuentoPorReflejar > 0 && (
                        <span className="block text-slate-500">
                          − {money(c.descuentoPorReflejar)} aplicado
                        </span>
                      )}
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
                  </TableRow>

                  {abierto && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={8} className="bg-slate-50 px-4 pb-4 pt-1">
                        <dl className="mb-3 flex flex-wrap gap-x-8 gap-y-2 text-xs">
                          {[
                            ["Vencido", c.vencido],
                            ["Por vencer", c.porVencer],
                            ["Al día", c.alDia],
                            ["Aplicado por reflejar", c.descuentoPorReflejar],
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
                            <dd className="num font-bold text-slate-900">{c.documentos.length}</dd>
                          </div>
                        </dl>
                        <div className="max-h-96 overflow-auto rounded-md border border-slate-200 bg-white">
                          <Table>
                            <TableHeader className="sticky top-0 bg-slate-100">
                              <TableRow className="hover:bg-slate-100">
                                {[
                                  "Tipo",
                                  "Número",
                                  "Fecha",
                                  "Vence",
                                  "Saldo SIESA",
                                  "Por conciliar",
                                  "Mora",
                                  "Estado",
                                  "Reflejo",
                                ].map((h, i) => (
                                  <TableHead
                                    key={h}
                                    className={cn(
                                      "px-3 py-2 text-xs font-bold uppercase tracking-wider text-slate-600",
                                      (i === 4 || i === 5 || i === 6) && "text-right",
                                    )}
                                  >
                                    {h}
                                  </TableHead>
                                ))}
                              </TableRow>
                            </TableHeader>
                            <TableBody className="text-xs text-slate-800">
                              {c.documentos.map((d) => {
                                const obs = d.reflejo
                                  ? infoObservacion(d.reflejo.observacion)
                                  : null;
                                return (
                                  <TableRow key={d.id}>
                                    <TableCell className="px-3 py-2 font-mono font-bold text-slate-900">
                                      {d.tipoDocto ?? "—"}
                                    </TableCell>
                                    <TableCell className="px-3 py-2 font-mono">
                                      {numeroDocumento(d.prefijo, d.consecutivo)}
                                      {(d.nroCuota ?? 0) > 1 && (
                                        <span className="ml-1 text-slate-500">
                                          · cuota {d.nroCuota}
                                        </span>
                                      )}
                                    </TableCell>
                                    <TableCell className="px-3 py-2 font-mono text-slate-500">
                                      {formatFecha(d.fecha)}
                                    </TableCell>
                                    <TableCell className="px-3 py-2 font-mono">
                                      {formatFecha(d.vence)}
                                    </TableCell>
                                    <TableCell className="num px-3 py-2 text-right font-bold text-slate-900">
                                      {money(d.saldo)}
                                      {esMonedaExtranjera(d.monedaDocumento) && (
                                        <span
                                          className="ml-1 rounded border border-slate-300 px-1 text-xs font-semibold text-slate-600"
                                          title={`Factura en ${d.monedaDocumento}. El saldo mostrado está en COP.`}
                                        >
                                          {d.monedaDocumento}
                                        </span>
                                      )}
                                    </TableCell>
                                    <TableCell className="num px-3 py-2 text-right">
                                      {money(d.saldoPorConciliar)}
                                      {d.descuentoSuperaSaldo && (
                                        <span
                                          className="block text-xs text-estado-danger-fg"
                                          title="Lo aplicado supera el saldo de SIESA: revísalo."
                                        >
                                          descuento mayor al saldo
                                        </span>
                                      )}
                                    </TableCell>
                                    <TableCell
                                      className={cn(
                                        "num px-3 py-2 text-right",
                                        d.diasMora > 0
                                          ? "font-bold text-estado-danger-fg"
                                          : "text-slate-500",
                                      )}
                                    >
                                      {d.diasMora > 0 ? d.diasMora : "—"}
                                    </TableCell>
                                    <TableCell className="px-3 py-2">
                                      <EstadoBadge estado={d.estado} />
                                    </TableCell>
                                    <TableCell className="px-3 py-2" title={obs?.descripcion}>
                                      {obs ? (
                                        <EstadoBadge estado={obs.etiqueta} tono={obs.tono} />
                                      ) : (
                                        <span className="text-slate-300">—</span>
                                      )}
                                    </TableCell>
                                  </TableRow>
                                );
                              })}
                            </TableBody>
                          </Table>
                        </div>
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

function Cifra({ etiqueta, valor, nota }: { etiqueta: string; valor: string; nota?: string }) {
  return (
    <div>
      <p className="text-xs font-semibold text-slate-600">{etiqueta}</p>
      <p className="num text-base font-bold text-slate-900">{valor}</p>
      {nota && <p className="text-[11px] text-slate-500">{nota}</p>}
    </div>
  );
}
