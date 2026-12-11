import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ID_CAMPO_TRM } from "@/components/importaciones/validacion-precision-orden";
import { atributosErrorCampo } from "@/components/importaciones/etapas-orden-config";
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
import { type TrmOficial } from "@/hooks/use-importaciones";
import { useCatalogo } from "@/hooks/use-catalogos";
import { money } from "@/lib/data";
import { cn } from "@/lib/utils";
import { type Dispatch, type SetStateAction } from "react";
import { MONEDAS, type FormularioOrden } from "@/components/importaciones/nueva-orden/formulario";

/** Etapa 1: Incoterm, origen, moneda, tasa de cambio y forma de pago. */
export function SeccionCondiciones({
  form,
  setForm,
  mostrarErroresEtapa,
  atributosPrecision,
  incoterms,
  cargandoIncoterms,
  errorIncoterms,
  paises,
  cargandoPaises,
  errorPaises,
  formasPago,
  cargandoFormasPago,
  errorFormasPago,
  trmOficial,
  cargandoTrm,
  trmDifiereMucho,
  diferenciaTrm,
  handleObtenerTrmOficial,
}: {
  form: FormularioOrden;
  setForm: Dispatch<SetStateAction<FormularioOrden>>;
  mostrarErroresEtapa: boolean;
  atributosPrecision: (id: string) => ReturnType<typeof atributosErrorCampo>;
  incoterms: ReturnType<typeof useCatalogo>["data"];
  cargandoIncoterms: boolean;
  errorIncoterms: ReturnType<typeof useCatalogo>["error"];
  paises: ReturnType<typeof useCatalogo>["data"];
  cargandoPaises: boolean;
  errorPaises: ReturnType<typeof useCatalogo>["error"];
  formasPago: ReturnType<typeof useCatalogo>["data"];
  cargandoFormasPago: boolean;
  errorFormasPago: ReturnType<typeof useCatalogo>["error"];
  trmOficial: TrmOficial | null;
  cargandoTrm: boolean;
  trmDifiereMucho: boolean;
  diferenciaTrm: number;
  handleObtenerTrmOficial: () => void;
}) {
  return (
    <>
      {/* Condiciones comerciales */}
      <section className="space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
          Condiciones comerciales
        </h3>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-700">Incoterm *</Label>
            <Select
              value={form.incoterm}
              disabled={cargandoIncoterms}
              onValueChange={(val) => setForm({ ...form, incoterm: val })}
            >
              <SelectTrigger className="h-9 text-xs border-slate-300 bg-white">
                <SelectValue placeholder={cargandoIncoterms ? "Cargando..." : undefined} />
              </SelectTrigger>
              <SelectContent className="bg-white border-slate-200">
                {incoterms.map((i) => (
                  <SelectItem key={i.id} value={i.clave} className="text-xs">
                    {i.clave}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errorIncoterms && (
              <p className="text-xs text-estado-danger-fg">
                No se pudieron cargar los Incoterms: {errorIncoterms}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-700">Lugar pactado</Label>
            <Input
              placeholder="Ej: Shanghai, China"
              value={form.lugarPactado}
              onChange={(e) => setForm({ ...form, lugarPactado: e.target.value })}
              className="h-9 text-xs border-slate-300"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-700">
              País de origen de la mercancía *
            </Label>
            <Select
              value={form.paisOrigen || undefined}
              disabled={cargandoPaises}
              onValueChange={(val) => setForm({ ...form, paisOrigen: val })}
            >
              <SelectTrigger
                className={cn(
                  "h-9 text-xs border-slate-300 bg-white",
                  mostrarErroresEtapa &&
                    !form.paisOrigen &&
                    "border-estado-danger-border focus-visible:ring-red-300",
                )}
              >
                <SelectValue
                  placeholder={cargandoPaises ? "Cargando..." : "Selecciona un país..."}
                />
              </SelectTrigger>
              <SelectContent className="bg-white border-slate-200 max-h-64">
                {paises.map((p) => (
                  <SelectItem key={p.id} value={p.clave} className="text-xs">
                    {p.etiqueta}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {mostrarErroresEtapa && !form.paisOrigen && (
              <p className="text-xs text-estado-danger-fg">El país de origen es obligatorio.</p>
            )}
            {errorPaises && (
              <p className="text-xs text-estado-danger-fg">
                No se pudieron cargar los países: {errorPaises}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-700">Moneda *</Label>
            <Select value={form.moneda} onValueChange={(val) => setForm({ ...form, moneda: val })}>
              <SelectTrigger className="h-9 text-xs border-slate-300 bg-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-white border-slate-200">
                {MONEDAS.map((m) => (
                  <SelectItem key={m} value={m} className="text-xs">
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-1">
          <Label className="text-xs font-semibold text-slate-700">
            Tasa de cambio pactada (COP) *
          </Label>
          <div className="flex items-center gap-2">
            <Input
              id={ID_CAMPO_TRM}
              {...atributosPrecision(ID_CAMPO_TRM)}
              type="number"
              step="0.01"
              required
              value={form.trmPactada}
              onChange={(e) =>
                setForm({
                  ...form,
                  trmPactada: Number(e.target.value),
                  // Editar el valor a mano ya no es "Oficial" — nunca se
                  // sobrescribe en silencio, pero tampoco se deja una
                  // fuente desactualizada mostrando lo contrario.
                  tasaCambioFuente: "Pactada",
                })
              }
              className="h-9 text-xs border-slate-300 aria-invalid:border-red-400 aria-invalid:focus-visible:ring-red-300"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={cargandoTrm}
              onClick={handleObtenerTrmOficial}
              className="h-9 shrink-0 gap-1.5 text-xs font-semibold"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", cargandoTrm && "animate-spin")} />
              {cargandoTrm ? "Consultando..." : "TRM oficial del día"}
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <Label className="text-xs font-medium text-slate-500">Fecha de la tasa</Label>
              <Input
                type="date"
                value={form.tasaCambioFecha}
                onChange={(e) => setForm({ ...form, tasaCambioFecha: e.target.value })}
                className="h-8 text-xs border-slate-300"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium text-slate-500">Fuente</Label>
              <Select
                value={form.tasaCambioFuente || undefined}
                onValueChange={(val) =>
                  setForm({
                    ...form,
                    tasaCambioFuente: val as typeof form.tasaCambioFuente,
                  })
                }
              >
                <SelectTrigger className="h-8 text-xs border-slate-300 bg-white">
                  <SelectValue placeholder="Selecciona..." />
                </SelectTrigger>
                <SelectContent className="bg-white border-slate-200">
                  <SelectItem value="Oficial" className="text-xs">
                    Oficial
                  </SelectItem>
                  <SelectItem value="Pactada" className="text-xs">
                    Pactada
                  </SelectItem>
                  <SelectItem value="Manual" className="text-xs">
                    Manual
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          {trmOficial && (
            <p
              className={cn(
                "flex items-center gap-1 text-xs",
                trmDifiereMucho ? "text-slate-900 font-semibold" : "text-slate-500",
              )}
            >
              {trmDifiereMucho && <AlertTriangle className="h-3 w-3 shrink-0" />}
              TRM oficial vigente: {money(trmOficial.valor, "COP")}
              {trmDifiereMucho &&
                ` · difiere ${(diferenciaTrm * 100).toFixed(1)}% de la pactada — verifica que sea correcto.`}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-700">Forma de Pago</Label>
            <Select
              value={form.formaPago || undefined}
              disabled={cargandoFormasPago}
              onValueChange={(val) => setForm({ ...form, formaPago: val })}
            >
              <SelectTrigger className="h-9 text-xs border-slate-300 bg-white">
                <SelectValue placeholder={cargandoFormasPago ? "Cargando..." : "Selecciona..."} />
              </SelectTrigger>
              <SelectContent className="bg-white border-slate-200">
                {formasPago.map((f) => (
                  <SelectItem key={f.id} value={f.clave} className="text-xs">
                    {f.etiqueta}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errorFormasPago && (
              <p className="text-xs text-estado-danger-fg">
                No se pudieron cargar las formas de pago: {errorFormasPago}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-semibold text-slate-700">Condición de pago</Label>
            <Input
              placeholder="Ej: 50% anticipo / 50% contra BL"
              value={form.condicionPago}
              onChange={(e) => setForm({ ...form, condicionPago: e.target.value })}
              className="h-9 text-xs border-slate-300"
            />
          </div>
        </div>
        <div className="space-y-1">
          <Label className="text-xs font-semibold text-slate-700">Detalle de pago</Label>
          <Textarea
            value={form.detallePago}
            onChange={(e) => setForm({ ...form, detallePago: e.target.value })}
            className="text-xs border-slate-300"
            rows={2}
          />
        </div>
      </section>
    </>
  );
}
