import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const estado = vi.hoisted(() => ({
  valor: {
    items: [] as unknown[],
    total: 0,
    motivo: null as string | null,
    loading: false,
    error: "",
  },
  ultimaLlamada: null as null | Record<string, unknown>,
}));

vi.mock("@/hooks/use-ventas", () => ({
  useFacturasVenta: (params: Record<string, unknown>) => {
    estado.ultimaLlamada = params;
    return estado.valor;
  },
}));
// El diálogo de la factura usa portal/hook propios y se prueba aparte.
vi.mock("@/components/creditos/detalle-factura-dialog", () => ({
  DetalleFacturaVentaDialog: () => null,
}));

import { BandejaFacturas } from "./bandeja-facturas";

const factura = (over: Record<string, unknown> = {}) => ({
  id: 691477,
  numero: "FVE 25343",
  fecha: "2025-07-08T00:00:00.000Z",
  bruto: 5300000,
  dscto: 0,
  neto: 5300000,
  total: 6307000,
  clienteRowId: 7,
  clienteNombre: "ARCOLOR S.A.S.",
  clienteNit: "811010410",
  vendedorRowId: 3,
  vendedorNombre: "JARAMILLO TORO LUZ ENIDH",
  ...over,
});

beforeEach(() => {
  estado.valor = { items: [], total: 0, motivo: null, loading: false, error: "" };
  estado.ultimaLlamada = null;
});

describe("BandejaFacturas", () => {
  it("lista cada factura con número, cliente, vendedor, fecha (sin desfase de zona) y valor", () => {
    estado.valor = { ...estado.valor, items: [factura()], total: 64679 };
    const html = renderToStaticMarkup(<BandejaFacturas />);
    expect(html).toContain("FVE 25343");
    expect(html).toContain("ARCOLOR S.A.S.");
    expect(html).toContain("JARAMILLO TORO LUZ ENIDH");
    expect(html).toContain("8/7/2025");
    expect(html).toContain("Valor facturado");
    // La columna muestra el total facturado (con IVA), no bruto − descuento.
    expect(html).toContain("6.307.000");
    expect(html).not.toContain("5.300.000");
    expect(html).toContain("64.679 facturas");
    expect(html).toContain("Página 1 de 2.588");
  });

  it("una factura sin consecutivo muestra su id y una sin cliente lo indica", () => {
    estado.valor = {
      ...estado.valor,
      items: [factura({ numero: null, clienteNombre: null, vendedorNombre: null })],
      total: 1,
    };
    const html = renderToStaticMarkup(<BandejaFacturas />);
    expect(html).toContain("Doc. 691477");
    expect(html).toContain("Sin cliente");
  });

  it("sin facturas: mensaje vacío; con error o Siesa caído: el mensaje, no una tabla vacía", () => {
    expect(renderToStaticMarkup(<BandejaFacturas />)).toContain("Sin facturas todavía.");

    estado.valor = { ...estado.valor, motivo: "No fue posible conectar con Siesa." };
    expect(renderToStaticMarkup(<BandejaFacturas />)).toContain(
      "No fue posible conectar con Siesa.",
    );

    estado.valor = { ...estado.valor, motivo: null, error: "Error de red" };
    expect(renderToStaticMarkup(<BandejaFacturas />)).toContain("Error de red");
  });

  it("consulta la primera página de 25 y, sin filtros, no manda parámetros extra", () => {
    renderToStaticMarkup(<BandejaFacturas />);
    expect(estado.ultimaLlamada).toMatchObject({ page: 1, pageSize: 25, filtros: {} });
    expect(estado.ultimaLlamada?.search).toBeUndefined();
  });
});
