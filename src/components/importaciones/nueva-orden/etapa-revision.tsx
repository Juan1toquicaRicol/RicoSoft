import { CheckCircle2 } from "lucide-react";
import { BloqueVerificacion } from "@/components/importaciones/bloque-verificacion";
import { ETAPAS_ORDEN, type NumeroEtapa } from "@/components/importaciones/etapas-orden-config";
import {
  type ItemFormulario,
  type FormularioOrden,
  type Verificacion,
} from "@/components/importaciones/nueva-orden/formulario";

/** Etapa final: lo pendiente y el resumen antes de registrar. */
export function EtapaRevision({
  errores,
  advertencias,
  recomendaciones,
  irAEtapa,
  nombreProveedorEfectivo,
  form,
  items,
}: {
  errores: Verificacion[];
  advertencias: Verificacion[];
  recomendaciones: Verificacion[];
  irAEtapa: (destino: NumeroEtapa, focoId?: string, mostrarErrores?: boolean) => void;
  nombreProveedorEfectivo: string;
  form: FormularioOrden;
  items: ItemFormulario[];
}) {
  return (
    <section className="space-y-3" aria-label="Revisión de la orden">
      <p className="text-xs text-slate-600">
        Revisa lo pendiente antes de guardar. Al registrar se crea la orden y recién entonces se
        asigna el número definitivo.
      </p>
      {errores.length > 0 ? (
        <BloqueVerificacion
          tono="error"
          titulo="Falta completar antes de poder registrar:"
          items={errores}
          renderItem={(e) => (
            <span className="flex flex-wrap items-center gap-2">
              <span>
                • {e.texto}{" "}
                <span className="text-estado-danger-fg">
                  (Etapa {e.etapa}: {ETAPAS_ORDEN[e.etapa - 1].etiqueta})
                </span>
              </span>
              <button
                type="button"
                onClick={() => irAEtapa(e.etapa, e.focoId, true)}
                className="font-semibold text-blue-700 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                Ir a la etapa
              </button>
            </span>
          )}
        />
      ) : (
        <p className="flex items-center gap-1 text-xs font-semibold text-estado-success-fg">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Sin errores bloqueantes.
        </p>
      )}
      <BloqueVerificacion
        tono="advertencia"
        titulo="Advertencias (puedes continuar igual):"
        items={advertencias}
      />
      <BloqueVerificacion tono="recomendacion" titulo="Recomendaciones" items={recomendaciones} />
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-xs text-slate-700 sm:grid-cols-2">
        <div>
          <dt className="inline text-slate-500">Proveedor: </dt>
          <dd className="inline font-semibold">{nombreProveedorEfectivo || "—"}</dd>
        </div>
        <div>
          <dt className="inline text-slate-500">País de origen: </dt>
          <dd className="inline font-semibold">{form.paisOrigen || "—"}</dd>
        </div>
        <div>
          <dt className="inline text-slate-500">Incoterm: </dt>
          <dd className="inline font-semibold">{form.incoterm || "—"}</dd>
        </div>
        <div>
          <dt className="inline text-slate-500">Ítems: </dt>
          <dd className="inline font-semibold">{items.length}</dd>
        </div>
      </dl>
    </section>
  );
}
