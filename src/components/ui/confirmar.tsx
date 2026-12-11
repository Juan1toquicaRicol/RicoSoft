import { useEffect, useState } from "react";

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
import { buttonVariants } from "@/components/ui/button";

/**
 * Confirmación con el diálogo de RicoSoft en lugar de la ventana gris del
 * navegador (window.confirm). Uso:
 *
 *   if (!(await confirmar({ titulo: "¿Eliminar el proveedor X?", accion: "Eliminar proveedor" }))) return;
 *
 * El diálogo vive una sola vez en la raíz (<DialogoConfirmacion /> en __root).
 */
export interface OpcionesConfirmacion {
  /** Pregunta concreta: "¿Eliminar el proveedor X?" (nunca "¿Está seguro?"). */
  titulo: string;
  /** Consecuencia, si la hay: "No se puede deshacer." */
  descripcion?: string;
  /** Texto del botón que ejecuta: "Eliminar proveedor". */
  accion: string;
  /** Texto del botón que cancela. Por defecto "Cancelar". */
  cancelar?: string;
  /** Acción irreversible: botón negro sólido (variante destructive). */
  destructiva?: boolean;
}

interface Pendiente extends OpcionesConfirmacion {
  resolver: (ok: boolean) => void;
}

let mostrar: ((p: Pendiente) => void) | null = null;

export function confirmar(opciones: OpcionesConfirmacion): Promise<boolean> {
  return new Promise((resolver) => {
    if (!mostrar) {
      // Sin el diálogo montado (p. ej. un test aislado) se usa el del navegador.
      resolver(typeof window !== "undefined" && window.confirm(opciones.titulo));
      return;
    }
    mostrar({ ...opciones, resolver });
  });
}

export function DialogoConfirmacion() {
  const [pendiente, setPendiente] = useState<Pendiente | null>(null);

  useEffect(() => {
    mostrar = (p) =>
      setPendiente((anterior) => {
        anterior?.resolver(false);
        return p;
      });
    return () => {
      mostrar = null;
    };
  }, []);

  const cerrar = (ok: boolean) => {
    pendiente?.resolver(ok);
    setPendiente(null);
  };

  return (
    <AlertDialog open={pendiente !== null} onOpenChange={(abierto) => !abierto && cerrar(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{pendiente?.titulo}</AlertDialogTitle>
          {pendiente?.descripcion && (
            <AlertDialogDescription>{pendiente.descripcion}</AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => cerrar(false)}>
            {pendiente?.cancelar ?? "Cancelar"}
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={() => cerrar(true)}
            className={
              pendiente?.destructiva ? buttonVariants({ variant: "destructive" }) : undefined
            }
          >
            {pendiente?.accion}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
