import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface Props {
  abierto: boolean;
  titulo: string;
  descripcion: string;
  etiqueta: string;
  confirmar: string;
  /** Texto mínimo (el servidor también lo exige). 0 = opcional. */
  minimo: number;
  /** Acción destructiva (eliminar): botón de confirmación con énfasis. */
  destructivo?: boolean;
  onCancelar: () => void;
  onConfirmar: (texto: string) => Promise<void>;
}

/**
 * Diálogo para acciones que exigen explicar el porqué (anular, eliminar,
 * verificar un reflejo que no coincide). El texto queda en la auditoría.
 */
export function DialogoMotivo({
  abierto,
  titulo,
  descripcion,
  etiqueta,
  confirmar,
  minimo,
  destructivo,
  onCancelar,
  onConfirmar,
}: Props) {
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (abierto) setTexto("");
  }, [abierto]);

  const valido = texto.trim().length >= minimo;

  const enviar = async () => {
    setEnviando(true);
    try {
      await onConfirmar(texto.trim());
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog open={abierto} onOpenChange={(o) => !o && !enviando && onCancelar()}>
      <DialogContent className="bg-white border-slate-200 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-slate-900 font-bold">{titulo}</DialogTitle>
          <DialogDescription className="text-xs text-slate-500">{descripcion}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="conciliacion-motivo" className="text-xs font-semibold text-slate-700">
            {etiqueta}
          </Label>
          <Textarea
            id="conciliacion-motivo"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={3}
            maxLength={minimo > 0 ? 255 : 500}
            className="text-xs"
          />
          {minimo > 0 && <p className="text-[10px] text-slate-400">Mínimo {minimo} caracteres.</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onCancelar} disabled={enviando}>
            Cancelar
          </Button>
          <Button
            size="sm"
            onClick={enviar}
            disabled={!valido || enviando}
            className={destructivo ? "bg-red-600 text-white hover:bg-red-700" : undefined}
          >
            {enviando && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            {confirmar}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
