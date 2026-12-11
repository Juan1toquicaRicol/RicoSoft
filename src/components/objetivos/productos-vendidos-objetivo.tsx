import { Columns3, Package } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  useProductosVendidosObjetivo,
  type ProductoVendidoObjetivo,
  type ProductosVendidosObjetivo,
} from "@/hooks/use-objetivos";
import { guardarColumnasVisibles, leerColumnasVisibles } from "@/lib/columnas-visibles";
import { formatCantidad, money } from "@/lib/data";
import { cn } from "@/lib/utils";
import { BloqueCargando } from "@/components/ui/bloque-cargando";

const CABECERA = "text-xs uppercase tracking-wider text-slate-600 font-bold";
const OPCIONES_LIMITE = [10, 20, 50, 100] as const;

const pct = (n: number | null) => (n === null ? "—" : `${n.toFixed(1).replace(".", ",")}%`);

type Totales = NonNullable<ProductosVendidosObjetivo["totales"]>;

interface ColumnaProducto {
  clave: string;
  etiqueta: string;
  derecha?: boolean;
  /** Solo la ve quien tiene permiso de costos. */
  soloCostos?: boolean;
  celda: (p: ProductoVendidoObjetivo) => { contenido: ReactNode; clase?: string };
  total?: (t: Totales) => ReactNode;
}

const COLUMNAS: ColumnaProducto[] = [
  {
    clave: "sublinea",
    etiqueta: "Sublínea",
    celda: (p) => ({ contenido: p.sublinea ?? "—", clase: "font-bold text-slate-900" }),
  },
  {
    clave: "producto",
    etiqueta: "Producto",
    celda: (p) => ({
      contenido: p.descripcion ?? "Producto sin descripción",
      clase: "font-semibold text-slate-800",
    }),
  },
  {
    clave: "linea",
    etiqueta: "Línea",
    celda: (p) => ({ contenido: p.linea ?? "—", clase: "text-slate-600" }),
  },
  {
    clave: "referencia",
    etiqueta: "Referencia",
    celda: (p) => ({ contenido: p.referencia ?? "—", clase: "text-slate-600" }),
  },
  {
    clave: "cantidad",
    etiqueta: "Cantidad",
    derecha: true,
    celda: (p) => ({
      contenido: formatCantidad(p.cantidad, p.unidadMedida),
      clase: "text-slate-700",
    }),
  },
  {
    clave: "neto",
    etiqueta: "Venta neta",
    derecha: true,
    celda: (p) => ({ contenido: money(p.neto), clase: "font-bold text-slate-900" }),
    total: (t) => money(t.neto),
  },
  {
    clave: "participacion",
    etiqueta: "Particip.",
    derecha: true,
    celda: (p) => ({ contenido: pct(p.participacionPct), clase: "text-slate-600" }),
  },
  {
    clave: "costo",
    etiqueta: "Costo",
    derecha: true,
    soloCostos: true,
    celda: (p) => ({
      contenido: p.costo === null ? "—" : money(p.costo),
      clase: "text-slate-700",
    }),
    total: (t) => (t.costo === null ? "—" : money(t.costo)),
  },
  {
    clave: "utilidad",
    etiqueta: "Utilidad",
    derecha: true,
    soloCostos: true,
    celda: (p) => ({
      contenido: p.utilidad === null ? "—" : money(p.utilidad),
      clase: cn(
        "font-semibold",
        (p.utilidad ?? 0) < 0 ? "text-estado-danger-fg" : "text-slate-900",
      ),
    }),
    total: (t) => (t.utilidad === null ? "—" : money(t.utilidad)),
  },
  {
    clave: "margen",
    etiqueta: "Margen",
    derecha: true,
    soloCostos: true,
    celda: (p) => ({
      contenido: pct(p.margenPct),
      clase: cn(
        "font-semibold",
        (p.margenPct ?? 0) < 0 ? "text-estado-danger-fg" : "text-slate-800",
      ),
    }),
    total: (t) => pct(t.margenPct),
  },
];

const CLAVES_COLUMNAS = COLUMNAS.map((c) => c.clave);
/** Por defecto se ven todas, como antes de poder elegir. */
const CLAVE_ALMACENAMIENTO = "ricosoft:objetivos:productos-vendidos:columnas";

/**
 * Los productos más vendidos dentro del período del objetivo (en uno de vendedor, solo lo que
 * facturó ese vendedor): sublínea, producto, línea, cantidad, venta neta, participación y, para
 * quien tenga permiso de costos, costo, utilidad y margen. Valores sin IVA, de Siesa (solo lectura).
 */
export function ProductosVendidosObjetivo({ id }: { id: string }) {
  const [limite, setLimite] = useState<number>(20);
  const { datos, loading, error } = useProductosVendidosObjetivo(id, limite);
  const conCostos = datos.incluyeCostos === true;
  const productos = datos.productos ?? [];
  const totales = datos.totales;

  // La preferencia se lee tras montar (no en el estado inicial) para no desajustar la hidratación.
  const [elegidas, setElegidas] = useState<string[]>(CLAVES_COLUMNAS);
  useEffect(() => {
    setElegidas(leerColumnasVisibles(CLAVE_ALMACENAMIENTO, CLAVES_COLUMNAS, CLAVES_COLUMNAS));
  }, []);
  const disponibles = COLUMNAS.filter((c) => !c.soloCostos || conCostos);
  const visibles = disponibles.filter((c) => elegidas.includes(c.clave));
  const alternar = (clave: string, activa: boolean) => {
    const siguiente = activa ? [...elegidas, clave] : elegidas.filter((c) => c !== clave);
    // Siempre debe quedar al menos una columna visible.
    if (disponibles.filter((c) => siguiente.includes(c.clave)).length === 0) return;
    setElegidas(siguiente);
    guardarColumnasVisibles(CLAVE_ALMACENAMIENTO, siguiente);
  };
  const restablecer = () => {
    setElegidas(CLAVES_COLUMNAS);
    guardarColumnasVisibles(CLAVE_ALMACENAMIENTO, CLAVES_COLUMNAS);
  };
  // Columnas anteriores a la primera con total: ahí va la etiqueta "Total" (si no hay, no se pinta).
  const columnasAntesDelTotal = visibles.findIndex((c) => c.total);

  return (
    <div className="panel bg-white border-slate-200 rounded-lg overflow-hidden shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Package className="h-4 w-4 text-slate-500" /> Productos más vendidos
          </h3>
          <p className="text-xs text-slate-500">
            Ordenados por venta neta en el período del objetivo. Valores sin IVA.
            {totales
              ? ` ${totales.productos} ${totales.productos === 1 ? "producto vendido" : "productos vendidos"}${
                  totales.cantidadProductosMostrados < totales.productos
                    ? `; se muestran ${totales.cantidadProductosMostrados}`
                    : ""
                }.`
              : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5 text-xs">
                <Columns3 className="h-3.5 w-3.5" /> Columnas
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52 bg-white">
              <DropdownMenuLabel className="text-xs text-slate-500">
                Columnas a mostrar
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {disponibles.map((c) => (
                <DropdownMenuCheckboxItem
                  key={c.clave}
                  checked={elegidas.includes(c.clave)}
                  onCheckedChange={(v) => alternar(c.clave, v === true)}
                  onSelect={(e) => e.preventDefault()}
                  className="text-xs"
                >
                  {c.etiqueta}
                </DropdownMenuCheckboxItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem
                checked={false}
                onCheckedChange={restablecer}
                className="text-xs"
              >
                Mostrar todas
              </DropdownMenuCheckboxItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <select
            value={limite}
            onChange={(e) => setLimite(Number(e.target.value))}
            aria-label="Cantidad de productos"
            className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs"
          >
            {OPCIONES_LIMITE.map((n) => (
              <option key={n} value={n}>
                Top {n}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading && productos.length === 0 && (
        <BloqueCargando className="p-5" etiqueta="Cargando..." />
      )}
      {error && <p className="p-5 text-xs text-estado-danger-fg">{error}</p>}
      {!loading && !error && !datos.disponible && (
        <p className="p-5 text-xs text-slate-500">
          {datos.motivo ?? "Productos más vendidos no disponible."}
        </p>
      )}
      {datos.disponible && productos.length === 0 && !loading && (
        <p className="p-5 text-xs text-slate-500">Sin ventas registradas en este período.</p>
      )}
      {datos.disponible && productos.length > 0 && (
        <div className="max-h-[32rem] overflow-auto">
          <Table>
            <TableHeader className="sticky top-0 bg-slate-100">
              <TableRow className="hover:bg-slate-100">
                {visibles.map((c) => (
                  <TableHead key={c.clave} className={cn(CABECERA, c.derecha && "text-right")}>
                    {c.etiqueta}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {productos.map((p) => (
                <TableRow key={p.itemRowId} className="hover:bg-slate-50/80">
                  {visibles.map((c) => {
                    const { contenido, clase } = c.celda(p);
                    return (
                      <TableCell
                        key={c.clave}
                        className={cn("text-xs", c.derecha && "num text-right", clase)}
                      >
                        {contenido}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
            {totales && columnasAntesDelTotal !== -1 && (
              <TableFooter>
                <TableRow className="bg-slate-50 hover:bg-slate-50">
                  {columnasAntesDelTotal > 0 && (
                    <TableCell
                      colSpan={columnasAntesDelTotal}
                      className="text-xs font-bold text-slate-700"
                    >
                      Total del período
                    </TableCell>
                  )}
                  {visibles.slice(columnasAntesDelTotal).map((c) => (
                    <TableCell
                      key={c.clave}
                      className={cn(
                        "text-xs font-bold text-slate-900",
                        c.derecha && "num text-right",
                      )}
                    >
                      {c.total ? c.total(totales) : null}
                    </TableCell>
                  ))}
                </TableRow>
              </TableFooter>
            )}
          </Table>
        </div>
      )}
    </div>
  );
}
