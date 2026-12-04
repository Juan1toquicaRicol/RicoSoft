import { describe, expect, it } from "vitest";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { tabAUrl, tabDesdeUrl, tabEfectiva, tabsVisibles } from "./gestion-comercial-tabs";

const con =
  (...permisos: string[]) =>
  (p: string) =>
    permisos.includes(p);
const valores = (visibles: ReturnType<typeof tabsVisibles>) => visibles.map((t) => t.value);

describe("pestañas de Gestión Comercial", () => {
  it("existen Proformas y Pedidos, cada una con su permiso", () => {
    const ambas = tabsVisibles(
      con(PERMISOS_SISTEMA.PROFORMAS_VER, PERMISOS_SISTEMA.PEDIDOS_COMERCIALES_VER),
    );
    expect(valores(ambas)).toEqual(["proforma", "pedido"]);
    expect(ambas.map((t) => t.label)).toEqual(["Proformas", "Pedidos"]);

    expect(valores(tabsVisibles(con(PERMISOS_SISTEMA.PROFORMAS_VER)))).toEqual(["proforma"]);
    expect(valores(tabsVisibles(con(PERMISOS_SISTEMA.PEDIDOS_COMERCIALES_VER)))).toEqual([
      "pedido",
    ]);
  });

  it("sin proformas.ver ni pedidos_comerciales.ver no hay pestañas (cotizaciones ya no existe)", () => {
    expect(valores(tabsVisibles(con(PERMISOS_SISTEMA.COTIZACIONES_VER)))).toEqual([]);
  });

  it("tabAUrl es el inverso de tabDesdeUrl (para conservar la pestaña al volver)", () => {
    for (const t of ["todos", "cotizacion", "proforma", "pedido", "factura"] as const) {
      expect(tabDesdeUrl(tabAUrl(t))).toBe(t);
    }
    expect(tabAUrl("pedido")).toBe("pedidos");
    expect(tabAUrl("factura")).toBe("facturas");
  });

  it("Facturas (de venta) exige ventas.ver, no facturas.ver (que es de proveedores)", () => {
    const conVentas = tabsVisibles(
      con(
        PERMISOS_SISTEMA.PROFORMAS_VER,
        PERMISOS_SISTEMA.PEDIDOS_COMERCIALES_VER,
        PERMISOS_SISTEMA.VENTAS_VER,
      ),
    );
    expect(valores(conVentas)).toEqual(["proforma", "pedido", "factura"]);
    expect(conVentas.map((t) => t.label)).toEqual(["Proformas", "Pedidos", "Facturas"]);

    const soloFacturasProveedor = tabsVisibles(
      con(PERMISOS_SISTEMA.PROFORMAS_VER, PERMISOS_SISTEMA.FACTURAS_VER),
    );
    expect(valores(soloFacturasProveedor)).toEqual(["proforma"]);
  });

  it("la pestaña Facturas sin ventas.ver cae a la primera visible", () => {
    const sinVentas = tabsVisibles(con(PERMISOS_SISTEMA.PEDIDOS_COMERCIALES_VER));
    expect(tabEfectiva("factura", sinVentas)).toBe("pedido");
    expect(tabDesdeUrl("facturas")).toBe("factura");
  });

  it("?tab= (URL) se interpreta; valores desconocidos se ignoran", () => {
    expect(tabDesdeUrl("proformas")).toBe("proforma");
    expect(tabDesdeUrl("pedidos")).toBe("pedido");
    expect(tabDesdeUrl("comprometido")).toBeUndefined();
    expect(tabDesdeUrl(undefined)).toBeUndefined();
  });

  it("una pestaña no visible cae a la primera visible", () => {
    const soloProformas = tabsVisibles(con(PERMISOS_SISTEMA.PROFORMAS_VER));
    expect(tabEfectiva("pedido", soloProformas)).toBe("proforma");
    expect(tabEfectiva("cotizacion", soloProformas)).toBe("proforma");
    expect(tabEfectiva("todos", soloProformas)).toBe("proforma");

    const soloPedidos = tabsVisibles(con(PERMISOS_SISTEMA.PEDIDOS_COMERCIALES_VER));
    expect(tabEfectiva("proforma", soloPedidos)).toBe("pedido");
    expect(tabEfectiva("pedido", soloPedidos)).toBe("pedido");
  });
});
