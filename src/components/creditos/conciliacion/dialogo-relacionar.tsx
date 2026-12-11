import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CircleCheck, Loader2, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { buscarFacturasAbiertas, type FacturaConciliacion } from "@/hooks/use-conciliacion-cartera";
import {
  conciliacionApi,
  type MovimientoExtracto,
  type RespuestaSugerencias,
  type SugerenciaCruce,
} from "@/hooks/use-conciliacion-extractos";
import {
  esMonedaExtranjera,
  numeroDocumento,
  puedeAgregarOtraFactura,
  validarReparto,
  valorInicialReparto,
} from "@/lib/conciliacion-cartera";
import { money } from "@/lib/data";
import { cn } from "@/lib/utils";
import { Sugerencias } from "./sugerencias-relacionar";
import { formatFecha } from "./utilidades";

interface Linea {
  factura: FacturaConciliacion;
  /** Texto del campo (se valida y convierte al enviar). */
  valor: string;
}

interface Props {
  movimiento: MovimientoExtracto | null;
  onCerrar: () => void;
  /** Tras confirmar: el padre refresca extractos, movimientos y KPIs. */
  onConfirmado: () => void;
}

interface TerceroSeleccionado {
  rowId: number;
  nombre: string | null;
  nit: string | null;
}

const etiquetaFactura = (f: FacturaConciliacion) =>
  `${f.tipoDocto ?? ""} ${numeroDocumento(f.prefijo, f.consecutivo)}`.trim();

/** Una factura que se puede agregar al reparto (de la búsqueda o del mismo cliente). */
function FacturaDisponible({
  factura: f,
  conCliente,
  agregada,
  bloqueada,
  onAgregar,
}: {
  factura: FacturaConciliacion;
  conCliente?: boolean;
  agregada?: boolean;
  bloqueada: boolean;
  onAgregar: () => void;
}) {
  const sinSaldo = f.saldoPorConciliar <= 0;
  return (
    <li className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
      <span className="min-w-0">
        {conCliente && (
          <span className="block truncate font-semibold text-slate-900">
            {f.terceroNombre ?? "Sin nombre"}
          </span>
        )}
        <span className="font-mono text-slate-700">{etiquetaFactura(f)}</span>
        <span className="ml-2 text-slate-500">vence {formatFecha(f.fechaVencimiento)}</span>
        {esMonedaExtranjera(f.monedaDocumento) && (
          <span className="ml-1 rounded border border-slate-300 px-1 text-slate-600">
            {f.monedaDocumento}
          </span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-3">
        <span className="num font-semibold text-slate-900">{money(f.saldoPorConciliar)}</span>
        <Button
          size="xs"
          variant="outline"
          className="h-8 gap-1 text-xs"
          disabled={agregada || sinSaldo || bloqueada}
          onClick={onAgregar}
          title={
            sinSaldo
              ? "No tiene saldo por conciliar"
              : bloqueada
                ? "El pago no supera el valor de las facturas ya elegidas"
                : undefined
          }
        >
          <Plus className="h-3 w-3" aria-hidden="true" />
          {agregada ? "Agregada" : "Agregar"}
        </Button>
      </span>
    </li>
  );
}

/**
 * Relacionar un abono con una o varias facturas de la copia. El sistema SOLO
 * sugiere; la relación, el reparto y el valor de cada factura los confirma una
 * persona. El sobrante del abono queda pendiente.
 */
export function DialogoRelacionar({ movimiento, onCerrar, onConfirmado }: Props) {
  const [sugerencias, setSugerencias] = useState<RespuestaSugerencias | null>(null);
  const [cargandoSug, setCargandoSug] = useState(false);
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [origen, setOrigen] = useState<"SUGERIDA" | "MANUAL">("MANUAL");
  const [busqueda, setBusqueda] = useState("");
  const [resultados, setResultados] = useState<FacturaConciliacion[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const [tercero, setTercero] = useState<TerceroSeleccionado | null>(null);
  const [facturasTercero, setFacturasTercero] = useState<FacturaConciliacion[]>([]);
  const [cargandoTercero, setCargandoTercero] = useState(false);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pendiente = movimiento?.valorPendiente ?? 0;

  const usarSugerencia = useCallback((s: SugerenciaCruce, respuesta: RespuestaSugerencias) => {
    const porId = new Map(respuesta.facturas.map((f) => [f.id, f]));
    setLineas(
      s.reparto.flatMap((r) => {
        const factura = porId.get(r.facturaId);
        return factura ? [{ factura, valor: String(r.valor) }] : [];
      }),
    );
    setOrigen("SUGERIDA");
    setTercero({ rowId: s.terceroRowId, nombre: s.terceroNombre, nit: s.terceroNit });
  }, []);

  // Al abrir: limpia y pide las sugerencias. La muy probable llega ya seleccionada.
  useEffect(() => {
    if (!movimiento) return;
    setLineas([]);
    setOrigen("MANUAL");
    setBusqueda("");
    setResultados([]);
    setError("");
    setTercero(null);
    setFacturasTercero([]);
    setSugerencias(null);
    setCargandoSug(true);
    conciliacionApi
      .sugerencias(movimiento.id)
      .then((r) => {
        setSugerencias(r);
        const [mejor] = r.sugerencias;
        if (mejor?.confianza === "ALTA") usarSugerencia(mejor, r);
      })
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : "No se pudieron calcular las sugerencias."),
      )
      .finally(() => setCargandoSug(false));
  }, [movimiento, usarSugerencia]);

  // Al elegir una sugerencia se fija el tercero y se cargan sus facturas abiertas,
  // para ofrecer dónde aplicar el sobrante del abono.
  useEffect(() => {
    if (!tercero) {
      setFacturasTercero([]);
      return;
    }
    let vigente = true;
    setCargandoTercero(true);
    buscarFacturasAbiertas(tercero.nit ?? tercero.nombre ?? "")
      .then((r) => {
        if (vigente) setFacturasTercero(r.filter((f) => f.terceroRowId === tercero.rowId));
      })
      .catch(() => {
        if (vigente) setFacturasTercero([]);
      })
      .finally(() => {
        if (vigente) setCargandoTercero(false);
      });
    return () => {
      vigente = false;
    };
  }, [tercero]);

  // Búsqueda manual (con retardo): cliente, NIT o número.
  useEffect(() => {
    if (!movimiento) return;
    if (debounce.current) clearTimeout(debounce.current);
    if (busqueda.trim().length < 2) {
      setResultados([]);
      return;
    }
    debounce.current = setTimeout(async () => {
      setBuscando(true);
      try {
        setResultados(await buscarFacturasAbiertas(busqueda));
      } catch {
        setResultados([]);
      } finally {
        setBuscando(false);
      }
    }, 300);
    return () => {
      if (debounce.current) clearTimeout(debounce.current);
    };
  }, [busqueda, movimiento]);

  const validacion = useMemo(
    () =>
      validarReparto(
        pendiente,
        lineas.map((l) => ({
          valor: l.valor.trim() === "" ? Number.NaN : Number(l.valor),
          saldoPorConciliar: l.factura.saldoPorConciliar,
        })),
      ),
    [lineas, pendiente],
  );

  const restante = (excluyendo?: string) =>
    pendiente -
    lineas
      .filter((l) => l.factura.id !== excluyendo)
      .reduce((acc, l) => acc + (Number(l.valor) || 0), 0);

  const puedeAgregar = puedeAgregarOtraFactura(
    pendiente,
    lineas.map((l) => l.factura.saldoPorConciliar),
  );

  const agregar = (f: FacturaConciliacion) => {
    if (!puedeAgregar || lineas.some((l) => l.factura.id === f.id)) return;
    setOrigen("MANUAL");
    setLineas((prev) => [
      ...prev,
      { factura: f, valor: String(valorInicialReparto(restante(), f.saldoPorConciliar)) },
    ]);
  };

  const cambiarValor = (id: string, valor: string) => {
    setOrigen("MANUAL");
    setLineas((prev) => prev.map((l) => (l.factura.id === id ? { ...l, valor } : l)));
  };

  const quitar = (id: string) => {
    setOrigen("MANUAL");
    if (lineas.length <= 1) setTercero(null);
    setLineas((prev) => prev.filter((l) => l.factura.id !== id));
  };

  const confirmar = async () => {
    if (!movimiento || !validacion.ok) return;
    setEnviando(true);
    setError("");
    try {
      await conciliacionApi.confirmar(
        movimiento.id,
        origen,
        lineas.map((l) => ({
          facturaId: l.factura.id,
          valor: Number(l.valor),
          saldoVisto: l.factura.saldoSiesa,
        })),
      );
      toast.success(
        `Relación confirmada por ${money(validacion.total)}.` +
          (validacion.sobrante > 0
            ? ` Quedan ${money(validacion.sobrante)} del abono pendientes.`
            : ""),
      );
      onConfirmado();
      onCerrar();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "No fue posible confirmar la relación.");
    } finally {
      setEnviando(false);
    }
  };

  const idsSeleccionados = new Set(lineas.map((l) => l.factura.id));
  const delCliente = facturasTercero
    .filter((f) => !idsSeleccionados.has(f.id) && f.saldoPorConciliar > 0)
    .sort((a, b) => a.fechaVencimiento.localeCompare(b.fechaVencimiento));
  const completo = validacion.ok && validacion.sobrante === 0;
  const avance = pendiente > 0 ? Math.min(100, (validacion.total / pendiente) * 100) : 0;

  return (
    <Dialog open={!!movimiento} onOpenChange={(o) => !o && !enviando && onCerrar()}>
      <DialogContent
        className="flex max-h-[92vh] flex-col gap-0 overflow-hidden border-slate-200 bg-white p-0 sm:max-w-2xl"
        // El foco queda en el diálogo, no en el buscador: primero se mira la sugerencia.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader className="space-y-0 border-b border-slate-200 bg-slate-50 px-5 py-4 text-left">
          <DialogTitle className="text-xs font-semibold text-slate-500">
            Relacionar pago recibido
            {movimiento && ` · ${formatFecha(movimiento.fecha)}`}
          </DialogTitle>
          <p className="num pt-1 text-2xl font-bold text-slate-900">{money(pendiente)}</p>
          <DialogDescription className="break-words pt-0.5 text-xs text-slate-600">
            {movimiento?.descripcion || "(sin descripción)"}
          </DialogDescription>
          {movimiento && movimiento.valorAplicado > 0 && (
            <p className="num pt-1 text-xs text-slate-500">
              Pago de {money(movimiento.valorAbs)}, ya aplicado {money(movimiento.valorAplicado)}
            </p>
          )}
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {cargandoSug ? (
            <div
              className="h-36 animate-pulse rounded-xl bg-slate-100 motion-reduce:animate-none"
              role="status"
              aria-label="Buscando sugerencias"
            />
          ) : sugerencias && sugerencias.sugerencias.length > 0 ? (
            <Sugerencias
              key={movimiento?.id}
              respuesta={sugerencias}
              seleccion={lineas.map((l) => l.factura.id)}
              onUsar={(s) => usarSugerencia(s, sugerencias)}
            />
          ) : (
            <p className="rounded-xl border border-dashed border-slate-300 px-4 py-3 text-xs text-slate-600">
              No encontré una factura para este pago. Búscala abajo por cliente, NIT o número.
            </p>
          )}

          <section aria-label="Facturas a pagar">
            <h3 className="mb-2 text-sm font-bold text-slate-900">Facturas a pagar</h3>
            {lineas.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-300 px-3 py-4 text-center text-xs text-slate-500">
                Usa la sugerencia o agrega una factura.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {lineas.map((l, i) => {
                  const n = Number(l.valor);
                  const excede =
                    Number.isFinite(n) && n * 100 > l.factura.saldoPorConciliar * 100 + 0.5;
                  return (
                    <li
                      key={l.factura.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-slate-900">
                          {l.factura.terceroNombre ?? "Sin nombre"}
                        </span>
                        <span className="font-mono text-slate-700">
                          {etiquetaFactura(l.factura)}
                        </span>
                        <span className="ml-2 text-slate-500">
                          saldo <span className="num">{money(l.factura.saldoPorConciliar)}</span>
                        </span>
                      </span>
                      <span className="flex items-center gap-1">
                        <label className="sr-only" htmlFor={`valor-${i}`}>
                          Valor a aplicar a la factura {etiquetaFactura(l.factura)}
                        </label>
                        <Input
                          id={`valor-${i}`}
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0"
                          value={l.valor}
                          onChange={(e) => cambiarValor(l.factura.id, e.target.value)}
                          aria-invalid={excede}
                          className={cn(
                            "num h-9 w-36 text-right text-sm font-semibold",
                            excede && "border-estado-danger-border",
                          )}
                        />
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-9 w-9 text-slate-500 hover:text-red-600"
                          onClick={() => quitar(l.factura.id)}
                          aria-label={`Quitar la factura ${etiquetaFactura(l.factura)}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            {lineas.length > 0 && !validacion.ok && (
              <ul className="mt-2 space-y-0.5 text-xs text-estado-danger-fg" role="alert">
                {validacion.errores.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            )}
          </section>

          {tercero && validacion.sobrante > 0 && (cargandoTercero || delCliente.length > 0) && (
            <section aria-label="Otras facturas del cliente">
              <h3 className="mb-2 text-xs font-semibold text-slate-600">
                Otras facturas de {tercero.nombre ?? "este cliente"}
              </h3>
              {cargandoTercero ? (
                <p className="text-xs text-slate-500">Buscando facturas del cliente...</p>
              ) : (
                <ul className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
                  {delCliente.map((f) => (
                    <FacturaDisponible
                      key={f.id}
                      factura={f}
                      bloqueada={!puedeAgregar}
                      onAgregar={() => agregar(f)}
                    />
                  ))}
                </ul>
              )}
            </section>
          )}

          <section aria-label="Buscar facturas">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <Input
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar otra factura: cliente, NIT o número"
                className="h-10 bg-white pl-9 text-xs"
                aria-label="Buscar facturas abiertas"
              />
            </div>
            {!puedeAgregar && busqueda.trim().length >= 2 && (
              <p className="mt-1 text-xs text-slate-500">
                El pago ya está cubierto. Quita una factura para agregar otra.
              </p>
            )}
            {busqueda.trim().length >= 2 && (
              <ul className="mt-2 max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
                {buscando ? (
                  <li className="px-3 py-2 text-xs text-slate-500">Buscando...</li>
                ) : resultados.length === 0 ? (
                  <li className="px-3 py-2 text-xs text-slate-500">Sin resultados.</li>
                ) : (
                  resultados.map((f) => (
                    <FacturaDisponible
                      key={f.id}
                      factura={f}
                      conCliente
                      agregada={idsSeleccionados.has(f.id)}
                      bloqueada={!puedeAgregar}
                      onAgregar={() => agregar(f)}
                    />
                  ))
                )}
              </ul>
            )}
          </section>
        </div>

        <div className="border-t border-slate-200 bg-white px-5 py-3">
          {error && (
            <p
              role="alert"
              className="mb-3 flex items-start gap-1.5 rounded-md border border-estado-danger-border bg-estado-danger-bg px-3 py-2 text-xs text-estado-danger-fg"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {error}
            </p>
          )}
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
            <div
              className={cn(
                "h-full rounded-full transition-all motion-reduce:transition-none",
                validacion.sobrante < 0
                  ? "bg-estado-danger-fg"
                  : completo
                    ? "bg-estado-success-fg"
                    : "bg-blue-800",
              )}
              style={{ width: `${avance}%` }}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-600" aria-live="polite">
              {completo ? (
                <span className="flex items-center gap-1 font-bold text-estado-success-fg">
                  <CircleCheck className="h-4 w-4" aria-hidden="true" /> Pago asignado completo
                </span>
              ) : validacion.sobrante < 0 ? (
                <span className="num font-bold text-estado-danger-fg">
                  Te pasas del pago por {money(-validacion.sobrante)}
                </span>
              ) : (
                <>
                  Asignado{" "}
                  <span className="num font-bold text-slate-900">{money(validacion.total)}</span> ·
                  falta{" "}
                  <span className="num font-bold text-slate-900">{money(validacion.sobrante)}</span>
                  {validacion.total > 0 && (
                    <span className="block text-slate-500">
                      El archivo de Siesa solo incluye pagos asignados completos.
                    </span>
                  )}
                </>
              )}
            </p>
            <div className="ml-auto flex gap-2">
              <Button variant="outline" size="sm" onClick={onCerrar} disabled={enviando}>
                Cancelar
              </Button>
              <Button
                size="sm"
                onClick={confirmar}
                disabled={!validacion.ok || enviando}
                className="gap-1.5"
              >
                {enviando && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                Confirmar
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
