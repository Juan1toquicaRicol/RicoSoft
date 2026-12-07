import { useEffect, useState } from "react";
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
import { Label } from "@/components/ui/label";
import type { TipoPeriodoObjetivo } from "@/hooks/use-objetivos";

export interface MetaIndividualPayload {
  nivel: "VENDEDOR";
  vendedorSiesaRowId: number;
  vendedorSiesaNombre: string;
  tipoPeriodo: TipoPeriodoObjetivo;
  fechaInicio: string;
  fechaFin: string;
  metaValor?: number;
  metaVolumenKg?: number;
  estado: "ACTIVO";
}

const fechaDia = (iso: string) => iso.slice(0, 10);
const fechaLarga = (iso: string) => new Date(iso).toLocaleDateString("es-CO", { timeZone: "UTC" });

/**
 * Asigna la meta individual de un vendedor para el MISMO período del objetivo de empresa que se
 * está viendo (así su cumplimiento es comparable con su venta de ese período). Crea un objetivo de
 * nivel VENDEDOR por el flujo normal (validaciones, traslapes y auditoría son los de siempre).
 */
export function MetaIndividualDialog({
  vendedor,
  periodo,
  onOpenChange,
  onCrear,
}: {
  vendedor: { rowId: number; nombre: string } | null;
  periodo: { tipoPeriodo: TipoPeriodoObjetivo; fechaInicio: string; fechaFin: string };
  onOpenChange: (open: boolean) => void;
  onCrear: (data: MetaIndividualPayload) => Promise<void>;
}) {
  const [metaValor, setMetaValor] = useState("");
  const [volumen, setVolumen] = useState("");
  const [unidad, setUnidad] = useState<"KG" | "TON">("TON");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (vendedor) {
      setMetaValor("");
      setVolumen("");
      setUnidad("TON");
    }
  }, [vendedor]);

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vendedor) return;
    const valor = metaValor ? Number(metaValor) : undefined;
    const kg = volumen ? Number(volumen) * (unidad === "TON" ? 1000 : 1) : undefined;
    if (valor === undefined && kg === undefined) {
      toast.error("La meta debe incluir al menos un valor monetario o un volumen.");
      return;
    }
    if ((valor !== undefined && !(valor > 0)) || (kg !== undefined && !(kg > 0))) {
      toast.error("Las metas deben ser mayores a cero.");
      return;
    }
    setGuardando(true);
    try {
      await onCrear({
        nivel: "VENDEDOR",
        vendedorSiesaRowId: vendedor.rowId,
        vendedorSiesaNombre: vendedor.nombre,
        tipoPeriodo: periodo.tipoPeriodo,
        fechaInicio: fechaDia(periodo.fechaInicio),
        fechaFin: fechaDia(periodo.fechaFin),
        metaValor: valor,
        metaVolumenKg: kg,
        estado: "ACTIVO",
      });
      toast.success(`Meta individual asignada a ${vendedor.nombre}.`);
      onOpenChange(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No fue posible asignar la meta.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Dialog open={vendedor !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Meta individual · {vendedor?.nombre}</DialogTitle>
          <DialogDescription>
            Período {fechaLarga(periodo.fechaInicio)} – {fechaLarga(periodo.fechaFin)}, el mismo del
            objetivo de empresa. El cumplimiento se calcula con su venta facturada en ese período.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={guardar} className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs font-semibold">Meta en valor (COP, sin IVA)</Label>
            <Input
              type="number"
              min={0}
              value={metaValor}
              onChange={(e) => setMetaValor(e.target.value)}
              placeholder="Ej. 500000000"
              className="h-9 text-xs"
              autoFocus
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-semibold">Meta en volumen (opcional)</Label>
            <div className="flex gap-1.5">
              <Input
                type="number"
                min={0}
                value={volumen}
                onChange={(e) => setVolumen(e.target.value)}
                placeholder={unidad === "TON" ? "Ej. 50" : "Ej. 50000"}
                className="h-9 text-xs"
              />
              <select
                value={unidad}
                onChange={(e) => setUnidad(e.target.value as "KG" | "TON")}
                aria-label="Unidad del volumen"
                className="h-9 rounded-md border border-slate-300 bg-white px-2 text-xs"
              >
                <option value="TON">TON</option>
                <option value="KG">KG</option>
              </select>
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            Incluye al menos uno de los dos: valor y/o volumen.
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando}>
              {guardando ? "Guardando..." : "Asignar meta"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
