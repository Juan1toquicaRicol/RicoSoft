import { useEffect, useRef, useState } from "react";
import { FileText, Loader2, Upload } from "lucide-react";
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
import { conciliacionApi } from "@/hooks/use-conciliacion-extractos";
import { money } from "@/lib/data";
import { formatTamano } from "./utilidades";

const MAX_BYTES = 10 * 1024 * 1024;

interface Props {
  abierto: boolean;
  onCerrar: () => void;
  /** Se llama con el id del extracto recién cargado, para abrirlo. */
  onCargado: (extractoId: string) => void;
}

/**
 * Carga de un extracto bancario en PDF. Solo se leen PDF con texto (sin OCR) y
 * solo se procesan los ABONOS; todo lo que el lector no pueda afirmar con
 * certeza queda como "sin clasificar" hasta que una persona lo verifique.
 */
export function DialogoSubirExtracto({ abierto, onCerrar, onCargado }: Props) {
  const entrada = useRef<HTMLInputElement>(null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [banco, setBanco] = useState("");
  const [cuenta, setCuenta] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (abierto) {
      setArchivo(null);
      setBanco("");
      setCuenta("");
      setError("");
    }
  }, [abierto]);

  const elegir = (f: File | null) => {
    setError("");
    if (f && f.type !== "application/pdf" && !f.name.toLowerCase().endsWith(".pdf")) {
      setArchivo(null);
      setError("El extracto debe ser un archivo PDF.");
      return;
    }
    if (f && f.size > MAX_BYTES) {
      setArchivo(null);
      setError("El archivo supera el máximo de 10 MB.");
      return;
    }
    setArchivo(f);
  };

  const enviar = async () => {
    if (!archivo) return;
    setEnviando(true);
    setError("");
    try {
      const fd = new FormData();
      fd.append("archivo", archivo);
      fd.append("banco", banco.trim());
      if (cuenta.trim()) fd.append("cuenta", cuenta.trim());
      const r = await conciliacionApi.subirExtracto(fd);
      const c = r.cuadre;
      toast.success(
        `Extracto leído: ${c.abonos.cantidad} abonos (${money(c.abonos.valor)}), ${c.debitos.cantidad} débitos` +
          (c.noClasificables.cantidad > 0
            ? ` y ${c.noClasificables.cantidad} sin clasificar por verificar.`
            : "."),
      );
      if (r.movimientosDuplicados > 0) {
        toast.warning(
          `${r.movimientosDuplicados} movimiento(s) ya existían en otro extracto (marcados como posible duplicado).`,
        );
      }
      onCargado(r.extracto.id);
      onCerrar();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "No fue posible cargar el extracto.");
    } finally {
      setEnviando(false);
    }
  };

  const puedeEnviar = !!archivo && banco.trim().length >= 2 && !enviando;

  return (
    <Dialog open={abierto} onOpenChange={(o) => !o && !enviando && onCerrar()}>
      <DialogContent className="bg-white border-slate-200 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-slate-900 font-bold">Subir extracto bancario</DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            PDF con texto (no escaneado). Solo se procesan los abonos; los débitos se excluyen y lo
            que no se pueda clasificar con certeza queda para que lo verifiques.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div>
            <Label className="text-xs font-semibold text-slate-700">Archivo PDF</Label>
            <input
              ref={entrada}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              aria-label="Archivo PDF del extracto"
              onChange={(e) => {
                elegir(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => entrada.current?.click()}
              disabled={enviando}
              className="mt-1 flex w-full items-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-left text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-60"
            >
              {archivo ? (
                <>
                  <FileText className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate font-medium text-slate-800">
                    {archivo.name}
                  </span>
                  <span className="text-slate-500">{formatTamano(archivo.size)}</span>
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                  Elegir el PDF del extracto (máx. 10 MB)
                </>
              )}
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="extracto-banco" className="text-xs font-semibold text-slate-700">
                Banco *
              </Label>
              <Input
                id="extracto-banco"
                value={banco}
                onChange={(e) => setBanco(e.target.value)}
                maxLength={60}
                placeholder="Nombre del banco"
                className="mt-1 h-8 text-xs"
                disabled={enviando}
              />
            </div>
            <div>
              <Label htmlFor="extracto-cuenta" className="text-xs font-semibold text-slate-700">
                Cuenta (opcional)
              </Label>
              <Input
                id="extracto-cuenta"
                value={cuenta}
                onChange={(e) => setCuenta(e.target.value)}
                maxLength={40}
                placeholder="Últimos dígitos"
                className="mt-1 h-8 text-xs"
                disabled={enviando}
              />
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-md border border-estado-danger-border bg-estado-danger-bg px-3 py-2 text-xs text-estado-danger-fg"
            >
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onCerrar} disabled={enviando}>
            Cancelar
          </Button>
          <Button size="sm" onClick={enviar} disabled={!puedeEnviar} className="gap-1.5">
            {enviando && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            {enviando ? "Leyendo el PDF..." : "Subir y leer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
