import { type CorreoBandejaDetalle } from "@/hooks/use-importaciones-bandeja";
import { Combobox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useProveedorBusqueda } from "@/hooks/use-proveedores";
import { cn } from "@/lib/utils";
import { type Dispatch, type SetStateAction } from "react";
import { type FormularioOrden } from "@/components/importaciones/nueva-orden/formulario";

/** Etapa 1: identificación de la orden y proveedor. */
export function SeccionProveedor({
  form,
  setForm,
  numeroEstimado,
  cargandoConsecutivo,
  mostrarErroresEtapa,
  proveedorNoCatalogado,
  setProveedorNoCatalogado,
  proveedorCatalogado,
  proveedorOpciones,
  buscarProveedores,
  buscandoProveedores,
  origenCorreo,
}: {
  form: FormularioOrden;
  setForm: Dispatch<SetStateAction<FormularioOrden>>;
  numeroEstimado: string;
  cargandoConsecutivo: boolean;
  mostrarErroresEtapa: boolean;
  proveedorNoCatalogado: boolean;
  setProveedorNoCatalogado: (valor: boolean) => void;
  proveedorCatalogado: boolean;
  proveedorOpciones: ReturnType<typeof useProveedorBusqueda>["opciones"];
  buscarProveedores: ReturnType<typeof useProveedorBusqueda>["buscar"];
  buscandoProveedores: boolean;
  origenCorreo?: CorreoBandejaDetalle;
}) {
  return (
    <>
      {/* Identificación */}
      <section className="space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Identificación</h3>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-700">Número de Orden</Label>
            <Input
              readOnly
              disabled
              value={cargandoConsecutivo ? "Calculando…" : numeroEstimado || "Se asigna al guardar"}
              className="h-9 text-xs border-slate-300 bg-slate-50 font-semibold"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-700">Fecha de Orden *</Label>
            <Input
              type="date"
              required
              value={form.fechaOrden}
              onChange={(e) => setForm({ ...form, fechaOrden: e.target.value })}
              className={cn(
                "h-9 text-xs border-slate-300",
                mostrarErroresEtapa &&
                  !form.fechaOrden &&
                  "border-estado-danger-border focus-visible:ring-red-300",
              )}
            />
          </div>
        </div>
      </section>

      {/* Proveedor */}
      <section className="space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Proveedor</h3>
        <div className="space-y-1">
          <Label className="text-xs font-semibold text-slate-700">Proveedor catalogado</Label>
          <Combobox
            value={proveedorNoCatalogado ? "" : form.proveedorId}
            onValueChange={(val) => {
              const seleccionado = proveedorOpciones.find((p) => p.id === val);
              setProveedorNoCatalogado(false);
              setForm({
                ...form,
                proveedorId: val,
                proveedorNombreCatalogado: seleccionado?.nombre ?? "",
                // Solo sugiere el país configurado en el proveedor si el
                // usuario todavía no eligió uno a mano — nunca pisa una
                // elección ya hecha.
                paisOrigen:
                  !form.paisOrigen && seleccionado?.paisOrigen
                    ? seleccionado.paisOrigen
                    : form.paisOrigen,
              });
            }}
            placeholder="Buscar proveedor por nombre o NIT..."
            searchPlaceholder="Buscar por nombre o NIT..."
            emptyText="Ningún proveedor coincide con el catálogo (SIESA/RicoSoft)."
            onSearchChange={buscarProveedores}
            loadingOptions={buscandoProveedores}
            selectedLabel={
              !proveedorNoCatalogado ? form.proveedorNombreCatalogado || undefined : undefined
            }
            disabled={proveedorNoCatalogado || !!origenCorreo}
            options={proveedorOpciones.map((p) => ({
              value: p.id,
              label: `${p.nombre} (NIT ${p.nit})`,
            }))}
            className="h-9"
          />
        </div>

        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
          <input
            type="checkbox"
            checked={proveedorNoCatalogado}
            disabled={!!origenCorreo}
            onChange={(e) => {
              const marcado = e.target.checked;
              setProveedorNoCatalogado(marcado);
              if (marcado) {
                setForm({ ...form, proveedorId: "", proveedorNombreCatalogado: "" });
              }
            }}
            className="h-3.5 w-3.5"
          />
          No catalogado / proveedor externo
        </label>

        {proveedorCatalogado ? (
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-700">
              Nombre del Proveedor{" "}
              <span className="font-normal text-slate-500">(autocompletado)</span>
            </Label>
            <Input
              disabled
              value={form.proveedorNombreCatalogado}
              className="h-9 text-xs border-slate-300 bg-slate-50 text-slate-500"
            />
          </div>
        ) : (
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-700">
              Nombre del Proveedor no catalogado *
            </Label>
            <Input
              required
              disabled={!proveedorNoCatalogado}
              placeholder='Marca "No catalogado / proveedor externo" para escribirlo'
              value={form.proveedorExtranjero}
              onChange={(e) => setForm({ ...form, proveedorExtranjero: e.target.value })}
              className={cn(
                "h-9 text-xs border-slate-300 disabled:bg-slate-50 disabled:text-slate-400",
                mostrarErroresEtapa &&
                  proveedorNoCatalogado &&
                  !form.proveedorExtranjero &&
                  "border-estado-danger-border focus-visible:ring-red-300",
              )}
            />
          </div>
        )}
      </section>
    </>
  );
}
