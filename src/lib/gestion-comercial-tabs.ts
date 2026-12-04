import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";

export type TabGestion = "todos" | "cotizacion" | "proforma" | "pedido" | "factura";

export interface DefinicionTabGestion {
  value: TabGestion;
  label: string;
  /** Se exigen TODOS los permisos listados para ver la pestaña. */
  permisos?: string[];
}

/**
 * Gestión Comercial muestra Proformas, Pedidos y Facturas (cada una con su propio permiso).
 * Facturas son las facturas de VENTA de Siesa (ventas.ver); facturas.ver es del módulo de
 * facturas de proveedores y no se usa aquí.
 */
export const TABS_GESTION: DefinicionTabGestion[] = [
  { value: "proforma", label: "Proformas", permisos: [PERMISOS_SISTEMA.PROFORMAS_VER] },
  { value: "pedido", label: "Pedidos", permisos: [PERMISOS_SISTEMA.PEDIDOS_COMERCIALES_VER] },
  { value: "factura", label: "Facturas", permisos: [PERMISOS_SISTEMA.VENTAS_VER] },
];

/** Valor de ?tab= en la URL -> pestaña interna (p. ej. /comercial/gestion?tab=pedidos). */
export function tabDesdeUrl(valor: unknown): TabGestion | undefined {
  switch (valor) {
    case "todos":
      return "todos";
    case "cotizaciones":
      return "cotizacion";
    case "proformas":
      return "proforma";
    case "pedidos":
      return "pedido";
    case "facturas":
      return "factura";
    default:
      return undefined;
  }
}

/** Pestaña interna -> valor de ?tab= (inverso de tabDesdeUrl), para reflejarla en la URL. */
export function tabAUrl(tab: TabGestion): string {
  switch (tab) {
    case "cotizacion":
      return "cotizaciones";
    case "proforma":
      return "proformas";
    case "pedido":
      return "pedidos";
    case "factura":
      return "facturas";
    default:
      return "todos";
  }
}

export function tabsVisibles(tienePermiso: (permiso: string) => boolean): DefinicionTabGestion[] {
  return TABS_GESTION.filter((t) => !t.permisos || t.permisos.every(tienePermiso));
}

/** Pestaña realmente activa: si la pedida no es visible para el usuario, la primera visible. */
export function tabEfectiva(pedida: TabGestion, visibles: DefinicionTabGestion[]): TabGestion {
  return visibles.some((t) => t.value === pedida) ? pedida : (visibles[0]?.value ?? "proforma");
}
