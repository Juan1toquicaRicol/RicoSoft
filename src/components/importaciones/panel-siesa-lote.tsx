import { useCallback, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatCantidad, formatCantidadPeso } from "@/lib/data";
import { fetchAuth } from "@/lib/session";
import type { ItemOrdenCompraIntl, LoteImportacion } from "@/hooks/use-importaciones";

type EstadoSiesa = "ELABORACION" | "APROBADO" | "COSTOS_PROCESADOS" | "CUMPLIDO" | "ANULADO";

const ETIQUETA_ESTADO: Record<EstadoSiesa, string> = {
  ELABORACION: "En elaboración",
  APROBADO: "Aprobado",
  COSTOS_PROCESADOS: "Costos procesados",
  CUMPLIDO: "Cumplido",
  ANULADO: "Anulado",
};

interface LineaComparada {
  itemRowId: number;
  itemId: string | null;
  descripcion: string;
  siesa: { importada: number; nacionalizada: number; entrada: number };
  ricosoft: { asignada: number; recibida: number; conciliada: number } | null;
  sugerencia: {
    cantidad: number;
    recibida: number;
    conciliada: number;
    documentoSiesa: string;
  } | null;
  diferencias: string[];
}

interface RespuestaEstado {
  disponible: boolean;
  motivo?: string;
  vinculado?: boolean;
  documento?: {
    rowId: number;
    numero: string;
    referenciaImportacion: string | null;
    fechaEmbarque: string | null;
    fechaArribo: string | null;
    estado: EstadoSiesa;
  } | null;
  comparacion?: { lineas: LineaComparada[]; alertas: string[] };
}

interface Candidato {
  rowId: number;
  numero: string;
  referenciaImportacion: string | null;
  fechaEmbarque: string | null;
  fechaArribo: string | null;
  estado: EstadoSiesa;
  enComun: number;
  cantidadesCoinciden: number;
  lineas: {
    referencia: string | null;
    descripcion: string | null;
    cantidadImportada: number;
    ordenCompra: string | null;
  }[];
}

const mensajeDe = (error: unknown, defecto: string) =>
  error instanceof Error ? error.message : defecto;

/**
 * Estado del embarque en el módulo de importaciones de Siesa (solo lectura):
 * documento IMP vinculado, cantidades importada/nacionalizada/entrada y la
 * conciliación sugerida. Nada se escribe en Siesa; aplicar una sugerencia usa
 * el mismo endpoint de asignaciones (y su permiso de recibir).
 */
export function PanelSiesaLote({
  lote,
  items,
  puedeGestionar,
  puedeRecibir,
  puedeLiquidar = false,
  onCambio,
}: {
  lote: LoteImportacion;
  items: ItemOrdenCompraIntl[];
  puedeGestionar: boolean;
  puedeRecibir: boolean;
  puedeLiquidar?: boolean;
  onCambio: () => Promise<void>;
}) {
  const [estado, setEstado] = useState<RespuestaEstado | null>(null);
  const [candidatos, setCandidatos] = useState<Candidato[] | null>(null);
  const [cargando, setCargando] = useState(false);
  const [mensaje, setMensaje] = useState("");

  const cargar = useCallback(async () => {
    setCargando(true);
    setMensaje("");
    try {
      setEstado((await fetchAuth(`/importaciones/lotes/${lote.id}/siesa`)) as RespuestaEstado);
    } catch (error) {
      setMensaje(mensajeDe(error, "No se pudo consultar Siesa."));
    } finally {
      setCargando(false);
    }
  }, [lote.id]);

  const buscarCandidatos = async () => {
    setCargando(true);
    setMensaje("");
    try {
      const r = await fetchAuth(`/importaciones/lotes/${lote.id}/siesa/candidatos`);
      setCandidatos((r.candidatos ?? []) as Candidato[]);
      if (!r.disponible || !r.candidatos?.length) {
        setMensaje(r.motivo || "No hay documentos de Siesa con ítems de esta orden.");
      }
    } catch (error) {
      setMensaje(mensajeDe(error, "No se pudieron buscar documentos en Siesa."));
    } finally {
      setCargando(false);
    }
  };

  const vincular = async (documentoRowId: number) => {
    setCargando(true);
    try {
      await fetchAuth(`/importaciones/lotes/${lote.id}/siesa-vinculo`, {
        method: "PUT",
        body: JSON.stringify({ documentoRowId }),
      });
      toast.success("Embarque vinculado con el documento de Siesa.");
      setCandidatos(null);
      await onCambio();
      await cargar();
    } catch (error) {
      toast.error(mensajeDe(error, "No se pudo vincular."));
    } finally {
      setCargando(false);
    }
  };

  const desvincular = async () => {
    setCargando(true);
    try {
      await fetchAuth(`/importaciones/lotes/${lote.id}/siesa-vinculo`, { method: "DELETE" });
      toast.success("Vínculo con Siesa eliminado.");
      await onCambio();
      await cargar();
    } catch (error) {
      toast.error(mensajeDe(error, "No se pudo quitar el vínculo."));
    } finally {
      setCargando(false);
    }
  };

  const aplicar = async (linea: LineaComparada) => {
    if (!linea.itemId || !linea.sugerencia) return;
    const anterior = lote.asignacionesEmbarque?.find((a) => a.itemId === linea.itemId);
    setCargando(true);
    try {
      await fetchAuth(`/importaciones/lotes/${lote.id}/asignaciones/${linea.itemId}`, {
        method: "PUT",
        body: JSON.stringify({
          ...linea.sugerencia,
          fechaDisponibilidad: anterior?.fechaDisponibilidad ?? null,
          evidenciaFecha: anterior?.evidenciaFecha ?? null,
          actualizadoEn: anterior?.actualizadoEn ?? null,
        }),
      });
      toast.success("Conciliación aplicada.");
      await onCambio();
      await cargar();
    } catch (error) {
      toast.error(mensajeDe(error, "No se pudo aplicar la conciliación."));
    } finally {
      setCargando(false);
    }
  };

  const unidad = (itemId: string | null) =>
    items.find((i) => i.id === itemId)?.unidadMedida ?? null;

  return (
    <details
      className="space-y-3 rounded-md border border-slate-200 p-3"
      onToggle={(e) => {
        if ((e.currentTarget as HTMLDetailsElement).open && !estado) void cargar();
      }}
    >
      <summary className="cursor-pointer text-xs font-semibold">Estado en Siesa</summary>

      {cargando && !estado && <p className="text-xs text-slate-500">Consultando Siesa...</p>}
      {mensaje && <p className="text-xs text-slate-600">{mensaje}</p>}
      {estado && !estado.disponible && <p className="text-xs text-slate-600">{estado.motivo}</p>}

      {estado?.disponible && !estado.vinculado && (
        <div className="space-y-2">
          <p className="text-xs text-slate-600">
            Este embarque no está vinculado con un documento de importación (IMP) de Siesa.
          </p>
          {puedeGestionar && (
            <Button size="sm" variant="outline" disabled={cargando} onClick={buscarCandidatos}>
              Buscar documento en Siesa
            </Button>
          )}
          {candidatos?.map((c) => (
            <div key={c.rowId} className="rounded-md bg-slate-50 p-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">
                  {c.numero}
                  {c.referenciaImportacion && ` · ref. ${c.referenciaImportacion}`} ·{" "}
                  {ETIQUETA_ESTADO[c.estado]}
                </p>
                <Button size="xs" disabled={cargando} onClick={() => vincular(c.rowId)}>
                  Vincular
                </Button>
              </div>
              <p className="text-slate-500">
                Embarque {c.fechaEmbarque ?? "—"} · Arribo {c.fechaArribo ?? "—"} · {c.enComun}{" "}
                ítem(s) en común
              </p>
              {c.lineas.map((l, i) => (
                <p key={i}>
                  {l.referencia ?? l.descripcion} · {formatCantidadPeso(l.cantidadImportada, "KG")}
                  {l.ordenCompra && ` · ${l.ordenCompra}`}
                </p>
              ))}
            </div>
          ))}
        </div>
      )}

      {estado?.disponible && estado.vinculado && !estado.documento && (
        <div className="space-y-2">
          <p className="text-xs text-slate-600">{estado.motivo}</p>
          {puedeGestionar && (
            <Button size="sm" variant="outline" disabled={cargando} onClick={desvincular}>
              Quitar vínculo
            </Button>
          )}
        </div>
      )}

      {estado?.documento && estado.comparacion && (
        <div className="space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">
              {estado.documento.numero}
              {estado.documento.referenciaImportacion &&
                ` · ref. ${estado.documento.referenciaImportacion}`}{" "}
              · {ETIQUETA_ESTADO[estado.documento.estado]}
            </p>
            {puedeGestionar && (
              <Button size="xs" variant="outline" disabled={cargando} onClick={desvincular}>
                Quitar vínculo
              </Button>
            )}
          </div>
          <p className="text-slate-500">
            Embarque {estado.documento.fechaEmbarque ?? "—"} · Arribo{" "}
            {estado.documento.fechaArribo ?? "—"}
          </p>
          {estado.comparacion.alertas.map((a) => (
            <p key={a} className="rounded bg-amber-50 p-1.5 text-amber-800">
              {a}
            </p>
          ))}
          {estado.comparacion.lineas.map((l) => (
            <div key={l.itemRowId} className="space-y-1 border-t border-slate-100 pt-2">
              <p className="font-semibold">{l.descripcion}</p>
              <p>
                Siesa: importada {formatCantidad(l.siesa.importada, unidad(l.itemId))} ·
                nacionalizada {formatCantidad(l.siesa.nacionalizada, unidad(l.itemId))} · entrada{" "}
                {formatCantidad(l.siesa.entrada, unidad(l.itemId))}
              </p>
              {l.ricosoft && (
                <p>
                  RicoSoft: asignada {formatCantidad(l.ricosoft.asignada, unidad(l.itemId))} ·
                  recibida {formatCantidad(l.ricosoft.recibida, unidad(l.itemId))} · conciliada{" "}
                  {formatCantidad(l.ricosoft.conciliada, unidad(l.itemId))}
                </p>
              )}
              {l.diferencias.map((d) => (
                <p key={d} className="text-amber-800">
                  ⚠ {d}
                </p>
              ))}
              {l.sugerencia && puedeRecibir && (
                <Button size="xs" disabled={cargando} onClick={() => aplicar(l)}>
                  Aplicar conciliación de Siesa
                </Button>
              )}
              {l.sugerencia && !puedeRecibir && (
                <p className="text-slate-500">
                  Conciliar requiere el permiso de recibir importaciones.
                </p>
              )}
            </div>
          ))}
        </div>
      )}
      {estado?.documento && puedeLiquidar && <CosteoVsSiesa loteId={lote.id} />}
    </details>
  );
}

interface FilaCosteo {
  clave: string;
  etiqueta: string;
  siesa: number;
  ricosoft: number;
  diferencia: number;
  porcentaje: number | null;
  alerta: boolean;
}

interface RespuestaCosteo {
  disponible: boolean;
  motivo?: string;
  cifUsdSiesa?: number | null;
  conceptosSiesa?: { cptoId: string; descripcion: string | null; costoLocal: number }[];
  comparacion?: {
    estado: "COMPARADO" | "SIN_COSTOS_SIESA" | "SIN_COSTEO_RICOSOFT";
    provisional: boolean;
    filas: FilaCosteo[];
  };
}

const cop = (n: number) =>
  n.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });

/** Costeo del embarque en RicoSoft frente al costo acumulado del IMP en Siesa (solo lectura). */
function CosteoVsSiesa({ loteId }: { loteId: string }) {
  const [datos, setDatos] = useState<RespuestaCosteo | null>(null);
  const [cargando, setCargando] = useState(false);
  const [mensaje, setMensaje] = useState("");

  const cargar = async () => {
    setCargando(true);
    setMensaje("");
    try {
      setDatos((await fetchAuth(`/importaciones/lotes/${loteId}/siesa/costeo`)) as RespuestaCosteo);
    } catch (error) {
      setMensaje(mensajeDe(error, "No se pudo comparar el costeo."));
    } finally {
      setCargando(false);
    }
  };

  return (
    <div className="space-y-2 border-t border-slate-200 p-3 text-xs">
      <div className="flex items-center justify-between">
        <p className="font-semibold">Costeo: RicoSoft vs Siesa</p>
        <Button size="xs" variant="outline" disabled={cargando} onClick={cargar}>
          {datos ? "Actualizar" : "Comparar costeo"}
        </Button>
      </div>
      {mensaje && <p className="text-red-700">{mensaje}</p>}
      {datos && !datos.disponible && <p className="text-amber-800">{datos.motivo}</p>}
      {datos?.comparacion?.estado === "SIN_COSTOS_SIESA" && (
        <p className="text-slate-600">Siesa aún no tiene costos acumulados para este IMP.</p>
      )}
      {datos?.comparacion?.estado === "SIN_COSTEO_RICOSOFT" && (
        <p className="text-slate-600">
          Este embarque todavía no tiene costeo en RicoSoft. Siesa lleva{" "}
          {cop(datos.conceptosSiesa?.reduce((a, c) => a + c.costoLocal, 0) ?? 0)}.
        </p>
      )}
      {datos?.comparacion?.estado === "COMPARADO" && (
        <>
          {datos.comparacion.provisional && (
            <p className="rounded bg-amber-50 p-1.5 text-amber-800">
              El costeo de RicoSoft es provisional: las diferencias pueden cambiar al liquidarlo.
            </p>
          )}
          <table className="w-full">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="py-1">Concepto</th>
                <th className="text-right">Siesa</th>
                <th className="text-right">RicoSoft</th>
                <th className="text-right">Diferencia</th>
              </tr>
            </thead>
            <tbody>
              {datos.comparacion.filas.map((f) => (
                <tr
                  key={f.clave}
                  className={
                    f.alerta ? "bg-amber-50 font-semibold" : f.clave === "total" ? "font-bold" : ""
                  }
                >
                  <td className="py-1 pr-2">{f.etiqueta}</td>
                  <td className="text-right">{cop(f.siesa)}</td>
                  <td className="text-right">{cop(f.ricosoft)}</td>
                  <td className="text-right">
                    {cop(f.diferencia)}
                    {f.porcentaje !== null && ` (${(f.porcentaje * 100).toFixed(1)}%)`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-slate-500">
            No incluye IVA ni diferencia en cambio: Siesa no los acumula como costo del IMP.
            {datos.cifUsdSiesa != null &&
              ` CIF en Siesa: US$ ${datos.cifUsdSiesa.toLocaleString("es-CO")}.`}
          </p>
        </>
      )}
    </div>
  );
}
