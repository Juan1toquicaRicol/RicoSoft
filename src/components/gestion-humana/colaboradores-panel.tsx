import { Fragment, useMemo, useState } from "react";
import { FileText, Trash2, UserPlus, Users } from "lucide-react";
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
import { Badge, EstadoBadge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FilaGrupo, OPCION_SIN_AGRUPAR } from "@/components/ui/selector-agrupacion";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { agruparFilas } from "@/lib/agrupar";
import { money, type Empleado } from "@/lib/data";
import { formatearFechaDia } from "@/lib/fecha-local";
import { buscarColaboradores } from "@/lib/gestion-humana-listas";
import { CABECERA_TABLA, FilaSinResultados, SeccionLista } from "./seccion-lista";

const COLUMNAS = 8;

function claveAgrupacion(criterio: string): ((e: Empleado) => string) | null {
  if (criterio === "area") return (e) => e.area;
  if (criterio === "estado") return (e) => e.estado;
  return null;
}

/** Expedientes de los colaboradores de la empresa activa. */
export function ColaboradoresPanel({
  empleados,
  cargando,
  error,
  onReintentar,
  mostrarEmpresa,
  puedeCrear,
  puedeAbrirDetalles,
  puedeEliminar,
  onRegistrar,
  onDetalles,
  onEliminar,
}: {
  empleados: Empleado[];
  cargando: boolean;
  error: string;
  onReintentar: () => void;
  /** Con "todas las empresas" activo se muestra a qué empresa pertenece cada uno. */
  mostrarEmpresa: boolean;
  puedeCrear: boolean;
  puedeAbrirDetalles: boolean;
  puedeEliminar: boolean;
  onRegistrar: () => void;
  onDetalles: (id: string) => void;
  onEliminar: (id: string) => Promise<void>;
}) {
  const [busqueda, setBusqueda] = useState("");
  const [agrupacion, setAgrupacion] = useState(OPCION_SIN_AGRUPAR.value);
  const [aEliminar, setAEliminar] = useState<Empleado | null>(null);
  const [eliminando, setEliminando] = useState(false);

  const visibles = useMemo(() => buscarColaboradores(empleados, busqueda), [empleados, busqueda]);
  const grupos = useMemo(
    () => agruparFilas(visibles, claveAgrupacion(agrupacion)),
    [visibles, agrupacion],
  );

  const confirmarEliminar = async () => {
    if (!aEliminar) return;
    setEliminando(true);
    try {
      await onEliminar(aEliminar.id);
      toast.success(`Expediente de ${aEliminar.nombres} eliminado.`);
      setAEliminar(null);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No fue posible eliminar el expediente.");
    } finally {
      setEliminando(false);
    }
  };

  const botonRegistrar = puedeCrear ? (
    <Button onClick={onRegistrar} size="sm" className="gap-2">
      <UserPlus className="h-4 w-4" /> Registrar colaborador
    </Button>
  ) : undefined;

  return (
    <>
      <SeccionLista
        titulo="Colaboradores"
        descripcion="Expediente laboral de cada colaborador: cargo, contrato, salario y estado."
        busqueda={busqueda}
        onBusqueda={setBusqueda}
        placeholderBusqueda="Buscar por nombre, cédula, cargo o departamento"
        agrupacion={agrupacion}
        onAgrupacion={setAgrupacion}
        opcionesAgrupacion={[
          OPCION_SIN_AGRUPAR,
          { value: "area", label: "Departamento" },
          { value: "estado", label: "Estado" },
        ]}
        accion={botonRegistrar}
      >
        <Table>
          <TableHeader className="bg-slate-100/80">
            <TableRow className="hover:bg-slate-100/80">
              <TableHead className={CABECERA_TABLA}>Colaborador</TableHead>
              <TableHead className={CABECERA_TABLA}>Cargo / departamento</TableHead>
              <TableHead className={CABECERA_TABLA}>Contrato</TableHead>
              <TableHead className={CABECERA_TABLA}>Fechas</TableHead>
              <TableHead className={`${CABECERA_TABLA} text-right`}>Salario</TableHead>
              <TableHead className={`${CABECERA_TABLA} text-center`}>Faltas</TableHead>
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
                    icon={Users}
                    title="Aún no hay colaboradores en esta empresa"
                    description={
                      puedeCrear
                        ? "Registra el primero para crear su expediente."
                        : "Pide a un administrador el permiso para registrar colaboradores."
                    }
                    action={botonRegistrar}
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
                  {grupo.filas.map((emp) => (
                    <TableRow key={emp.id}>
                      <TableCell className="px-4 py-3">
                        <p className="font-bold text-slate-900">
                          {emp.nombres} {emp.apellidos}
                        </p>
                        <p className="font-mono text-xs text-slate-500">CC {emp.documento}</p>
                        {emp.correo && <p className="text-xs text-slate-500">{emp.correo}</p>}
                        {mostrarEmpresa && (
                          <Badge variant="outline" className="mt-1 text-xs font-bold">
                            {emp.empresaId}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{emp.cargo}</p>
                        <p className="text-xs text-slate-500">{emp.area}</p>
                      </TableCell>
                      <TableCell className="px-4 py-3 text-xs">
                        {emp.tipoContrato || <span className="text-slate-500">Sin definir</span>}
                      </TableCell>
                      <TableCell className="px-4 py-3 text-xs whitespace-nowrap">
                        <p>Ingreso: {formatearFechaDia(emp.fechaContratacion)}</p>
                        {emp.fechaLiquidacion && (
                          <p className="font-semibold">
                            Retiro: {formatearFechaDia(emp.fechaLiquidacion)}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="num px-4 py-3 text-right font-bold text-slate-900">
                        {money(emp.salarioActual)}
                      </TableCell>
                      <TableCell className="px-4 py-3 text-center">
                        {emp.strikesCount > 0 ? (
                          <Badge className="rounded-full border-transparent bg-slate-900 text-white">
                            {emp.strikesCount}
                          </Badge>
                        ) : (
                          <span className="text-xs text-slate-500">0</span>
                        )}
                      </TableCell>
                      <TableCell className="px-4 py-3">
                        <EstadoBadge estado={emp.estado} />
                      </TableCell>
                      <TableCell className="px-4 py-3 text-right">
                        <div className="flex justify-end gap-1.5">
                          {puedeAbrirDetalles && (
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() => onDetalles(emp.id)}
                              className="h-7 gap-1 text-xs"
                            >
                              <FileText className="h-3 w-3" /> Detalles
                            </Button>
                          )}
                          {puedeEliminar && (
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() => setAEliminar(emp)}
                              aria-label={`Eliminar expediente de ${emp.nombres} ${emp.apellidos}`}
                              title="Eliminar expediente"
                              className="h-7 text-slate-500 hover:text-slate-900"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </Fragment>
              ))
            )}
          </TableBody>
        </Table>
      </SeccionLista>

      <AlertDialog
        open={!!aEliminar}
        onOpenChange={(open) => !open && !eliminando && setAEliminar(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              ¿Eliminar el expediente de {aEliminar?.nombres} {aEliminar?.apellidos}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              El colaborador dejará de aparecer en el listado. Su historial (salarios, permisos y
              faltas) se conserva y la acción queda en la auditoría.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={eliminando}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: "destructive" })}
              onClick={(e) => {
                // Se cierra solo si eliminar sale bien (para mostrar el error si falla).
                e.preventDefault();
                void confirmarEliminar();
              }}
              disabled={eliminando}
            >
              {eliminando ? "Eliminando..." : "Eliminar expediente"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
