import { CheckCircle2, Ship } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BloqueVerificacion } from "@/components/importaciones/bloque-verificacion";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { money, formatCantidadPeso } from "@/lib/data";
import { type Verificacion } from "@/components/importaciones/nueva-orden/formulario";

/** Confirmación final antes de crear la orden. */
export function DialogoVerificacion({
  open,
  onOpenChange,
  numeroEstimado,
  nombreProveedorEfectivo,
  errores,
  advertencias,
  recomendaciones,
  fobTotal,
  pesoTotalKg,
  estimadoCop,
  moneda,
  cantidadItems,
  guardando,
  onConfirmar,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  numeroEstimado: string;
  nombreProveedorEfectivo: string;
  errores: Verificacion[];
  advertencias: Verificacion[];
  recomendaciones: Verificacion[];
  fobTotal: number;
  pesoTotalKg: number;
  estimadoCop: number;
  moneda: string;
  cantidadItems: number;
  guardando: boolean;
  onConfirmar: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-white sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Verificación final antes de registrar</DialogTitle>
          <DialogDescription>
            Orden{" "}
            {numeroEstimado
              ? `${numeroEstimado} (estimado, se confirma al guardar)`
              : "(número por asignar)"}{" "}
            · {nombreProveedorEfectivo || "(sin proveedor)"}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 max-h-80 overflow-y-auto">
          {errores.length > 0 ? (
            <BloqueVerificacion
              tono="error"
              titulo="No se puede registrar — corrige lo siguiente:"
              items={errores}
            />
          ) : (
            <p className="flex items-center gap-1 text-xs font-semibold text-estado-success-fg">
              <CheckCircle2 className="h-3.5 w-3.5" /> Sin errores bloqueantes.
            </p>
          )}

          <BloqueVerificacion
            tono="advertencia"
            titulo="Advertencias (puedes continuar igual):"
            items={advertencias}
          />

          <BloqueVerificacion
            tono="recomendacion"
            titulo="Recomendaciones"
            items={recomendaciones}
          />

          <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
            <p>
              FOB total: <strong>{money(fobTotal, moneda)}</strong>
            </p>
            <p>
              Estimado en COP: <strong>{money(estimadoCop, "COP")}</strong>
            </p>
            <p>
              Peso total: <strong>{formatCantidadPeso(pesoTotalKg, "KG")}</strong>
            </p>
            <p>
              Ítems: <strong>{cantidadItems}</strong>
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Seguir editando
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={errores.length > 0 || guardando}
            onClick={onConfirmar}
            className="gap-2"
          >
            <Ship className="h-4 w-4" />
            {guardando ? "Guardando..." : "Confirmar y registrar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
