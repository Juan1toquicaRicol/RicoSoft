import { itemVacio, type ItemFormulario } from "@/components/importaciones/nueva-orden/formulario";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Button } from "@/components/ui/button";
import { idCampoItem } from "@/components/importaciones/validacion-precision-orden";
import { atributosErrorCampo } from "@/components/importaciones/etapas-orden-config";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { useBuscarItemsSiesa, type ItemBusquedaSiesa } from "@/hooks/use-importaciones";
import { useCatalogo } from "@/hooks/use-catalogos";
import { money, formatCantidadPeso } from "@/lib/data";
import { cn } from "@/lib/utils";

/** La unidad que trae Siesa es texto libre del ERP (ej. "Kg", "UN", "Ton") —
 * solo se autocompleta si coincide EXACTO (sin distinguir mayúsculas) con
 * una de nuestras unidades válidas (catálogo UNIDAD_MEDIDA); si no, se deja
 * para elegir a mano en vez de forzar un valor que luego el backend
 * rechazaría (400). */
function mapearUnidadSiesa(unidad: string | null, unidadesValidas: string[]): string | undefined {
  if (!unidad) return undefined;
  return unidadesValidas.find((u) => u.toLowerCase() === unidad.trim().toLowerCase());
}

/**
 * Autocompletado de la Descripción de un ítem de la orden, contra el
 * maestro de ítems de Siesa (mismo dato que ya consulta Configuración →
 * Clasificación de Ítems y Ventas → Disponibilidad). A propósito NO es un
 * <Combobox> (select estricto, solo acepta lo que está en la lista): un
 * ítem de una orden internacional puede no existir todavía en Siesa (un
 * producto nuevo comprado por primera vez), así que el usuario SIEMPRE
 * puede seguir escribiendo texto libre — las sugerencias son una ayuda para
 * autocompletar referencia/unidad, nunca una restricción. Si el tenant no
 * tiene Siesa configurado, se comporta exactamente como el <Input> plano de
 * antes (cero regresión).
 */
function ItemDescripcionAutocomplete({
  value,
  onChange,
  onSeleccionar,
  invalid,
}: {
  value: string;
  onChange: (texto: string) => void;
  onSeleccionar: (item: ItemBusquedaSiesa) => void;
  invalid?: boolean;
}) {
  const { opciones, loading, disponible, buscar } = useBuscarItemsSiesa();
  const [open, setOpen] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleChange = (texto: string) => {
    onChange(texto);
    if (!disponible) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (texto.trim().length < 2) {
      setOpen(false);
      return;
    }
    debounceRef.current = setTimeout(() => {
      buscar(texto);
      setOpen(true);
    }, 300);
  };

  return (
    <Popover open={open && disponible} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <Input
          required
          value={value}
          onChange={(e) => handleChange(e.target.value)}
          onFocus={() => {
            if (disponible && opciones.length > 0) setOpen(true);
          }}
          placeholder={disponible ? "Escribe para buscar en Siesa..." : undefined}
          className={cn(
            "h-8 text-xs border-slate-300",
            invalid && !value && "border-estado-danger-border focus-visible:ring-red-300",
          )}
        />
      </PopoverAnchor>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-anchor-width) p-1 bg-white border-slate-200"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-3 text-xs text-slate-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Buscando en Siesa...
          </div>
        ) : opciones.length === 0 ? (
          <p className="px-2 py-2 text-xs text-slate-500">
            Ningún ítem de Siesa coincide — puedes seguir escribiendo libremente.
          </p>
        ) : (
          <ul className="max-h-56 overflow-y-auto">
            {opciones.map((op) => (
              <li key={op.itemRowId}>
                <button
                  type="button"
                  onClick={() => {
                    onSeleccionar(op);
                    setOpen(false);
                  }}
                  className="w-full rounded-sm px-2 py-1.5 text-left text-xs hover:bg-slate-100"
                >
                  <p className="font-semibold text-slate-800 truncate">{op.descripcion || "—"}</p>
                  <p className="text-slate-500 truncate">
                    {[op.referencia, op.unidadMedida].filter(Boolean).join(" · ")}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Etapa 2: ítems de la orden. */
export function EtapaItems({
  items,
  setItems,
  moneda,
  mostrarErroresEtapa,
  atributosPrecision,
  unidadesMedida,
  cargandoUnidadesMedida,
  errorUnidadesMedida,
}: {
  items: ItemFormulario[];
  setItems: Dispatch<SetStateAction<ItemFormulario[]>>;
  moneda: string;
  mostrarErroresEtapa: boolean;
  atributosPrecision: (id: string) => ReturnType<typeof atributosErrorCampo>;
  unidadesMedida: ReturnType<typeof useCatalogo>["data"];
  cargandoUnidadesMedida: boolean;
  errorUnidadesMedida: ReturnType<typeof useCatalogo>["error"];
}) {
  return (
    <>
      {/* Ítems */}
      <section className="space-y-2">
        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Ítems</h3>
        <div className="flex items-center justify-between">
          <Label className="text-xs font-semibold text-slate-700">Ítems de la Orden *</Label>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => setItems([...items, { ...itemVacio }])}
            className="h-7 text-xs font-bold"
          >
            <Plus className="h-3 w-3 mr-1" /> Agregar ítem
          </Button>
        </div>
        <p className="text-xs text-slate-500">
          <strong>Cantidad</strong>: cantidad comercial comprada en la unidad seleccionada (define
          el subtotal y el costo unitario). <strong>Peso total (Kg)</strong>: peso físico del ítem
          completo — un dato aparte que no cambia la cantidad comercial (ej. "500 SACOS de 25 Kg
          c/u" es Cantidad = 500, Unidad = SACO25KG, Peso total = 12.500 Kg).
        </p>
        <div className="rounded-md border border-slate-200 overflow-x-auto">
          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow className="hover:bg-slate-50">
                <TableHead className="text-slate-600 font-bold px-2 py-2 w-28">
                  Referencia
                </TableHead>
                <TableHead className="text-slate-600 font-bold px-2 py-2">Descripción</TableHead>
                <TableHead className="text-slate-600 font-bold px-2 py-2 w-28">
                  Ref. proveedor
                </TableHead>
                <TableHead className="text-slate-600 font-bold px-2 py-2 w-24">
                  Unidad comercial
                </TableHead>
                <TableHead className="text-slate-600 font-bold px-2 py-2 w-20">Cantidad</TableHead>
                <TableHead className="text-slate-600 font-bold px-2 py-2 w-24">
                  Peso total (Kg)
                </TableHead>
                <TableHead className="text-slate-600 font-bold px-2 py-2 w-28">
                  FOB unitario
                </TableHead>
                <TableHead className="text-slate-600 font-bold px-2 py-2 w-28 text-right">
                  Subtotal
                </TableHead>
                <TableHead className="w-8" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item, idx) => {
                const filaInvalida =
                  mostrarErroresEtapa &&
                  (!item.descripcion || !item.unidadMedida || Number(item.cantidad) <= 0);
                const subtotal = Number(item.cantidad || 0) * Number(item.valorUnitarioFob || 0);
                return (
                  <TableRow key={idx}>
                    <TableCell className="px-2 py-1.5">
                      <Input
                        placeholder="Ej: HUNH1024"
                        value={item.referencia ?? ""}
                        onChange={(e) => {
                          const next = [...items];
                          next[idx] = {
                            ...next[idx],
                            referencia: e.target.value,
                            itemRowId: null,
                          };
                          setItems(next);
                        }}
                        className="h-8 text-xs border-slate-300"
                      />
                    </TableCell>
                    <TableCell className="px-2 py-1.5">
                      <div className="flex items-center gap-1.5">
                        <ItemDescripcionAutocomplete
                          value={item.descripcion}
                          invalid={filaInvalida}
                          onChange={(texto) => {
                            const next = [...items];
                            next[idx] = {
                              ...next[idx],
                              descripcion: texto,
                              itemRowId: null,
                              _origen: "manual",
                            };
                            setItems(next);
                          }}
                          onSeleccionar={(op) => {
                            const unidad = mapearUnidadSiesa(
                              op.unidadMedida,
                              unidadesMedida.map((opcion) => opcion.clave),
                            );
                            const next = [...items];
                            next[idx] = {
                              ...next[idx],
                              descripcion: op.descripcion || next[idx].descripcion,
                              referencia: op.referencia ?? "",
                              itemRowId: unidad ? op.itemRowId : null,
                              unidadMedida: unidad ?? next[idx].unidadMedida,
                              _origen: "siesa",
                            };
                            setItems(next);
                          }}
                        />
                      </div>
                    </TableCell>
                    <TableCell className="px-2 py-1.5">
                      <Input
                        placeholder="Ref. del proveedor"
                        value={item.referenciaProveedor ?? ""}
                        onChange={(e) => {
                          const next = [...items];
                          next[idx] = {
                            ...next[idx],
                            referenciaProveedor: e.target.value,
                          };
                          setItems(next);
                        }}
                        className="h-8 text-xs border-slate-300"
                      />
                    </TableCell>
                    <TableCell className="px-2 py-1.5">
                      <Select
                        value={item.unidadMedida ?? undefined}
                        disabled={cargandoUnidadesMedida}
                        onValueChange={(val) => {
                          const next = [...items];
                          next[idx] = {
                            ...next[idx],
                            unidadMedida: val,
                            itemRowId: null,
                          };
                          setItems(next);
                        }}
                      >
                        <SelectTrigger
                          className={cn(
                            "h-8 text-xs border-slate-300 bg-white",
                            filaInvalida &&
                              !item.unidadMedida &&
                              "border-estado-danger-border focus-visible:ring-red-300",
                          )}
                        >
                          <SelectValue placeholder={cargandoUnidadesMedida ? "Cargando..." : "—"} />
                        </SelectTrigger>
                        <SelectContent className="bg-white border-slate-200">
                          {unidadesMedida.map((u) => (
                            <SelectItem key={u.id} value={u.clave} className="text-xs">
                              {u.clave}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {errorUnidadesMedida && (
                        <p className="mt-0.5 text-xs text-estado-danger-fg">
                          Error cargando unidades.
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="px-2 py-1.5">
                      <Input
                        id={idCampoItem(idx, "cantidad")}
                        {...atributosPrecision(idCampoItem(idx, "cantidad"))}
                        type="number"
                        step="0.01"
                        required
                        value={item.cantidad}
                        onChange={(e) => {
                          const next = [...items];
                          next[idx] = { ...next[idx], cantidad: Number(e.target.value) };
                          setItems(next);
                        }}
                        className={cn(
                          "h-8 text-xs border-slate-300 aria-invalid:border-red-400 aria-invalid:focus-visible:ring-red-300",
                          filaInvalida &&
                            Number(item.cantidad) <= 0 &&
                            "border-estado-danger-border focus-visible:ring-red-300",
                        )}
                      />
                    </TableCell>
                    <TableCell className="px-2 py-1.5">
                      <Input
                        id={idCampoItem(idx, "peso")}
                        {...atributosPrecision(idCampoItem(idx, "peso"))}
                        type="number"
                        step="0.01"
                        value={item.pesoKg ?? ""}
                        onChange={(e) => {
                          const next = [...items];
                          next[idx] = {
                            ...next[idx],
                            pesoKg: e.target.value === "" ? undefined : Number(e.target.value),
                          };
                          setItems(next);
                        }}
                        className="h-8 text-xs border-slate-300 aria-invalid:border-red-400 aria-invalid:focus-visible:ring-red-300"
                      />
                      {!!item.pesoKg && !!item.cantidad && (
                        <p className="mt-0.5 whitespace-nowrap text-xs text-slate-500">
                          {item.cantidad} {item.unidadMedida || "und."} ={" "}
                          {formatCantidadPeso(Number(item.pesoKg), "KG")}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="px-2 py-1.5">
                      <Input
                        id={idCampoItem(idx, "fob")}
                        {...atributosPrecision(idCampoItem(idx, "fob"))}
                        type="number"
                        step="0.01"
                        required
                        value={item.valorUnitarioFob}
                        onChange={(e) => {
                          const next = [...items];
                          next[idx] = {
                            ...next[idx],
                            valorUnitarioFob: Number(e.target.value),
                          };
                          setItems(next);
                        }}
                        className={cn(
                          "h-8 text-xs border-slate-300 aria-invalid:border-red-400 aria-invalid:focus-visible:ring-red-300",
                          mostrarErroresEtapa &&
                            Number(item.valorUnitarioFob) < 0 &&
                            "border-estado-danger-border focus-visible:ring-red-300",
                        )}
                      />
                    </TableCell>
                    <TableCell className="px-2 py-1.5 text-right text-xs font-semibold text-slate-700 whitespace-nowrap">
                      {money(subtotal, moneda)}
                    </TableCell>
                    <TableCell className="px-2 py-1.5 text-right">
                      {items.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Quitar ítem ${idx + 1}`}
                          onClick={() => setItems(items.filter((_, i) => i !== idx))}
                          className="text-slate-500 hover:text-slate-900"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </section>
    </>
  );
}
