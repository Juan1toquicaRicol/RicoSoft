import { Fragment, useMemo, useState } from "react";
import { Calendar, CheckCircle2, Plus, XCircle } from "lucide-react";
import { toast } from "sonner";

import { EstadoBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FilaGrupo, OPCION_SIN_AGRUPAR } from "@/components/ui/selector-agrupacion";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { agruparFilas } from "@/lib/agrupar";
import type { Empleado, Permiso } from "@/lib/data";
import { formatearFechaDia, hoyLocalISO } from "@/lib/fecha-local";
import {
  TIPOS_PERMISO,
  buscarPorColaborador,
  colaboradoresVigentes,
  diasEntreFechas,
} from "@/lib/gestion-humana-listas";
import {
  AVISO_PERMISO_COLABORADOR_NO_VIGENTE,
  puedeAprobarPermiso,
} from "@/lib/gestion-humana-permisos";
import { CABECERA_TABLA, FilaSinResultados, SeccionLista } from "./seccion-lista";

const COLUMNAS = 6;

export interface NuevoPermiso {
  empleadoId: string;
  tipoPermiso: string;
  fechaInicio: string;
  fechaFin: string;
  dias: number;
  observaciones: string;
}

const formularioInicial = (): NuevoPermiso => {
  const hoy = hoyLocalISO();
  return {
    empleadoId: "",
    tipoPermiso: TIPOS_PERMISO[0],
    fechaInicio: hoy,
    fechaFin: hoy,
    dias: 1,
    observaciones: "",
  };
};

function claveAgrupacion(criterio: string): ((p: Permiso) => string) | null {
  if (criterio === "tipo") return (p) => p.tipoPermiso;
  if (criterio === "estado") return (p) => p.estado;
  return null;
}

/** Solicitudes de permisos y vacaciones: listado, aprobación y nueva solicitud. */
export function PermisosLaboralesPanel({
  permisos,
  empleados,
  cargando,
  error,
  onReintentar,
  puedeCrear,
  puedeAprobar,
  onCrear,
  onCambiarEstado,
}: {
  permisos: Permiso[];
  empleados: Empleado[];
  cargando: boolean;
  error: string;
  onReintentar: () => void;
  puedeCrear: boolean;
  puedeAprobar: boolean;
  onCrear: (datos: NuevoPermiso) => Promise<void>;
  onCambiarEstado: (id: string, estado: "Aprobado" | "Rechazado") => Promise<void>;
}) {
  const [busqueda, setBusqueda] = useState("");
  const [agrupacion, setAgrupacion] = useState(OPCION_SIN_AGRUPAR.value);
  const [accionId, setAccionId] = useState<string | null>(null);
  const [dialogoAbierto, setDialogoAbierto] = useState(false);
  const [form, setForm] = useState<NuevoPermiso>(formularioInicial);
  const [guardando, setGuardando] = useState(false);

  const visibles = useMemo(
    () => buscarPorColaborador(permisos, busqueda, (p) => [p.tipoPermiso, p.observaciones]),
    [permisos, busqueda],
  );
  const grupos = useMemo(
    () => agruparFilas(visibles, claveAgrupacion(agrupacion)),
    [visibles, agrupacion],
  );
  const vigentes = useMemo(() => colaboradoresVigentes(empleados), [empleados]);
  const diasRango = diasEntreFechas(form.fechaInicio, form.fechaFin);

  const abrirDialogo = () => {
    setForm(formularioInicial());
    setDialogoAbierto(true);
  };

  /** Al mover las fechas los días siguen al rango; se pueden bajar (p. ej. solo hábiles). */
  const cambiarFecha = (campo: "fechaInicio" | "fechaFin", valor: string) => {
    setForm((f) => {
      const siguiente = { ...f, [campo]: valor };
      const rango = diasEntreFechas(siguiente.fechaInicio, siguiente.fechaFin);
      return { ...siguiente, dias: rango > 0 ? rango : f.dias };
    });
  };

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.empleadoId) {
      toast.error("Selecciona el colaborador.");
      return;
    }
    if (diasRango === 0) {
      toast.error("La fecha de fin no puede ser anterior a la de inicio.");
      return;
    }
    if (!Number.isInteger(form.dias) || form.dias < 1 || form.dias > diasRango) {
      toast.error(`Los días deben estar entre 1 y ${diasRango}.`);
      return;
    }
    setGuardando(true);
    try {
      await onCrear(form);
      toast.success("Solicitud de permiso registrada.");
      setDialogoAbierto(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error al registrar el permiso.");
    } finally {
      setGuardando(false);
    }
  };

  const cambiarEstado = async (p: Permiso, estado: "Aprobado" | "Rechazado") => {
    setAccionId(p.id);
    try {
      await onCambiarEstado(p.id, estado);
      toast.success(`Permiso de ${p.nombreEmpleado} ${estado.toLowerCase()}.`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No se pudo actualizar el permiso.");
    } finally {
      setAccionId(null);
    }
  };

  const botonNuevo = puedeCrear ? (
    <Button onClick={abrirDialogo} size="sm" className="gap-2">
      <Plus className="h-4 w-4" /> Solicitar permiso
    </Button>
  ) : undefined;

  return (
    <>
      <SeccionLista
        titulo="Permisos y vacaciones"
        descripcion="Ausencias, licencias y vacaciones del personal, con su aprobación."
        busqueda={busqueda}
        onBusqueda={setBusqueda}
        placeholderBusqueda="Buscar por colaborador, tipo u observación"
        agrupacion={agrupacion}
        onAgrupacion={setAgrupacion}
        opcionesAgrupacion={[
          OPCION_SIN_AGRUPAR,
          { value: "tipo", label: "Tipo de permiso" },
          { value: "estado", label: "Estado" },
        ]}
        accion={botonNuevo}
      >
        <Table>
          <TableHeader className="bg-slate-100/80">
            <TableRow className="hover:bg-slate-100/80">
              <TableHead className={CABECERA_TABLA}>Colaborador</TableHead>
              <TableHead className={CABECERA_TABLA}>Tipo</TableHead>
              <TableHead className={CABECERA_TABLA}>Periodo</TableHead>
              <TableHead className={CABECERA_TABLA}>Observaciones</TableHead>
              <TableHead className={CABECERA_TABLA}>Estado</TableHead>
              <TableHead className={`${CABECERA_TABLA} text-right`}>
                <span className="sr-only">Acciones</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="text-slate-800">
            {visibles.length === 0 ? (
              <FilaSinResultados
                colSpan={COLUMNAS}
                cargando={cargando}
                error={error}
                onReintentar={onReintentar}
                hayBusqueda={busqueda.trim() !== ""}
                vacio={
                  <EmptyState
                    icon={Calendar}
                    title="No hay solicitudes de permiso"
                    description={puedeCrear ? "Registra la primera solicitud." : undefined}
                    action={botonNuevo}
                  />
                }
              />
            ) : (
              grupos.map((grupo) => (
                <Fragment key={grupo.clave || "sin-grupo"}>
                  {grupo.clave && (
                    <FilaGrupo
                      clave={grupo.clave}
                      cantidad={grupo.filas.length}
                      colSpan={COLUMNAS}
                    />
                  )}
                  {grupo.filas.map((p) => {
                    const ocupado = accionId === p.id;
                    const aprobable = puedeAprobarPermiso(p);
                    return (
                      <TableRow key={p.id}>
                        <TableCell className="px-4 py-3 font-bold text-slate-900">
                          {p.nombreEmpleado}
                        </TableCell>
                        <TableCell className="px-4 py-3 text-xs font-semibold">
                          {p.tipoPermiso}
                        </TableCell>
                        <TableCell className="px-4 py-3 text-xs whitespace-nowrap">
                          <p>
                            {formatearFechaDia(p.fechaInicio)} – {formatearFechaDia(p.fechaFin)}
                          </p>
                          <p className="text-slate-500">
                            {p.dias} {p.dias === 1 ? "día" : "días"}
                          </p>
                        </TableCell>
                        <TableCell
                          className="max-w-[260px] truncate px-4 py-3 text-xs text-slate-500"
                          title={p.observaciones || undefined}
                        >
                          {p.observaciones || "—"}
                        </TableCell>
                        <TableCell className="px-4 py-3">
                          <EstadoBadge estado={p.estado} />
                        </TableCell>
                        <TableCell className="px-4 py-3 text-right">
                          {p.estado === "Pendiente" && puedeAprobar && (
                            <div className="flex flex-col items-end gap-1">
                              <div className="flex justify-end gap-1.5">
                                {/* D-04: deshabilitado (no oculto) si el colaborador ya no está
                                    vigente; el span lleva el tooltip porque un botón
                                    deshabilitado no recibe el puntero. */}
                                <span
                                  title={
                                    aprobable ? undefined : AVISO_PERMISO_COLABORADOR_NO_VIGENTE
                                  }
                                >
                                  <Button
                                    size="xs"
                                    variant="success"
                                    disabled={ocupado || !aprobable}
                                    onClick={() => cambiarEstado(p, "Aprobado")}
                                    className="h-7 gap-1 text-xs"
                                  >
                                    <CheckCircle2 className="h-3 w-3" /> Aprobar
                                  </Button>
                                </span>
                                <Button
                                  size="xs"
                                  variant="destructive"
                                  disabled={ocupado}
                                  onClick={() => cambiarEstado(p, "Rechazado")}
                                  className="h-7 gap-1 text-xs"
                                >
                                  <XCircle className="h-3 w-3" /> Rechazar
                                </Button>
                              </div>
                              {!aprobable && (
                                <span className="text-xs text-slate-500">
                                  {AVISO_PERMISO_COLABORADOR_NO_VIGENTE}
                                </span>
                              )}
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </Fragment>
              ))
            )}
          </TableBody>
        </Table>
      </SeccionLista>

      <Dialog open={dialogoAbierto} onOpenChange={(o) => !guardando && setDialogoAbierto(o)}>
        <DialogContent className="border-slate-200 bg-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-bold text-slate-900">Solicitar permiso</DialogTitle>
            <DialogDescription>Solo aparecen los colaboradores vigentes.</DialogDescription>
          </DialogHeader>
          <form onSubmit={guardar} className="space-y-4">
            <div className="space-y-1">
              <Label htmlFor="permiso-colaborador" className="text-xs font-semibold text-slate-700">
                Colaborador *
              </Label>
              <Select
                value={form.empleadoId}
                onValueChange={(v) => setForm({ ...form, empleadoId: v })}
              >
                <SelectTrigger id="permiso-colaborador" className="h-9 bg-white text-xs">
                  <SelectValue placeholder="Selecciona el colaborador" />
                </SelectTrigger>
                <SelectContent className="border-slate-200 bg-white">
                  {vigentes.map((e) => (
                    <SelectItem key={e.id} value={e.id} className="text-xs">
                      {e.nombres} {e.apellidos} ({e.empresaId})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="permiso-tipo" className="text-xs font-semibold text-slate-700">
                Tipo de permiso
              </Label>
              <Select
                value={form.tipoPermiso}
                onValueChange={(v) => setForm({ ...form, tipoPermiso: v })}
              >
                <SelectTrigger id="permiso-tipo" className="h-9 bg-white text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-slate-200 bg-white">
                  {TIPOS_PERMISO.map((t) => (
                    <SelectItem key={t} value={t} className="text-xs">
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="permiso-inicio" className="text-xs font-semibold text-slate-700">
                  Desde
                </Label>
                <Input
                  type="date"
                  id="permiso-inicio"
                  required
                  value={form.fechaInicio}
                  onChange={(e) => cambiarFecha("fechaInicio", e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="permiso-fin" className="text-xs font-semibold text-slate-700">
                  Hasta
                </Label>
                <Input
                  type="date"
                  id="permiso-fin"
                  required
                  min={form.fechaInicio}
                  value={form.fechaFin}
                  onChange={(e) => cambiarFecha("fechaFin", e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="permiso-dias" className="text-xs font-semibold text-slate-700">
                Días solicitados
              </Label>
              <Input
                type="number"
                id="permiso-dias"
                min={1}
                max={diasRango || undefined}
                step={1}
                required
                value={form.dias}
                onChange={(e) => setForm({ ...form, dias: Number(e.target.value) })}
                className="h-9 w-28 text-xs"
              />
              <p className="text-xs text-slate-500">
                {diasRango > 0
                  ? `El periodo tiene ${diasRango} ${diasRango === 1 ? "día" : "días"} calendario; puedes pedir menos (p. ej. solo hábiles).`
                  : "La fecha de fin no puede ser anterior a la de inicio."}
              </p>
            </div>

            <div className="space-y-1">
              <Label htmlFor="permiso-obs" className="text-xs font-semibold text-slate-700">
                Observaciones
              </Label>
              <Textarea
                id="permiso-obs"
                rows={2}
                placeholder="Motivo o detalles de la solicitud"
                value={form.observaciones}
                onChange={(e) => setForm({ ...form, observaciones: e.target.value })}
                className="text-xs"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={guardando}
                onClick={() => setDialogoAbierto(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" size="sm" disabled={guardando}>
                {guardando ? "Guardando..." : "Crear solicitud"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
