import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { type CrearLoteInput } from "@/hooks/use-importaciones";

const loteVacio: CrearLoteInput = {
  blAwb: "",
  contenedor: "",
  precinto: "",
  puertoOrigen: "",
  puertoDestino: "",
  naviera: "",
};

export function DialogoRegistrarLote({
  open,
  onOpenChange,
  onRegistrar,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRegistrar: (lote: CrearLoteInput) => Promise<unknown>;
}) {
  const [loteForm, setLoteForm] = useState<CrearLoteInput>({ ...loteVacio });
  const [guardandoLote, setGuardandoLote] = useState(false);

  const handleAgregarLote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loteForm.blAwb || !loteForm.puertoOrigen || !loteForm.puertoDestino) return;
    setGuardandoLote(true);
    try {
      await onRegistrar(loteForm);
      toast.success("Lote registrado.");
      onOpenChange(false);
      setLoteForm({ ...loteVacio });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "No fue posible registrar el lote.");
    } finally {
      setGuardandoLote(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(abierto) => {
        onOpenChange(abierto);
        if (!abierto) setLoteForm({ ...loteVacio });
      }}
    >
      <DialogContent className="sm:max-w-md bg-white border-slate-200">
        <DialogHeader>
          <DialogTitle className="text-slate-900 font-bold">Registrar Lote de Embarque</DialogTitle>
          <DialogDescription className="text-slate-500">
            Trazabilidad desde puerto de origen (BL/AWB, contenedor).
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleAgregarLote} className="space-y-3 py-2">
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-700">BL / AWB *</Label>
            <Input
              required
              value={loteForm.blAwb}
              onChange={(e) => setLoteForm({ ...loteForm, blAwb: e.target.value })}
              className="h-9 text-xs border-slate-300"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">Contenedor</Label>
              <Input
                value={loteForm.contenedor}
                onChange={(e) => setLoteForm({ ...loteForm, contenedor: e.target.value })}
                className="h-9 text-xs border-slate-300"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">Precinto</Label>
              <Input
                value={loteForm.precinto}
                onChange={(e) => setLoteForm({ ...loteForm, precinto: e.target.value })}
                className="h-9 text-xs border-slate-300"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">Puerto de Origen *</Label>
              <Input
                required
                value={loteForm.puertoOrigen}
                onChange={(e) => setLoteForm({ ...loteForm, puertoOrigen: e.target.value })}
                className="h-9 text-xs border-slate-300"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">Puerto de Destino *</Label>
              <Input
                required
                value={loteForm.puertoDestino}
                onChange={(e) => setLoteForm({ ...loteForm, puertoDestino: e.target.value })}
                className="h-9 text-xs border-slate-300"
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-700">Naviera</Label>
            <Input
              value={loteForm.naviera}
              onChange={(e) => setLoteForm({ ...loteForm, naviera: e.target.value })}
              className="h-9 text-xs border-slate-300"
            />
          </div>
          <DialogFooter className="mt-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={guardandoLote}
            >
              Cancelar
            </Button>
            <Button type="submit" size="sm" disabled={guardandoLote}>
              {guardandoLote ? "Guardando..." : "Registrar Lote"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
