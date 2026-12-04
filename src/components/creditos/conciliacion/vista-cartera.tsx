import { Fragment, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  DollarSign,
  Users,
  Wallet,
} from "lucide-react";

import { EstadoBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatCard } from "@/components/ui/stat-card";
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
import { ENCABEZADO, formatFecha } from "./utilidades";

const OPCIONES_ESTADO = ["Todos", "Al día", "Por vencer", "Vencido"];

type Datos = ReturnType<typeof useClientesConciliacion>;

/**
 * La copia de trabajo de la cartera, con la MISMA distribución que Créditos >
 * Cartera Siesa: KPIs, barra de distribución, filtro y búsqueda, y la tabla por
 * cliente con su desglose y los documentos. Lo propio de la conciliación se suma
 * sin cambiar esa estructura: el saldo por conciliar y lo aplicado sin verificar.
 * El saldo mostrado como oficial es siempre el de SIESA.
 */
export function VistaCartera({ datos }: { datos: Datos }) {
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

  const totalDistribucion = resumen.vencido + resumen.porVencer + resumen.alDia;
  const pct = (n: number) => (totalDistribucion > 0 ? (n / totalDistribucion) * 100 : 0);

  return (
    <div>
      {/* KPIs: siempre toda la copia abierta (no la página ni el filtro). */}
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 p-4">
        <StatCard label="Por recaudar" value={money(resumen.porRecaudar)} icon={Wallet} />
        <StatCard
          label="Vencido"
          value={money(resumen.vencido)}
          icon={AlertTriangle}
          enfasis={resumen.vencido > 0 ? "atencion" : "default"}
        />
        <StatCard label="Por vencer" value={money(resumen.porVencer)} icon={Clock} />
        <StatCard label="Al día" value={money(resumen.alDia)} icon={DollarSign} />
        <StatCard
          label="Clientes en mora"
          value={String(resumen.clientesEnMora)}
          icon={Users}
          enfasis={resumen.clientesEnMora > 0 ? "atencion" : "default"}
        />
      </div>

      {totalDistribucion > 0 && (
        <div className="px-4 pb-4">
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full bg-slate-900"
              style={{ width: `${pct(resumen.vencido)}%` }}
              title="Vencido"
            />
            <div
              className="h-full bg-slate-400"
              style={{ width: `${pct(resumen.porVencer)}%` }}
              title="Por vencer"
            />
            <div
              className="h-full bg-slate-200"
              style={{ width: `${pct(resumen.alDia)}%` }}
              title="Al día"
            />
          </div>
          <p className="mt-1.5 text-[10px] text-slate-400">
            Vencido {Math.round(pct(resumen.vencido))}% · Por vencer{" "}
            {Math.round(pct(resumen.porVencer))}% · Al día {Math.round(pct(resumen.alDia))}% del
            total por recaudar
          </p>
        </div>
      )}

      {/* Lo propio de la conciliación, sobre el saldo oficial de SIESA. */}
      <div className="mx-4 mb-4 grid gap-3 grid-cols-2 sm:grid-cols-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Por conciliar
          </p>
          <p className="num text-sm font-bold text-slate-900">{money(resumen.saldoPorConciliar)}</p>
          <p className="text-[10px] text-slate-400">saldo de SIESA − lo aplicado sin verificar</p>
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Aplicado por reflejar
          </p>
          <p className="num text-sm font-bold text-slate-900">
            {money(resumen.descuentoPorReflejar)}
          </p>
          <p className="text-[10px] text-slate-400">descuenta hasta verificar su reflejo</p>
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Listas para SIESA
          </p>
          <p className="num text-sm font-bold text-slate-900">{resumen.aplicacionesListas}</p>
          <p className="text-[10px] text-slate-400">por registrar a mano en SIESA</p>
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Por verificar reflejo
          </p>
          <p className="num text-sm font-bold text-slate-900">{resumen.aplicacionesPorVerificar}</p>
          <p className="text-[10px] text-slate-400">marcadas en SIESA, sin verificar</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-200 bg-slate-50/60 px-4 py-2">
        <div className="flex flex-wrap gap-2">
          <Select value={estadoFiltro} onValueChange={cambiarEstado}>
            <SelectTrigger className="h-8 w-36 text-xs bg-white" aria-label="Estado de la cartera">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {OPCIONES_ESTADO.map((op) => (
                <SelectItem key={op} value={op} className="text-xs">
                  {op}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            placeholder="Buscar por cliente o NIT..."
            value={search}
            onChange={(e) => buscar(e.target.value)}
            className="h-8 w-full max-w-xs bg-white text-xs border-slate-300 shadow-2xs"
            aria-label="Buscar por cliente o NIT"
          />
        </div>
        <p className="text-[10px] text-slate-400">
          El filtro y la búsqueda afectan solo la tabla, no los KPIs de arriba.
        </p>
      </div>

      <Table>
        <TableHeader className="bg-slate-100/80">
          <TableRow className="hover:bg-slate-100/80">
            <TableHead className="w-8 px-2 py-3.5" />
            <TableHead className={ENCABEZADO}>Cliente</TableHead>
            <TableHead className={cn(ENCABEZADO, "text-right")}>Saldo por recaudar</TableHead>
            <TableHead className={cn(ENCABEZADO, "text-right")}>Por conciliar</TableHead>
            <TableHead className={cn(ENCABEZADO, "text-right")}>Saldo vencido</TableHead>
            <TableHead className={ENCABEZADO}>Próximo vencimiento</TableHead>
            <TableHead className={cn(ENCABEZADO, "text-right")}>Días de mora</TableHead>
            <TableHead className={ENCABEZADO}>Estado</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="text-slate-800 font-medium">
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
                    className={cn(
                      "cursor-pointer",
                      c.diasMora > 0 && "border-l-2 border-l-red-500 bg-red-50/40",
                    )}
                    onClick={() => setExpandido(abierto ? null : c.terceroRowId)}
                    aria-expanded={abierto}
                  >
                    <TableCell className="px-2 py-3 text-slate-400">
                      {abierto ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <p className="flex items-center gap-1.5 font-bold text-xs text-slate-900">
                        {c.diasMora > 0 && (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-600" />
                        )}
                        {c.cliente}
                      </p>
                      {c.nit && <p className="text-[11px] font-mono text-slate-500">NIT {c.nit}</p>}
                    </TableCell>
                    <TableCell className="num px-4 py-3 text-right font-bold text-slate-900 text-xs">
                      {money(c.saldo)}
                    </TableCell>
                    <TableCell className="num px-4 py-3 text-right text-xs">
                      <span className="font-bold text-slate-900">{money(c.saldoPorConciliar)}</span>
                      {c.descuentoPorReflejar > 0 && (
                        <span className="block text-[10px] font-normal text-slate-500">
                          − {money(c.descuentoPorReflejar)} aplicado
                        </span>
                      )}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "num px-4 py-3 text-right text-xs",
                        c.vencido > 0 ? "font-bold text-red-600" : "text-slate-400",
                      )}
                    >
                      {c.vencido > 0 ? money(c.vencido) : "—"}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <p className="font-mono text-xs text-slate-500">{formatFecha(c.vence)}</p>
                      <p className="text-[10px] text-slate-400">{c.estado}</p>
                    </TableCell>
                    <TableCell
                      className={cn(
                        "num px-4 py-3 text-right text-xs",
                        c.diasMora > 0 ? "font-bold text-red-600" : "text-slate-600",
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
                      <TableCell colSpan={8} className="bg-slate-50/80 px-4 py-4">
                        <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Desglose de cartera
                        </p>
                        <div className="grid grid-cols-2 gap-4 sm:grid-cols-6">
                          {[
                            ["Total por recaudar", c.saldo],
                            ["Vencido", c.vencido],
                            ["Por vencer", c.porVencer],
                            ["Al día", c.alDia],
                            ["Por conciliar", c.saldoPorConciliar],
                            ["Aplicado por reflejar", c.descuentoPorReflejar],
                          ].map(([etiqueta, valor]) => (
                            <div key={etiqueta as string}>
                              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                {etiqueta}
                              </p>
                              <p className="num mt-0.5 text-sm font-bold text-slate-900">
                                {money(valor as number)}
                              </p>
                            </div>
                          ))}
                        </div>

                        <p className="mb-2 mt-4 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Documentos abiertos ({c.documentos.length})
                        </p>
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
                                      "px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-600",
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
                                        <span className="ml-1 text-slate-400">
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
                                          className="ml-1 rounded border border-slate-300 px-1 text-[10px] font-semibold text-slate-600"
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
                                          className="block text-[10px] text-red-600"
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
                                          ? "font-bold text-red-600"
                                          : "text-slate-400",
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
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/80 px-4 py-3">
          <p className="text-[11px] font-semibold text-slate-500">
            {items.length} de {total} clientes con cartera pendiente — página {page} de {totalPages}
          </p>
          <div className="flex items-center gap-2">
            <Button
              size="xs"
              variant="outline"
              disabled={page <= 1 || loading}
              onClick={() => refresh({ search, estado: estadoFiltro, page: page - 1 })}
              className="h-7 gap-1 text-[11px] font-bold"
            >
              <ChevronLeft className="h-3 w-3" /> Anterior
            </Button>
            <Button
              size="xs"
              variant="outline"
              disabled={page >= totalPages || loading}
              onClick={() => refresh({ search, estado: estadoFiltro, page: page + 1 })}
              className="h-7 gap-1 text-[11px] font-bold"
            >
              Siguiente <ChevronRight className="h-3 w-3" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
