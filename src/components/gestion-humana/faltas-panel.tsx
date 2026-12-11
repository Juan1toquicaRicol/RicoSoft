import { Fragment, useMemo, useState } from "react";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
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
import type { Empleado, FaltaStrike, GravedadStrike } from "@/lib/data";
import {
  GRAVEDADES_FALTA,
  buscarPorColaborador,
  colaboradoresVigentes,
} from "@/lib/gestion-humana-listas";
import { CABECERA_TABLA, FilaSinResultados, SeccionLista } from "./seccion-lista";

const COLUMNAS = 6;

export interface NuevaFalta {
  empleadoId: string;
  gravedad: GravedadStrike;
  motivo: string;
  descargos: string;
}

const FORMULARIO_INICIAL: NuevaFalta = {
  empleadoId: "",
  gravedad: "Leve",
  motivo: "",
  descargos: "",
};

const CLASE_GRAVEDAD: Record<GravedadStrike, string> = {
  "Muy Grave": "border-transparent bg-slate-900 text-white",
  Grave: "border-slate-400 bg-slate-200 text-slate-900",
  Leve: "border-slate-200 bg-slate-50 text-slate-600",
};

/** Faltas y strikes disciplinarios: listado y registro. */
export function FaltasPanel({
  faltas,
  empleados,
  cargando,
  error,
  onReintentar,
  puedeCrear,
  onCrear,
}: {
  faltas: FaltaStrike[];
  empleados: Empleado[];
  cargando: boolean;
  error: string;
  onReintentar: () => void;
  puedeCrear: boolean;
  onCrear: (datos: NuevaFalta) => Promise<void>;
}) {
  const [busqueda, setBusqueda] = useState("");
  const [agrupacion, setAgrupacion] = useState(OPCION_SIN_AGRUPAR.value);
  const [dialogoAbierto, setDialogoAbierto] = useState(false);
  const [form, setForm] = useState<NuevaFalta>(FORMULARIO_INICIAL);
  const [guardando, setGuardando] = useState(false);

  const visibles = useMemo(
    () => buscarPorColaborador(faltas, busqueda, (f) => [f.motivo, f.descargos]),
    [faltas, busqueda],
  );
  const grupos = useMemo(
    () => agruparFilas(visibles, agrupacion === "gravedad" ? (f) => f.gravedad : null),
    [visibles, agrupacion],
  );
  const vigentes = useMemo(() => colaboradoresVigentes(empleados), [empleados]);

  const abrirDialogo = () => {
    setForm(FORMULARIO_INICIAL);
    setDialogoAbierto(true);
  };

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.empleadoId) {
      toast.error("Selecciona el colaborador.");
      return;
    }
    if (!form.motivo.trim()) {
      toast.error("Describe el motivo de la falta.");
      return;
    }
    setGuardando(true);
    try {
      await onCrear({ ...form, motivo: form.motivo.trim(), descargos: form.descargos.trim() });
      toast.success("Falta registrada.");
      setDialogoAbierto(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error al registrar la falta.");
    } finally {
      setGuardando(false);
    }
  };

  const botonNuevo = puedeCrear ? (
    <Button onClick={abrirDialogo} size="sm" variant="destructive" className="gap-2">
      <ShieldAlert className="h-4 w-4" /> Registrar falta
    </Button>
  ) : undefined;

  return (
    <>
      <SeccionLista
        titulo="Faltas disciplinarias"
        descripcion="Sanciones con su gravedad, motivo y descargos del colaborador."
        busqueda={busqueda}
        onBusqueda={setBusqueda}
        placeholderBusqueda="Buscar por colaborador, motivo o descargos"
        agrupacion={agrupacion}
        onAgrupacion={setAgrupacion}
        opcionesAgrupacion={[OPCION_SIN_AGRUPAR, { value: "gravedad", label: "Gravedad" }]}
        accion={botonNuevo}
      >
        <Table>
          <TableHeader className="bg-slate-100/80">
            <TableRow className="hover:bg-slate-100/80">
              <TableHead className={CABECERA_TABLA}>Fecha</TableHead>
              <TableHead className={CABECERA_TABLA}>Colaborador</TableHead>
              <TableHead className={CABECERA_TABLA}>Gravedad</TableHead>
              <TableHead className={CABECERA_TABLA}>Motivo</TableHead>
              <TableHead className={CABECERA_TABLA}>Descargos</TableHead>
              <TableHead className={CABECERA_TABLA}>Registró</TableHead>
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
                    icon={AlertTriangle}
                    title="No hay faltas registradas en esta empresa"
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
                  {grupo.filas.map((f) => (
                    <TableRow key={f.id}>
                      <TableCell className="px-4 py-3 font-mono text-xs whitespace-nowrap text-slate-500">
                        {new Date(f.fecha).toLocaleDateString("es-CO")}
                      </TableCell>
                      <TableCell className="px-4 py-3 font-bold text-slate-900">
                        {f.nombreEmpleado}
                      </TableCell>
                      <TableCell className="px-4 py-3">
                        <Badge variant="outline" className={CLASE_GRAVEDAD[f.gravedad]}>
                          {f.gravedad}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-[280px] px-4 py-3 text-xs font-semibold">
                        {f.motivo}
                      </TableCell>
                      <TableCell className="max-w-[250px] px-4 py-3 text-xs text-slate-500">
                        {f.descargos || <span className="italic">Sin descargos</span>}
                      </TableCell>
                      <TableCell className="px-4 py-3 text-xs text-slate-500">
                        {f.registradoPor}
                      </TableCell>
                    </TableRow>
                  ))}
                </Fragment>
              ))
            )}
          </TableBody>
        </Table>
      </SeccionLista>

      <Dialog open={dialogoAbierto} onOpenChange={(o) => !guardando && setDialogoAbierto(o)}>
        <DialogContent className="border-slate-200 bg-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-bold text-slate-900">
              <ShieldAlert className="h-5 w-5" /> Registrar falta disciplinaria
            </DialogTitle>
            <DialogDescription>
              Solo aparecen los colaboradores vigentes. Queda registrada a tu nombre.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={guardar} className="space-y-4">
            <div className="space-y-1">
              <Label htmlFor="falta-colaborador" className="text-xs font-semibold text-slate-700">
                Colaborador *
              </Label>
              <Select
                value={form.empleadoId}
                onValueChange={(v) => setForm({ ...form, empleadoId: v })}
              >
                <SelectTrigger id="falta-colaborador" className="h-9 bg-white text-xs">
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
              <Label htmlFor="falta-gravedad" className="text-xs font-semibold text-slate-700">
                Gravedad
              </Label>
              <Select
                value={form.gravedad}
                onValueChange={(v) => setForm({ ...form, gravedad: v as GravedadStrike })}
              >
                <SelectTrigger id="falta-gravedad" className="h-9 bg-white text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-slate-200 bg-white">
                  {GRAVEDADES_FALTA.map((g) => (
                    <SelectItem key={g.valor} value={g.valor} className="text-xs">
                      {g.etiqueta}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="falta-motivo" className="text-xs font-semibold text-slate-700">
                Motivo de la falta *
              </Label>
              <Textarea
                id="falta-motivo"
                required
                rows={2}
                placeholder="Ej. Ausencia injustificada el lunes"
                value={form.motivo}
                onChange={(e) => setForm({ ...form, motivo: e.target.value })}
                className="text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="falta-descargos" className="text-xs font-semibold text-slate-700">
                Descargos del colaborador
              </Label>
              <Textarea
                id="falta-descargos"
                rows={2}
                placeholder="Respuesta o justificación del colaborador"
                value={form.descargos}
                onChange={(e) => setForm({ ...form, descargos: e.target.value })}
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
              <Button type="submit" size="sm" variant="destructive" disabled={guardando}>
                {guardando ? "Guardando..." : "Registrar falta"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
