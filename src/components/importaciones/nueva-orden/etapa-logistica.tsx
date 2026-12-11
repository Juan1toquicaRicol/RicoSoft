import { atributosErrorCampo } from "@/components/importaciones/etapas-orden-config";
import { ID_CAMPO_FECHA_REQUERIDA } from "@/components/importaciones/validacion-fechas-orden";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { type Dispatch, type SetStateAction } from "react";
import { type ResponsableImportacionOpcion } from "@/hooks/use-importaciones";
import { type FormularioOrden } from "@/components/importaciones/nueva-orden/formulario";

/** Etapa 3: fecha requerida, responsable y observaciones. */
export function EtapaLogistica({
  form,
  setForm,
  mostrarErroresEtapa,
  fechaRequeridaInvalida,
  responsableOpciones,
  cargandoResponsables,
}: {
  form: FormularioOrden;
  setForm: Dispatch<SetStateAction<FormularioOrden>>;
  mostrarErroresEtapa: boolean;
  fechaRequeridaInvalida: boolean;
  responsableOpciones: ResponsableImportacionOpcion[];
  cargandoResponsables: boolean;
}) {
  return (
    <>
      {/* Logística */}
      <section className="space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Logística</h3>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-700">
              Fecha requerida de llegada
            </Label>
            <Input
              type="date"
              value={form.fechaRequeridaLlegada}
              onChange={(e) => setForm({ ...form, fechaRequeridaLlegada: e.target.value })}
              id={ID_CAMPO_FECHA_REQUERIDA}
              {...atributosErrorCampo(mostrarErroresEtapa, fechaRequeridaInvalida)}
              className="h-9 text-xs border-slate-300 aria-invalid:border-red-400 aria-invalid:focus-visible:ring-red-300"
            />
            {mostrarErroresEtapa && fechaRequeridaInvalida && (
              <p className="text-xs text-estado-danger-fg">
                No puede ser anterior a la fecha de la orden.
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-700">
              Responsable de la importación
            </Label>
            <Select
              value={form.responsableId || undefined}
              onValueChange={(val) => setForm({ ...form, responsableId: val })}
            >
              <SelectTrigger className="h-9 text-xs border-slate-300 bg-white">
                <SelectValue placeholder={cargandoResponsables ? "Cargando..." : "Selecciona..."} />
              </SelectTrigger>
              <SelectContent className="bg-white border-slate-200 max-h-64">
                {responsableOpciones.map((u) => (
                  <SelectItem key={u.id} value={u.id} className="text-xs">
                    {u.nombre}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-slate-500">
              No reemplaza a quien crea/audita la orden — solo indica quién la gestiona.
            </p>
          </div>
        </div>
      </section>

      {/* Observaciones */}
      <section className="space-y-1">
        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Observaciones</h3>
        <Textarea
          value={form.observaciones}
          onChange={(e) => setForm({ ...form, observaciones: e.target.value })}
          className="text-xs border-slate-300"
          rows={2}
        />
      </section>
    </>
  );
}
