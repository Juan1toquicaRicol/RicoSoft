import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function DialogoCerrarImportacion({
  open,
  onOpenChange,
  onCerrar,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCerrar: (forzado?: { forzar: boolean; justificacion: string }) => Promise<unknown>;
}) {
  const [justificacionCierre, setJustificacionCierre] = useState("");
  const [cerrando, setCerrando] = useState(false);
  const [errorCierre, setErrorCierre] = useState<string | null>(null);

  const handleCerrar = async (forzar: boolean) => {
    setCerrando(true);
    setErrorCierre(null);
    try {
      await onCerrar(forzar ? { forzar: true, justificacion: justificacionCierre } : undefined);
      toast.success("Importación cerrada.");
      onOpenChange(false);
      setJustificacionCierre("");
    } catch (err: unknown) {
      setErrorCierre(err instanceof Error ? err.message : "No fue posible cerrar la importación.");
    } finally {
      setCerrando(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(abierto) => {
        onOpenChange(abierto);
        if (!abierto) {
          setJustificacionCierre("");
          setErrorCierre(null);
        }
      }}
    >
      <DialogContent className="sm:max-w-md bg-white border-slate-200">
        <DialogHeader>
          <DialogTitle className="text-slate-900 font-bold">Cerrar importación</DialogTitle>
          <DialogDescription className="text-slate-500">
            El sistema verifica: todos los lotes nacionalizados, costeo definitivo en todos los
            ítems, y sin novedades de prioridad alta abiertas.
          </DialogDescription>
        </DialogHeader>
        {errorCierre && (
          <div className="rounded-lg border border-estado-warning-border bg-estado-warning-bg p-3 text-xs text-estado-warning-fg">
            {errorCierre}
            <p className="mt-2 font-semibold">
              Si de todos modos necesitas cerrarla, escribe una justificación abajo y usa "Forzar
              cierre".
            </p>
          </div>
        )}
        <div className="space-y-1 py-2">
          <Label className="text-xs font-semibold text-slate-700">
            Justificación (solo si forzás el cierre)
          </Label>
          <Textarea
            value={justificacionCierre}
            onChange={(e) => setJustificacionCierre(e.target.value)}
            rows={3}
            className="text-xs border-slate-300"
          />
        </div>
        <DialogFooter className="mt-2 flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={cerrando}
          >
            Cancelar
          </Button>
          {errorCierre && (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => handleCerrar(true)}
              disabled={cerrando || !justificacionCierre.trim()}
            >
              {cerrando ? "Cerrando..." : "Forzar cierre"}
            </Button>
          )}
          <Button type="button" size="sm" onClick={() => handleCerrar(false)} disabled={cerrando}>
            {cerrando ? "Verificando..." : "Cerrar importación"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
