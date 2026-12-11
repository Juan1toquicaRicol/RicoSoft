import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { fetchAuth } from "@/lib/session";
import { useAccionesPedido } from "@/hooks/use-comercial";
import {
  cuerpoEdicionProforma,
  validarEdicionProforma,
  type LineaEdicionProforma,
  type RetencionesEdicion,
} from "@/lib/proforma-pedido";
import { BloqueCargando } from "@/components/ui/bloque-cargando";

interface ProformaDetalle {
  id: string;
  numero: number;
  aplicaRetencion: boolean;
  retencionPct: number;
  aplicaRetencionIva: boolean;
  retencionIvaPct: number;
  aplicaIca: boolean;
  icaPct: number;
  items: { id: string; descripcion: string; referencia: string | null; cantidad: number }[];
}

/**
 * Edita la proforma creada desde el pedido: cantidades de sus ítems y retenciones.
 * Los porcentajes son editables; el pedido no cambia.
 */
export function EditarProformaPedidoDialog({
  pedidoId,
  proformaId,
  abierto,
  onCerrar,
  onGuardado,
}: {
  pedidoId: string;
  proformaId: string;
  abierto: boolean;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const acciones = useAccionesPedido();
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [numero, setNumero] = useState<number | null>(null);
  const [lineas, setLineas] = useState<LineaEdicionProforma[]>([]);
  const [ret, setRet] = useState<RetencionesEdicion>({
    aplicaRetencion: false,
    retencionPct: "",
    aplicaRetencionIva: false,
    retencionIvaPct: "",
    aplicaIca: false,
    icaPct: "",
  });

  useEffect(() => {
    if (!abierto) return;
    setCargando(true);
    setError("");
    fetchAuth(`/proformas/${proformaId}`)
      .then((p: ProformaDetalle) => {
        setNumero(p.numero);
        setLineas(
          p.items.map((it) => ({
            id: it.id,
            descripcion: it.referencia ? `${it.referencia} · ${it.descripcion}` : it.descripcion,
            cantidad: String(it.cantidad),
          })),
        );
        setRet({
          aplicaRetencion: p.aplicaRetencion,
          retencionPct: String(p.retencionPct),
          aplicaRetencionIva: p.aplicaRetencionIva,
          retencionIvaPct: String(p.retencionIvaPct),
          aplicaIca: p.aplicaIca,
          icaPct: String(p.icaPct),
        });
      })
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : "No fue posible cargar la proforma."),
      )
      .finally(() => setCargando(false));
  }, [abierto, proformaId]);

  const errores = validarEdicionProforma(lineas, ret);

  const guardar = async () => {
    if (errores.length > 0) return;
    setGuardando(true);
    setError("");
    try {
      await acciones.editarProforma(pedidoId, cuerpoEdicionProforma(lineas, ret));
      toast.success("Proforma actualizada.");
      onGuardado();
      onCerrar();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "No fue posible guardar la proforma.");
    } finally {
      setGuardando(false);
    }
  };

  const cambiarRet = (campo: keyof RetencionesEdicion, valor: string | boolean) =>
    setRet((prev) => ({ ...prev, [campo]: valor }));

  return (
    <Dialog open={abierto} onOpenChange={(o) => !o && !guardando && onCerrar()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto bg-white sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Editar proforma {numero ?? ""}</DialogTitle>
        </DialogHeader>

        {cargando && <BloqueCargando etiqueta="Cargando proforma..." />}

        {!cargando && (
          <div className="space-y-4 text-xs">
            <section aria-label="Ítems">
              <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                Cantidades
              </h3>
              <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
                {lineas.map((l, i) => (
                  <li key={l.id} className="flex items-center justify-between gap-2 px-3 py-2">
                    <span className="min-w-0 text-slate-800">{l.descripcion}</span>
                    <Input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      aria-label={`Cantidad de ${l.descripcion}`}
                      value={l.cantidad}
                      onChange={(e) =>
                        setLineas((prev) =>
                          prev.map((x, j) => (j === i ? { ...x, cantidad: e.target.value } : x)),
                        )
                      }
                      className="h-7 w-32 text-right text-xs"
                    />
                  </li>
                ))}
              </ul>
            </section>

            <section aria-label="Retenciones">
              <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                Retenciones
              </h3>
              <div className="space-y-2 rounded-md border border-slate-200 p-3">
                <RetencionFila
                  etiqueta="Retención en la fuente"
                  aplica={ret.aplicaRetencion}
                  onAplica={(v) => cambiarRet("aplicaRetencion", v)}
                  pct={ret.retencionPct}
                  onPct={(v) => cambiarRet("retencionPct", v)}
                />
                <RetencionFila
                  etiqueta="Retención de IVA"
                  aplica={ret.aplicaRetencionIva}
                  onAplica={(v) => cambiarRet("aplicaRetencionIva", v)}
                  pct={ret.retencionIvaPct}
                  onPct={(v) => cambiarRet("retencionIvaPct", v)}
                />
                <RetencionFila
                  etiqueta="ICA"
                  aplica={ret.aplicaIca}
                  onAplica={(v) => cambiarRet("aplicaIca", v)}
                  pct={ret.icaPct}
                  onPct={(v) => cambiarRet("icaPct", v)}
                />
              </div>
            </section>

            {errores.length > 0 && (
              <ul className="space-y-0.5 text-xs text-estado-danger-fg" role="alert">
                {errores.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            )}
            {error && (
              <p role="alert" className="text-xs text-estado-danger-fg">
                {error}
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onCerrar} disabled={guardando}>
            Cancelar
          </Button>
          <Button
            size="sm"
            onClick={() => void guardar()}
            disabled={cargando || guardando || errores.length > 0}
            className="gap-1.5"
          >
            {guardando && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            Guardar cambios
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RetencionFila({
  etiqueta,
  aplica,
  onAplica,
  pct,
  onPct,
}: {
  etiqueta: string;
  aplica: boolean;
  onAplica: (v: boolean) => void;
  pct: string;
  onPct: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <label className="flex items-center gap-2 text-slate-800">
        <Checkbox checked={aplica} onCheckedChange={(v) => onAplica(v === true)} />
        {etiqueta}
      </label>
      <label className="flex items-center gap-2 text-slate-600">
        %
        <Input
          type="number"
          inputMode="decimal"
          min="0"
          max="100"
          step="any"
          aria-label={`Porcentaje de ${etiqueta}`}
          value={pct}
          onChange={(e) => onPct(e.target.value)}
          className="h-7 w-24 text-right text-xs"
        />
      </label>
    </div>
  );
}
