import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Link2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  conciliacionApi,
  useExtractos,
  useMovimientosExtracto,
  type ExtractoConciliacion,
  type MovimientoExtracto,
} from "@/hooks/use-conciliacion-extractos";
import {
  INFO_REVISION,
  infoClasificacion,
  textoCruce,
  type RevisionAbono,
} from "@/lib/conciliacion-cartera";
import { money } from "@/lib/data";
import { cn } from "@/lib/utils";
import { DialogoRelacionar } from "./dialogo-relacionar";
import { ENCABEZADO, formatFecha, formatFechaHora, formatTamano } from "./utilidades";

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

type AccionVerificar = { mov: MovimientoExtracto; tipo: "abono" | "debito" };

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

  const [clasificacion, setClasificacion] = useState("TODAS");
  const [revision, setRevision] = useState("TODAS");
  const [cruce, setCruce] = useState("TODOS");
  const [search, setSearch] = useState("");
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const movs = useMovimientosExtracto(seleccionado);
  const [relacionando, setRelacionando] = useState<MovimientoExtracto | null>(null);
  const [verificando, setVerificando] = useState<AccionVerificar | null>(null);
  const [procesando, setProcesando] = useState(false);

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

  const confirmarVerificacion = async () => {
    if (!verificando) return;
    setProcesando(true);
    try {
      if (verificando.tipo === "abono") {
        await conciliacionApi.verificarAbono(verificando.mov.id);
        toast.success("Movimiento verificado como abono. Ya puedes relacionarlo con facturas.");
      } else {
        await conciliacionApi.clasificarDebito(verificando.mov.id);
        toast.success("Movimiento clasificado como débito.");
      }
      setVerificando(null);
      await recargarTodo();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No fue posible actualizar el movimiento.");
      setVerificando(null);
      await recargarTodo();
    } finally {
      setProcesando(false);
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
        <p role="alert" className="border-b border-slate-200 px-4 py-2 text-xs text-red-700">
          {errorLista}
        </p>
      )}

      <Table>
        <TableHeader className="bg-slate-100/80">
          <TableRow className="hover:bg-slate-100/80">
            <TableHead className={ENCABEZADO}>Extracto</TableHead>
            <TableHead className={ENCABEZADO}>Periodo</TableHead>
            <TableHead className={cn(ENCABEZADO, "text-right")}>Abonos</TableHead>
            <TableHead className={cn(ENCABEZADO, "text-right")}>Débitos</TableHead>
            <TableHead className={cn(ENCABEZADO, "text-right")}>Sin clasificar</TableHead>
            <TableHead className={ENCABEZADO}>Cargado</TableHead>
            <TableHead className={ENCABEZADO} />
          </TableRow>
        </TableHeader>
        <TableBody className="text-slate-800 font-medium">
          {extractos.map((e) => {
            const activo = e.id === seleccionado;
            return (
              <TableRow
                key={e.id}
                className={cn("cursor-pointer", activo && "bg-slate-50")}
                onClick={() => setSeleccionado(e.id)}
                aria-selected={activo}
              >
                <TableCell className="px-4 py-3">
                  <p className="text-xs font-bold text-slate-900">
                    {e.banco}
                    {e.cuenta && (
                      <span className="ml-1 font-mono font-normal text-slate-500">{e.cuenta}</span>
                    )}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {e.archivoNombre} · {e.paginas} pág. · {formatTamano(e.archivoTamano)}
                  </p>
                </TableCell>
                <TableCell className="px-4 py-3 font-mono text-xs text-slate-600">
                  {formatFecha(e.periodoDesde)} – {formatFecha(e.periodoHasta)}
                </TableCell>
                <TableCell className="num px-4 py-3 text-right text-xs">
                  <span className="font-bold text-slate-900">{money(e.cuadre.abonos.valor)}</span>
                  <span className="block text-[10px] text-slate-400">
                    {e.cuadre.abonos.cantidad} mov.
                  </span>
                </TableCell>
                <TableCell className="num px-4 py-3 text-right text-xs text-slate-500">
                  {e.cuadre.debitos.cantidad} mov.
                </TableCell>
                <TableCell className="px-4 py-3 text-right text-xs">
                  {e.cuadre.noClasificables.cantidad > 0 ? (
                    <EstadoBadge
                      estado={`${e.cuadre.noClasificables.cantidad} por verificar`}
                      tono="warning"
                    />
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </TableCell>
                <TableCell className="px-4 py-3 text-[11px] text-slate-500">
                  {formatFechaHora(e.createdAt)}
                  {e.cargadoPorNombre && <span className="block">{e.cargadoPorNombre}</span>}
                </TableCell>
                <TableCell className="px-4 py-3 text-right">
                  <Button
                    size="xs"
                    variant="ghost"
                    className="h-7 gap-1 text-[11px]"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      conciliacionApi
                        .abrirPdf(e.id)
                        .catch((err: unknown) =>
                          toast.error(
                            err instanceof Error ? err.message : "No se pudo abrir el PDF.",
                          ),
                        );
                    }}
                  >
                    <ExternalLink className="h-3 w-3" aria-hidden="true" /> PDF
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      {extracto && (
        <div className="border-t border-slate-200">
          <div className="space-y-1 bg-slate-50/80 px-4 py-3 text-xs">
            <p className="font-bold text-slate-900">
              Movimientos de {extracto.banco} — {extracto.archivoNombre}
            </p>
            <p className="text-slate-600">
              {extracto.cuadre.total.cantidad} movimientos leídos: {extracto.cuadre.abonos.cantidad}{" "}
              abonos ({money(extracto.cuadre.abonos.valor)}), {extracto.cuadre.debitos.cantidad}{" "}
              débitos ({money(extracto.cuadre.debitos.valor)}) y{" "}
              {extracto.cuadre.noClasificables.cantidad} sin clasificar (
              {money(extracto.cuadre.noClasificables.valor)}). Cada movimiento cuenta una sola vez y
              los importes se comparan en valor absoluto.
            </p>
            {(extracto.cuadre.noClasificables.cantidad > 0 ||
              extracto.lineasNoInterpretadas > 0) && (
              <p
                className="flex items-start gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-800"
                role="status"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  <strong>Cuadre con pendientes.</strong>{" "}
                  {extracto.cuadre.noClasificables.cantidad > 0 &&
                    `${extracto.cuadre.noClasificables.cantidad} movimiento(s) sin clasificar no reciben sugerencias ni se pueden aplicar hasta que los verifiques. `}
                  {extracto.lineasNoInterpretadas > 0 &&
                    `${extracto.lineasNoInterpretadas} línea(s) con fecha no se pudieron interpretar: compáralas con el PDF. `}
                  Los demás abonos se pueden relacionar mientras tanto.
                </span>
              </p>
            )}
            <p className="text-[10px] text-slate-400">
              El cuadre no se compara con los totales impresos por el banco: contrasta con el PDF.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-y border-slate-200 bg-slate-50/60 px-4 py-2">
            <Select value={clasificacion} onValueChange={setClasificacion}>
              <SelectTrigger className="h-8 w-40 text-xs bg-white" aria-label="Clasificación">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="TODAS" className="text-xs">
                  Todos los movimientos
                </SelectItem>
                <SelectItem value="ABONO_CIERTO" className="text-xs">
                  Abonos
                </SelectItem>
                <SelectItem value="NO_CLASIFICABLE" className="text-xs">
                  Sin clasificar
                </SelectItem>
                <SelectItem value="DEBITO" className="text-xs">
                  Débitos
                </SelectItem>
              </SelectContent>
            </Select>
            <Select value={revision} onValueChange={setRevision}>
              <SelectTrigger className="h-8 w-36 text-xs bg-white" aria-label="Estado de revisión">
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
              <SelectTrigger className="h-8 w-40 text-xs bg-white" aria-label="Sugerencia">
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
            <Input
              placeholder="Buscar en la descripción..."
              value={search}
              onChange={(e) => buscar(e.target.value)}
              className="h-8 w-full max-w-xs bg-white text-xs border-slate-300"
              aria-label="Buscar en la descripción del movimiento"
            />
          </div>

          {movs.error && (
            <p role="alert" className="px-4 py-2 text-xs text-red-700">
              {movs.error}
            </p>
          )}

          <Table>
            <TableHeader className="bg-slate-100/80">
              <TableRow className="hover:bg-slate-100/80">
                <TableHead className={ENCABEZADO}>Fecha</TableHead>
                <TableHead className={ENCABEZADO}>Descripción</TableHead>
                <TableHead className={cn(ENCABEZADO, "text-right")}>Valor</TableHead>
                <TableHead className={ENCABEZADO}>Clasificación</TableHead>
                <TableHead className={ENCABEZADO}>Revisión</TableHead>
                <TableHead className={ENCABEZADO}>Sugerencia</TableHead>
                <TableHead className={ENCABEZADO} />
              </TableRow>
            </TableHeader>
            <TableBody className="text-slate-800 font-medium">
              {movs.items.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={7} className="p-0">
                    <div className="py-10 text-center text-xs text-slate-500">
                      {movs.loading
                        ? "Cargando movimientos..."
                        : "No hay movimientos con este filtro."}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                movs.items.map((m) => {
                  const info = infoClasificacion(m.clasificacion);
                  const esAbono = m.clasificacion === "ABONO_CIERTO";
                  const sinClasificar = m.clasificacion === "NO_CLASIFICABLE";
                  return (
                    <TableRow key={m.id} className={cn(sinClasificar && "bg-amber-50/40")}>
                      <TableCell className="px-4 py-3 font-mono text-xs text-slate-500">
                        {formatFecha(m.fecha)}
                        <span className="block text-[10px] text-slate-400">pág. {m.paginaPdf}</span>
                      </TableCell>
                      <TableCell className="max-w-sm px-4 py-3 text-xs">
                        <p className="break-words">{m.descripcion || "(sin descripción)"}</p>
                        {m.posibleDuplicado && (
                          <span className="mt-0.5 inline-block rounded border border-amber-300 bg-amber-50 px-1 text-[10px] text-amber-800">
                            Posible duplicado de otro extracto
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="num px-4 py-3 text-right text-xs font-bold text-slate-900">
                        {money(m.valorAbs)}
                        {esAbono && m.valorAplicado > 0 && (
                          <span className="block text-[10px] font-normal text-slate-500">
                            pendiente {money(m.valorPendiente)}
                          </span>
                        )}
                      </TableCell>
                      <TableCell
                        className="px-4 py-3"
                        title={`${info.descripcion} (${m.motivoClasificacion})`}
                      >
                        <EstadoBadge estado={info.etiqueta} tono={info.tono} />
                        {m.verificadoPorNombre && (
                          <span className="mt-0.5 block text-[10px] text-slate-400">
                            Verificado por {m.verificadoPorNombre}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="px-4 py-3">
                        {m.revision ? (
                          <EstadoBadge
                            estado={INFO_REVISION[m.revision as RevisionAbono].etiqueta}
                            tono={INFO_REVISION[m.revision as RevisionAbono].tono}
                          />
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </TableCell>
                      <TableCell className="px-4 py-3 text-[11px] text-slate-600">
                        {textoCruce(m.cruce)}
                      </TableCell>
                      <TableCell className="px-4 py-3 text-right">
                        {puedeConciliar && esAbono && m.valorPendiente > 0 && (
                          <Button
                            size="xs"
                            className="h-7 gap-1 text-[11px] font-bold"
                            onClick={() => setRelacionando(m)}
                          >
                            <Link2 className="h-3 w-3" aria-hidden="true" /> Relacionar
                          </Button>
                        )}
                        {puedeConciliar && sinClasificar && (
                          <span className="flex justify-end gap-1.5">
                            <Button
                              size="xs"
                              variant="outline"
                              className="h-7 text-[11px] font-bold"
                              onClick={() => setVerificando({ mov: m, tipo: "abono" })}
                            >
                              Es abono
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              className="h-7 text-[11px]"
                              onClick={() => setVerificando({ mov: m, tipo: "debito" })}
                            >
                              Es débito
                            </Button>
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>

          {movs.total > 0 && (
            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/80 px-4 py-3">
              <p className="text-[11px] font-semibold text-slate-500">
                {movs.items.length} de {movs.total} movimientos — página {movs.page} de{" "}
                {movs.totalPages}
                {movs.truncado && " (se muestran los primeros 3000 del extracto)"}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  size="xs"
                  variant="outline"
                  disabled={movs.page <= 1 || movs.loading}
                  onClick={() => refrescarMovs(filtros({ page: movs.page - 1 }))}
                  className="h-7 gap-1 text-[11px] font-bold"
                >
                  <ChevronLeft className="h-3 w-3" /> Anterior
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={movs.page >= movs.totalPages || movs.loading}
                  onClick={() => refrescarMovs(filtros({ page: movs.page + 1 }))}
                  className="h-7 gap-1 text-[11px] font-bold"
                >
                  Siguiente <ChevronRight className="h-3 w-3" />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      <DialogoRelacionar
        movimiento={relacionando}
        onCerrar={() => setRelacionando(null)}
        onConfirmado={recargarTodo}
      />

      <AlertDialog
        open={!!verificando}
        onOpenChange={(o) => !o && !procesando && setVerificando(null)}
      >
        <AlertDialogContent className="bg-white border-slate-200">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-slate-900">
              {verificando?.tipo === "abono" ? "Verificar como abono" : "Clasificar como débito"}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs">
              {verificando && (
                <>
                  «{verificando.mov.descripcion || "sin descripción"}» por{" "}
                  <strong>{money(verificando.mov.valorAbs)}</strong> (pág.{" "}
                  {verificando.mov.paginaPdf}).{" "}
                  {verificando.tipo === "abono"
                    ? "Confirma contra el PDF que es un ingreso. Después podrás relacionarlo con facturas. Quedará registrado quién lo verificó."
                    : "Confirma contra el PDF que es una salida. Dejará de ser candidato a abono. No es un descarte: seguirá contando en el cuadre."}
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={procesando}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={procesando}
              onClick={(e) => {
                e.preventDefault();
                void confirmarVerificacion();
              }}
            >
              {verificando?.tipo === "abono" ? "Sí, es un abono" : "Sí, es un débito"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
