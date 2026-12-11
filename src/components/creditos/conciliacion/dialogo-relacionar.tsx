import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Loader2, Plus, Search, Trash2 } from "lucide-react";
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

/**
 * Relacionar un abono con una o varias facturas de la copia. El sistema SOLO
 * sugiere (coincidencia exacta de valor); la relación, el reparto y el valor de
 * cada factura los decide una persona. El sobrante del abono queda pendiente.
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

  // Al abrir: limpia y pide las sugerencias exactas.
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
      .then(setSugerencias)
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : "No se pudieron calcular las sugerencias."),
      )
      .finally(() => setCargandoSug(false));
  }, [movimiento]);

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

  const usarSugerencia = (s: SugerenciaCruce) => {
    const porId = new Map((sugerencias?.facturas ?? []).map((f) => [f.id, f]));
    const nuevas: Linea[] = [];
    for (const id of s.facturaIds) {
      const f = porId.get(id);
      if (!f) continue;
      // La factura más antigua de un cliente reconocido por nombre no tiene por qué
      // igualar el abono: se propone lo que alcance a cubrir, y la persona lo ajusta.
      const valor =
        s.tipo === "FACTURA_ANTIGUA" && sugerencias
          ? Math.min(f.saldoPorConciliar, sugerencias.valorPendiente)
          : f.saldoPorConciliar;
      nuevas.push({ factura: f, valor: String(valor) });
    }
    setLineas(nuevas);
    setOrigen("SUGERIDA");
    setTercero({ rowId: s.terceroRowId, nombre: s.terceroNombre, nit: s.terceroNit });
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

  return (
    <Dialog open={!!movimiento} onOpenChange={(o) => !o && !enviando && onCerrar()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto bg-white border-slate-200 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="text-slate-900 font-bold">
            Relacionar abono con facturas
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            El sistema solo sugiere por coincidencia exacta de valor. Tú decides a qué facturas se
            aplica, cuánto a cada una, y el sobrante del abono queda pendiente.
          </DialogDescription>
        </DialogHeader>

        {movimiento && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-semibold text-slate-900">
                {movimiento.descripcion || "(sin descripción)"}
              </p>
              <p className="font-mono text-slate-500">{formatFecha(movimiento.fecha)}</p>
            </div>
            <p className="mt-1 text-slate-600">
              Abono{" "}
              <span className="num font-bold text-slate-900">{money(movimiento.valorAbs)}</span> ·
              ya aplicado <span className="num">{money(movimiento.valorAplicado)}</span> · pendiente{" "}
              <span className="num font-bold text-slate-900">{money(pendiente)}</span>
            </p>
          </div>
        )}

        {/* Sugerencias */}
        <section aria-label="Sugerencias">
          <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
            Sugerencias por coincidencia exacta
          </h3>
          {cargandoSug ? (
            <p className="text-xs text-slate-500">Buscando coincidencias...</p>
          ) : !sugerencias || sugerencias.resultado === "NINGUNO" ? (
            <p className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
              Ninguna factura coincide exactamente con el valor. Busca abajo y relaciónala a mano
              (puedes aplicar un pago parcial o repartirlo entre varias facturas).
            </p>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-slate-600">
                {sugerencias.resultado === "UNICO"
                  ? "Hay una sugerencia. Revísala: la confirmas tú."
                  : "Varias sugerencias: elige la correcta."}
              </p>
              {sugerencias.sugerencias
                .filter((s) => !tercero || s.terceroRowId === tercero.rowId)
                .map((s, i) => (
                  <div
                    key={`${s.facturaIds.join("-")}-${i}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2"
                  >
                    <div className="min-w-0 text-xs">
                      <p className="font-bold text-slate-900">
                        {s.terceroNombre ?? "Sin nombre"}{" "}
                        {s.terceroNit && (
                          <span className="font-mono font-normal text-slate-500">
                            NIT {s.terceroNit}
                          </span>
                        )}
                      </p>
                      <p className="text-slate-600">
                        {s.tipo === "TOTAL_CLIENTE"
                          ? `Todas sus facturas abiertas (${s.facturaIds.length})`
                          : sugerencias.facturas
                              .filter((f) => s.facturaIds.includes(f.id))
                              .map(etiquetaFactura)
                              .join(", ") || "1 factura"}{" "}
                        · <span className="num font-semibold">{money(s.total)}</span>
                      </p>
                      <ul className="mt-1 flex flex-wrap gap-1">
                        {s.senales.map((x) => (
                          <li
                            key={x.detalle}
                            className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs text-slate-600"
                          >
                            {x.detalle}
                          </li>
                        ))}
                      </ul>
                      {!s.conIdentidad && (
                        <p className="mt-1 text-xs text-estado-warning-fg">
                          Solo coincide el valor: confirma que el cliente es el correcto.
                        </p>
                      )}
                    </div>
                    <Button
                      size="xs"
                      variant="outline"
                      className="h-7 text-xs font-bold"
                      onClick={() => usarSugerencia(s)}
                    >
                      Usar esta
                    </Button>
                  </div>
                ))}
            </div>
          )}

          {tercero && validacion.sobrante > 0 && (
            <div className="mt-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Sugerencias para el sobrante ({money(validacion.sobrante)}) ·{" "}
                  {tercero.nombre ?? "Sin nombre"}
                </h3>
                <Button
                  size="xs"
                  variant="ghost"
                  className="h-6 text-xs"
                  onClick={() => {
                    setTercero(null);
                    setLineas([]);
                    setOrigen("MANUAL");
                  }}
                >
                  Cambiar de cliente
                </Button>
              </div>
              {cargandoTercero ? (
                <p className="text-xs text-slate-500">Buscando facturas del cliente...</p>
              ) : (
                (() => {
                  const candidatas = facturasTercero
                    .filter((f) => !idsSeleccionados.has(f.id) && f.saldoPorConciliar > 0)
                    .sort((a, b) => a.fechaVencimiento.localeCompare(b.fechaVencimiento));
                  if (candidatas.length === 0) {
                    return (
                      <p className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                        Este cliente no tiene más facturas abiertas con saldo por conciliar.
                      </p>
                    );
                  }
                  return (
                    <ul className="divide-y divide-slate-100 rounded-md border border-slate-200 bg-white">
                      {candidatas.map((f) => {
                        const exacta =
                          Math.round(f.saldoPorConciliar * 100) ===
                          Math.round(validacion.sobrante * 100);
                        return (
                          <li
                            key={f.id}
                            className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs"
                          >
                            <span className="min-w-0">
                              <span className="font-mono text-slate-700">{etiquetaFactura(f)}</span>
                              <span className="ml-2 text-slate-500">
                                vence {formatFecha(f.fechaVencimiento)}
                              </span>
                              {exacta && (
                                <span className="ml-2 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs text-slate-600">
                                  Valor exacto del sobrante
                                </span>
                              )}
                            </span>
                            <span className="flex shrink-0 items-center gap-2">
                              <span className="num font-semibold text-slate-900">
                                {money(f.saldoPorConciliar)}
                              </span>
                              <Button
                                size="xs"
                                variant="outline"
                                className="h-6 gap-1 text-xs"
                                disabled={!puedeAgregar}
                                onClick={() => agregar(f)}
                              >
                                <Plus className="h-3 w-3" aria-hidden="true" />
                                Agregar
                              </Button>
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  );
                })()
              )}
            </div>
          )}
        </section>

        {/* Búsqueda manual */}
        <section aria-label="Buscar facturas">
          <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
            Buscar facturas abiertas
          </h3>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500"
              aria-hidden="true"
            />
            <Input
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Cliente, NIT o número de factura..."
              className="h-8 bg-white pl-8 text-xs"
              aria-label="Buscar facturas abiertas"
            />
          </div>
          {!puedeAgregar && (
            <p className="mt-1 text-xs text-slate-500">
              Solo puedes relacionar otra factura si el valor del pago supera el de las ya
              relacionadas.
            </p>
          )}
          {busqueda.trim().length >= 2 && (
            <ul className="mt-2 max-h-44 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200">
              {buscando ? (
                <li className="px-3 py-2 text-xs text-slate-500">Buscando...</li>
              ) : resultados.length === 0 ? (
                <li className="px-3 py-2 text-xs text-slate-500">Sin resultados.</li>
              ) : (
                resultados.map((f) => {
                  const yaEsta = idsSeleccionados.has(f.id);
                  const sinSaldo = f.saldoPorConciliar <= 0;
                  return (
                    <li
                      key={f.id}
                      className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs"
                    >
                      <span className="min-w-0">
                        <span className="font-semibold text-slate-900">
                          {f.terceroNombre ?? "Sin nombre"}
                        </span>{" "}
                        <span className="font-mono text-slate-500">{etiquetaFactura(f)}</span>
                        <span className="ml-2 text-slate-500">
                          vence {formatFecha(f.fechaVencimiento)}
                        </span>
                        {esMonedaExtranjera(f.monedaDocumento) && (
                          <span className="ml-1 rounded border border-slate-300 px-1 text-xs text-slate-600">
                            {f.monedaDocumento}
                          </span>
                        )}
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <span className="num font-semibold text-slate-900">
                          {money(f.saldoPorConciliar)}
                        </span>
                        <Button
                          size="xs"
                          variant="outline"
                          className="h-6 gap-1 text-xs"
                          disabled={yaEsta || sinSaldo || !puedeAgregar}
                          onClick={() => agregar(f)}
                          title={
                            sinSaldo
                              ? "No tiene saldo por conciliar"
                              : !puedeAgregar
                                ? "El pago no supera el valor de la factura ya relacionada"
                                : undefined
                          }
                        >
                          <Plus className="h-3 w-3" aria-hidden="true" />
                          {yaEsta ? "Agregada" : "Agregar"}
                        </Button>
                      </span>
                    </li>
                  );
                })
              )}
            </ul>
          )}
        </section>

        {/* Reparto */}
        <section aria-label="Reparto">
          <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
            Reparto del abono ({origen === "SUGERIDA" ? "sugerencia aceptada" : "manual"})
          </h3>
          {lineas.length === 0 ? (
            <p className="rounded-md border border-dashed border-slate-300 px-3 py-4 text-center text-xs text-slate-500">
              Aún no hay facturas seleccionadas.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
              {lineas.map((l, i) => {
                const n = Number(l.valor);
                const excede =
                  Number.isFinite(n) && n * 100 > l.factura.saldoPorConciliar * 100 + 0.5;
                return (
                  <li
                    key={l.factura.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <span className="min-w-0">
                      <span className="font-semibold text-slate-900">
                        {l.factura.terceroNombre ?? "Sin nombre"}
                      </span>{" "}
                      <span className="font-mono text-slate-500">{etiquetaFactura(l.factura)}</span>
                      <span className="ml-2 text-slate-500">
                        por conciliar{" "}
                        <span className="num">{money(l.factura.saldoPorConciliar)}</span>
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <label className="sr-only" htmlFor={`valor-${i}`}>
                        Valor a aplicar a la factura {i + 1}
                      </label>
                      <Input
                        id={`valor-${i}`}
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0"
                        value={l.valor}
                        onChange={(e) => cambiarValor(l.factura.id, e.target.value)}
                        className={cn(
                          "h-7 w-36 text-right text-xs",
                          excede && "border-estado-danger-border",
                        )}
                      />
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-slate-500 hover:text-red-600"
                        onClick={() => quitar(l.factura.id)}
                        aria-label={`Quitar la factura ${i + 1}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <p className="text-slate-600">
              Total a aplicar{" "}
              <span className="num font-bold text-slate-900">{money(validacion.total)}</span>
              {" · "}
              {validacion.sobrante >= 0 ? (
                <>
                  sobrante del abono{" "}
                  <span className="num font-bold text-slate-900">{money(validacion.sobrante)}</span>
                </>
              ) : (
                <span className="font-semibold text-estado-danger-fg">
                  te pasas del abono por {money(-validacion.sobrante)}
                </span>
              )}
            </p>
          </div>
          {lineas.length > 0 && !validacion.ok && (
            <ul className="mt-2 space-y-0.5 text-xs text-estado-danger-fg" role="alert">
              {validacion.errores.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
        </section>

        {error && (
          <p
            role="alert"
            className="flex items-start gap-1.5 rounded-md border border-estado-danger-border bg-estado-danger-bg px-3 py-2 text-xs text-estado-danger-fg"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {error}
          </p>
        )}

        <DialogFooter>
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
            Confirmar relación
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
