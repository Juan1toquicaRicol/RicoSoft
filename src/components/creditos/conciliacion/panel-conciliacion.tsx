import { useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Clock,
  DollarSign,
  Download,
  Loader2,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { EstadoBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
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
import { useFacturasConciliacion } from "@/hooks/use-conciliacion-cartera";
import {
  OPCIONES_FILTRO_ESTADO_SIESA,
  esMonedaExtranjera,
  infoEstadoSiesa,
  numeroDocumento,
  textoResumenSincronizacion,
  type FiltroEstadoSiesa,
} from "@/lib/conciliacion-cartera";
import { money } from "@/lib/data";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { hasPermission } from "@/lib/session";
import { useSession } from "@/lib/session-context";
import { cn } from "@/lib/utils";

const formatFecha = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("es-CO") : "—";
const formatFechaHora = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("es-CO") : "—";

const ENCABEZADO =
  "text-[11px] uppercase tracking-wider text-slate-600 font-bold px-4 py-3.5 whitespace-nowrap";

/**
 * Pestaña "Conciliación bancaria" de Créditos — Fase 2: COPIA DE TRABAJO de la
 * cartera de clientes. Solo lectura: se alimenta con "Traer de SIESA" y RicoSoft
 * nunca escribe en SIESA. La cartera en vivo (pestaña Cartera) no se modifica.
 */
export function PanelConciliacion() {
  const { user } = useSession();
  // La API exige creditos.ver + creditos.conciliar para sincronizar; en la
  // vista solo se muestra la acción a quien tiene este permiso.
  const puedeConciliar = hasPermission(user, PERMISOS_SISTEMA.CREDITOS_CONCILIAR);

  const {
    items,
    resumen,
    ultimaSincronizacion,
    sincronizacionEnCurso,
    disponible,
    motivo,
    total,
    page,
    totalPages,
    loading,
    error,
    refresh,
    sincronizar,
  } = useFacturasConciliacion();

  const [search, setSearch] = useState("");
  const [estado, setEstado] = useState<FiltroEstadoSiesa>("ABIERTA");
  const [sincronizando, setSincronizando] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleBuscar = (valor: string) => {
    setSearch(valor);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => refresh({ search: valor, estado, page: 1 }), 300);
  };

  const handleEstado = (valor: string) => {
    const nuevo = valor as FiltroEstadoSiesa;
    setEstado(nuevo);
    refresh({ search, estado: nuevo, page: 1 });
  };

  const handleSincronizar = async () => {
    setSincronizando(true);
    try {
      const respuesta = await sincronizar();
      toast.success(`Copia sincronizada: ${textoResumenSincronizacion(respuesta.resumen)}`);
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "No fue posible sincronizar la cartera desde SIESA.",
      );
    } finally {
      setSincronizando(false);
      await refresh({ search, estado, page: 1 });
    }
  };

  if (!disponible) {
    return (
      <div className="panel bg-white border-slate-200 rounded-lg shadow-2xs p-6 text-center text-xs text-slate-500">
        {motivo || "La conciliación de cartera no está disponible para este tenant."}
      </div>
    );
  }

  const nuncaSincronizada = !loading && ultimaSincronizacion === null && resumen.facturas === 0;
  const ocupado = sincronizando || sincronizacionEnCurso;

  return (
    <div className="panel bg-white border-slate-200 rounded-lg overflow-hidden shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-4 py-3">
        <div className="max-w-2xl">
          <h2 className="text-sm font-bold text-slate-900">
            Copia de trabajo de la cartera de clientes
          </h2>
          <p className="text-[11px] text-slate-500">
            Facturas de venta abiertas copiadas de SIESA. Solo lectura: RicoSoft nunca escribe en
            SIESA y la cartera en vivo no cambia. Los saldos son los oficiales de SIESA, en COP.
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {ultimaSincronizacion
              ? `Última sincronización: ${formatFechaHora(ultimaSincronizacion.finalizadaEn ?? ultimaSincronizacion.iniciadaEn)}${ultimaSincronizacion.ejecutadoPorNombre ? ` · ${ultimaSincronizacion.ejecutadoPorNombre}` : ""}.`
              : "Aún no se ha sincronizado."}
            {sincronizacionEnCurso && !sincronizando && " Hay una sincronización en curso."}
          </p>
        </div>
        {puedeConciliar && (
          <Button
            size="sm"
            className="gap-2"
            onClick={handleSincronizar}
            disabled={ocupado}
            title="Lee la cartera de SIESA (solo lectura) y actualiza esta copia"
          >
            {sincronizando ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="h-4 w-4" aria-hidden="true" />
            )}
            {sincronizando ? "Sincronizando..." : "Traer de SIESA"}
          </Button>
        )}
      </div>

      {error && (
        <p role="alert" className="border-b border-slate-200 px-4 py-2 text-xs text-red-700">
          {error}
        </p>
      )}

      {nuncaSincronizada ? (
        <EmptyState
          icon={Wallet}
          title="La copia de cartera está vacía"
          description={
            puedeConciliar
              ? "Usa «Traer de SIESA» para copiar las facturas de venta abiertas de tus clientes."
              : "Una persona con permiso de conciliación debe traer la cartera desde SIESA."
          }
        />
      ) : (
        <>
          {/* KPIs: siempre toda la copia abierta, no la página ni el filtro. */}
          <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 p-4">
            <StatCard label="Facturas abiertas" value={String(resumen.facturas)} icon={Wallet} />
            <StatCard label="Clientes" value={String(resumen.clientes)} icon={Users} />
            <StatCard label="Saldo en SIESA" value={money(resumen.saldoTotal)} icon={DollarSign} />
            <StatCard
              label="Vencido"
              value={money(resumen.vencido)}
              icon={AlertTriangle}
              enfasis={resumen.vencido > 0 ? "atencion" : "default"}
            />
            <StatCard label="Por vencer" value={money(resumen.porVencer)} icon={Clock} />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-200 bg-slate-50/60 px-4 py-2">
            <div className="flex flex-wrap gap-2">
              <Select value={estado} onValueChange={handleEstado}>
                <SelectTrigger className="h-8 w-48 text-xs bg-white" aria-label="Estado en SIESA">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {OPCIONES_FILTRO_ESTADO_SIESA.map((op) => (
                    <SelectItem key={op.valor} value={op.valor} className="text-xs">
                      {op.etiqueta}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                placeholder="Buscar por cliente, NIT o número..."
                value={search}
                onChange={(e) => handleBuscar(e.target.value)}
                className="h-8 w-full max-w-xs bg-white text-xs border-slate-300 shadow-2xs"
                aria-label="Buscar facturas"
              />
            </div>
            <p className="text-[10px] text-slate-400">
              El filtro y la búsqueda afectan solo la tabla, no los KPIs.
            </p>
          </div>

          <Table>
            <TableHeader className="bg-slate-100/80">
              <TableRow className="hover:bg-slate-100/80">
                <TableHead className={ENCABEZADO}>Cliente</TableHead>
                <TableHead className={ENCABEZADO}>Tipo</TableHead>
                <TableHead className={ENCABEZADO}>Número</TableHead>
                <TableHead className={ENCABEZADO}>Fecha</TableHead>
                <TableHead className={ENCABEZADO}>Vence</TableHead>
                <TableHead className={cn(ENCABEZADO, "text-right")}>Saldo SIESA</TableHead>
                <TableHead className={cn(ENCABEZADO, "text-right")}>Días mora</TableHead>
                <TableHead className={ENCABEZADO}>Estado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="text-slate-800 font-medium">
              {items.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={8} className="p-0">
                    <div className="py-12 text-center text-xs text-slate-500">
                      {loading ? "Cargando..." : "No hay facturas con este filtro."}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                items.map((f) => {
                  const infoSiesa = infoEstadoSiesa(f.estadoSiesa);
                  const abierta = f.estadoSiesa === "ABIERTA";
                  return (
                    <TableRow
                      key={f.id}
                      className={cn(abierta && f.diasMora > 0 && "border-l-2 border-l-red-500")}
                    >
                      <TableCell className="px-4 py-3">
                        <p className="text-xs font-bold text-slate-900">
                          {f.terceroNombre ?? "Sin nombre"}
                        </p>
                        {f.terceroNit && (
                          <p className="text-[11px] font-mono text-slate-500">NIT {f.terceroNit}</p>
                        )}
                      </TableCell>
                      <TableCell className="px-4 py-3 font-mono text-xs font-bold">
                        {f.tipoDocto ?? "—"}
                      </TableCell>
                      <TableCell className="px-4 py-3 font-mono text-xs">
                        {numeroDocumento(f.prefijo, f.consecutivo)}
                        {(f.nroCuota ?? 0) > 1 && (
                          <span className="ml-1 text-slate-400">· cuota {f.nroCuota}</span>
                        )}
                      </TableCell>
                      <TableCell className="px-4 py-3 font-mono text-xs text-slate-500">
                        {formatFecha(f.fechaDocumento)}
                      </TableCell>
                      <TableCell className="px-4 py-3 font-mono text-xs">
                        {formatFecha(f.fechaVencimiento)}
                      </TableCell>
                      <TableCell className="num px-4 py-3 text-right text-xs font-bold text-slate-900">
                        {money(f.saldoSiesa)}
                        {esMonedaExtranjera(f.monedaDocumento) && (
                          <span
                            className="ml-1 rounded border border-slate-300 px-1 text-[10px] font-semibold text-slate-600"
                            title={`Factura en ${f.monedaDocumento}. El saldo mostrado está en COP.`}
                          >
                            {f.monedaDocumento}
                          </span>
                        )}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "num px-4 py-3 text-right text-xs",
                          abierta && f.diasMora > 0 ? "font-bold text-red-600" : "text-slate-400",
                        )}
                      >
                        {abierta && f.diasMora > 0 ? f.diasMora : "—"}
                      </TableCell>
                      <TableCell className="px-4 py-3" title={infoSiesa.descripcion}>
                        {abierta && f.estado ? (
                          <EstadoBadge estado={f.estado} />
                        ) : (
                          <EstadoBadge estado={infoSiesa.etiqueta} tono={infoSiesa.tono} />
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>

          {total > 0 && (
            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/80 px-4 py-3">
              <p className="text-[11px] font-semibold text-slate-500">
                {items.length} de {total} facturas — página {page} de {totalPages}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  size="xs"
                  variant="outline"
                  disabled={page <= 1 || loading}
                  onClick={() => refresh({ search, estado, page: page - 1 })}
                  className="h-7 gap-1 text-[11px] font-bold"
                >
                  <ChevronLeft className="h-3 w-3" /> Anterior
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={page >= totalPages || loading}
                  onClick={() => refresh({ search, estado, page: page + 1 })}
                  className="h-7 gap-1 text-[11px] font-bold"
                >
                  Siguiente <ChevronRight className="h-3 w-3" />
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
