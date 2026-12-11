import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ExternalLink,
  FileText,
  HelpCircle,
  ListChecks,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";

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
import {
  conciliacionApi,
  useExtractos,
  useMovimientosExtracto,
  type ExtractoConciliacion,
  type MovimientoExtracto,
} from "@/hooks/use-conciliacion-extractos";
import { Paginacion } from "../piezas-cartera";
import { DialogoMotivo } from "./dialogo-motivo";
import { DialogoRelacionar } from "./dialogo-relacionar";
import { FilaMovimiento, Resumen, TarjetaExtracto } from "./piezas-extracto";
import { formatFecha, formatFechaHora, formatTamano } from "./utilidades";

interface Props {
  puedeConciliar: boolean;
  /** Extracto a abrir (p. ej. el recién cargado). */
  extractoAbierto: string | null;
  /** Cambia cuando se carga otro extracto: obliga a recargar la lista. */
  versionLista: number;
  onSubir: () => void;
  /** Tras cualquier cambio que afecte saldos o contadores. */
  onCambio: () => void;
}

export function VistaExtractos({
  puedeConciliar,
  extractoAbierto,
  versionLista,
  onSubir,
  onCambio,
}: Props) {
  const {
    items: extractos,
    loading: cargandoLista,
    error: errorLista,
    refresh: recargarLista,
  } = useExtractos();
  const [seleccionado, setSeleccionado] = useState<string | null>(extractoAbierto);

  const [clasificacion, setClasificacion] = useState("SIN_DEBITOS");
  const [revision, setRevision] = useState("TODAS");
  const [cruce, setCruce] = useState("TODOS");
  const [search, setSearch] = useState("");
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const movs = useMovimientosExtracto(seleccionado);
  const [relacionando, setRelacionando] = useState<MovimientoExtracto | null>(null);
  const [procesando, setProcesando] = useState(false);
  const [eliminando, setEliminando] = useState<ExtractoConciliacion | null>(null);

  // Recarga la lista cuando se sube un extracto, y abre el nuevo.
  useEffect(() => {
    if (versionLista > 0) recargarLista();
  }, [versionLista, recargarLista]);
  useEffect(() => {
    if (extractoAbierto) setSeleccionado(extractoAbierto);
  }, [extractoAbierto]);

  const filtros = useCallback(
    (extra: { page?: number; search?: string } = {}) => ({
      clasificacion: clasificacion === "TODAS" ? undefined : clasificacion,
      revision: revision === "TODAS" ? undefined : revision,
      cruce: cruce === "TODOS" ? undefined : cruce,
      search: (extra.search ?? search) || undefined,
      page: extra.page ?? 1,
    }),
    [clasificacion, revision, cruce, search],
  );

  // Carga los movimientos al elegir un extracto o cambiar un filtro.
  const { refresh: refrescarMovs } = movs;
  useEffect(() => {
    if (seleccionado) refrescarMovs(filtros());
    // `search` se aplica con retardo desde su propio manejador.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seleccionado, clasificacion, revision, cruce, refrescarMovs]);

  const buscar = (valor: string) => {
    setSearch(valor);
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => refrescarMovs(filtros({ search: valor })), 300);
  };

  const recargarTodo = async () => {
    await Promise.all([recargarLista(), refrescarMovs(filtros({ page: movs.page }))]);
    onCambio();
  };

  // Un movimiento sin clasificar se verifica como abono (queda registrado quién lo hizo)
  // y se abre directo la relación con facturas, sin pedir otra confirmación.
  const relacionarSinClasificar = async (mov: MovimientoExtracto) => {
    setProcesando(true);
    try {
      await conciliacionApi.verificarAbono(mov.id);
      setRelacionando({
        ...mov,
        clasificacion: "ABONO_CIERTO",
        valorAplicado: 0,
        valorPendiente: mov.valorAbs,
      });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No fue posible actualizar el movimiento.");
    } finally {
      setProcesando(false);
      await recargarTodo();
    }
  };

  const confirmarEliminacion = async (motivo: string) => {
    if (!eliminando) return;
    try {
      await conciliacionApi.eliminarExtracto(eliminando.id, motivo);
      toast.success("Extracto eliminado. Quedó registrado en la auditoría.");
      if (seleccionado === eliminando.id) setSeleccionado(null);
      setEliminando(null);
      await recargarLista();
      onCambio();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No fue posible eliminar.");
      setEliminando(null);
      await recargarLista();
      if (seleccionado) await refrescarMovs(filtros({ page: movs.page }));
    }
  };

  const extracto: ExtractoConciliacion | undefined = extractos.find((e) => e.id === seleccionado);

  if (!cargandoLista && extractos.length === 0 && !errorLista) {
    return (
      <EmptyState
        icon={FileText}
        title="Aún no hay extractos cargados"
        description="Sube el extracto del banco en PDF. Se leen solo los abonos; tú relacionas cada uno con las facturas."
        action={
          puedeConciliar ? (
            <Button size="sm" className="gap-2" onClick={onSubir}>
              <Upload className="h-4 w-4" aria-hidden="true" /> Subir extracto PDF
            </Button>
          ) : undefined
        }
      />
    );
  }

  return (
    <div>
      {errorLista && (
        <p
          role="alert"
          className="border-b border-slate-200 px-4 py-2 text-xs text-estado-danger-fg"
        >
          {errorLista}
        </p>
      )}

      <ul className="flex gap-3 overflow-x-auto border-b border-slate-200 bg-slate-50/60 p-4">
        {extractos.map((e) => (
          <li key={e.id} className="shrink-0">
            <TarjetaExtracto
              extracto={e}
              activo={e.id === seleccionado}
              onElegir={() => setSeleccionado(e.id)}
            />
          </li>
        ))}
        {puedeConciliar && (
          <li className="shrink-0">
            <button
              type="button"
              onClick={onSubir}
              className="flex h-full min-h-20 w-40 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-slate-300 text-xs font-semibold text-slate-600 transition-colors hover:border-slate-500 hover:bg-white focus-visible:outline-2 focus-visible:outline-blue-800"
            >
              <Upload className="h-4 w-4" aria-hidden="true" /> Subir extracto
            </button>
          </li>
        )}
      </ul>

      {!extracto && extractos.length > 0 && (
        <p className="px-4 py-10 text-center text-xs text-slate-500">
          Elige un extracto para ver sus movimientos.
        </p>
      )}

      {extracto && (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
            <div>
              <h3 className="text-base font-bold capitalize text-slate-900">
                {extracto.banco}
                {extracto.cuenta && (
                  <span className="ml-2 font-mono text-xs font-normal text-slate-500">
                    {extracto.cuenta}
                  </span>
                )}
              </h3>
              <p className="text-xs text-slate-500">
                {formatFecha(extracto.periodoDesde)} – {formatFecha(extracto.periodoHasta)} ·{" "}
                {extracto.archivoNombre} · {extracto.paginas} pág. ·{" "}
                {formatTamano(extracto.archivoTamano)} · cargado{" "}
                {formatFechaHora(extracto.createdAt)}
                {extracto.cargadoPorNombre && ` por ${extracto.cargadoPorNombre}`}
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                className="h-9 gap-1.5 text-xs"
                onClick={() => {
                  conciliacionApi
                    .abrirPdf(extracto.id)
                    .catch((err: unknown) =>
                      toast.error(err instanceof Error ? err.message : "No se pudo abrir el PDF."),
                    );
                }}
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> Ver PDF
              </Button>
              {puedeConciliar && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-9 gap-1.5 text-xs text-estado-danger-fg hover:text-red-800"
                  onClick={() => setEliminando(extracto)}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Eliminar
                </Button>
              )}
            </div>
          </div>

          <div className="grid gap-3 p-4 sm:grid-cols-3" role="group" aria-label="Clasificación">
            <Resumen
              icono={ListChecks}
              titulo="Entradas"
              cantidad={extracto.cuadre.abonos.cantidad + extracto.cuadre.noClasificables.cantidad}
              valor={extracto.cuadre.abonos.valor + extracto.cuadre.noClasificables.valor}
              activo={clasificacion === "SIN_DEBITOS"}
              onClick={() => setClasificacion("SIN_DEBITOS")}
            />
            <Resumen
              icono={ArrowDownLeft}
              titulo="Pagos recibidos"
              cantidad={extracto.cuadre.abonos.cantidad}
              valor={extracto.cuadre.abonos.valor}
              tono="text-estado-success-fg"
              activo={clasificacion === "ABONO_CIERTO"}
              onClick={() => setClasificacion("ABONO_CIERTO")}
            />
            <Resumen
              icono={HelpCircle}
              titulo="Por confirmar"
              cantidad={extracto.cuadre.noClasificables.cantidad}
              valor={extracto.cuadre.noClasificables.valor}
              tono="text-estado-warning-fg"
              activo={clasificacion === "NO_CLASIFICABLE"}
              onClick={() => setClasificacion("NO_CLASIFICABLE")}
            />
          </div>

          {extracto.lineasNoInterpretadas > 0 && (
            <p
              className="mx-4 mb-3 flex items-start gap-2 rounded-lg border border-estado-warning-border bg-estado-warning-bg px-3 py-2 text-xs text-estado-warning-fg"
              role="status"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {extracto.lineasNoInterpretadas} línea(s) con fecha no se pudieron leer: compáralas
              con el PDF.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 border-y border-slate-200 bg-slate-50/60 px-4 py-2">
            <div className="relative w-full max-w-xs">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <Input
                placeholder="Buscar cliente, NIT o referencia"
                value={search}
                onChange={(e) => buscar(e.target.value)}
                className="h-9 border-slate-300 bg-white pl-8 text-xs"
                aria-label="Buscar en la descripción del movimiento"
              />
            </div>
            <Select value={revision} onValueChange={setRevision}>
              <SelectTrigger className="h-9 w-40 bg-white text-xs" aria-label="Estado de revisión">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="TODAS" className="text-xs">
                  Toda revisión
                </SelectItem>
                <SelectItem value="POR_REVISAR" className="text-xs">
                  Por revisar
                </SelectItem>
                <SelectItem value="PARCIAL" className="text-xs">
                  Parcial
                </SelectItem>
                <SelectItem value="APLICADO" className="text-xs">
                  Aplicado
                </SelectItem>
              </SelectContent>
            </Select>
            <Select value={cruce} onValueChange={setCruce}>
              <SelectTrigger className="h-9 w-40 bg-white text-xs" aria-label="Sugerencia">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="TODOS" className="text-xs">
                  Toda sugerencia
                </SelectItem>
                <SelectItem value="CON_SUGERENCIA" className="text-xs">
                  Con sugerencia
                </SelectItem>
                <SelectItem value="SIN_SUGERENCIA" className="text-xs">
                  Sin sugerencia
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          {movs.error && (
            <p role="alert" className="px-4 py-2 text-xs text-estado-danger-fg">
              {movs.error}
            </p>
          )}

          {movs.items.length === 0 ? (
            <p className="py-12 text-center text-xs text-slate-500">
              {movs.loading ? "Cargando movimientos..." : "No hay movimientos con este filtro."}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100" aria-busy={movs.loading}>
              {movs.items.map((m) => (
                <FilaMovimiento
                  key={m.id}
                  movimiento={m}
                  puedeConciliar={puedeConciliar}
                  procesando={procesando}
                  onRelacionar={() =>
                    m.clasificacion === "NO_CLASIFICABLE"
                      ? void relacionarSinClasificar(m)
                      : setRelacionando(m)
                  }
                />
              ))}
            </ul>
          )}

          {movs.total > 0 && (
            <Paginacion
              texto={`${movs.items.length} de ${movs.total} movimientos${movs.truncado ? " (se muestran los primeros 3000 del extracto)" : ""}`}
              page={movs.page}
              totalPages={movs.totalPages}
              loading={movs.loading}
              onPagina={(p) => void refrescarMovs(filtros({ page: p }))}
            />
          )}
          <p className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-500">
            Los totales no se comparan con los impresos por el banco: contrástalos con el PDF.
          </p>
        </div>
      )}

      <DialogoRelacionar
        movimiento={relacionando}
        onCerrar={() => setRelacionando(null)}
        onConfirmado={recargarTodo}
      />

      <DialogoMotivo
        abierto={!!eliminando}
        titulo="Eliminar extracto"
        descripcion={
          eliminando
            ? `Se elimina «${eliminando.archivoNombre}» con todos sus movimientos y el PDF guardado. Es DEFINITIVO, pero queda un registro en la auditoría. No se puede si algún movimiento tiene aplicaciones: elimínalas primero (solo las que nunca se marcaron en SIESA).`
            : ""
        }
        etiqueta="Motivo (queda en la auditoría)"
        confirmar="Eliminar definitivamente"
        minimo={5}
        destructivo
        onCancelar={() => setEliminando(null)}
        onConfirmar={confirmarEliminacion}
      />
    </div>
  );
}
