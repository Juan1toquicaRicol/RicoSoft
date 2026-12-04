import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const detalle = vi.hoisted(() => ({
  value: null as null | Record<string, unknown>,
}));

vi.mock("@/hooks/use-creditos", () => ({
  useDetalleFactura: () => ({ detalle: detalle.value, loading: false }),
}));
vi.mock("@/hooks/use-ventas", () => ({
  useDetalleFacturaVenta: () => ({ detalle: detalle.value, loading: false }),
}));
// Radix Dialog usa portal y no se renderiza en SSR: se sustituye por contenedores planos.
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: unknown }) => <div>{children as never}</div>,
  DialogContent: ({ children }: { children: unknown }) => <div>{children as never}</div>,
  DialogHeader: ({ children }: { children: unknown }) => <div>{children as never}</div>,
  DialogTitle: ({ children }: { children: unknown }) => <h2>{children as never}</h2>,
}));

import { DetalleFacturaDialog, DetalleFacturaVentaDialog } from "./detalle-factura-dialog";

const documento = {
  tipoDocto: "FVE",
  prefijo: "FV",
  consecutivo: 1,
} as never;

const linea = (over: Record<string, unknown>) => ({
  referencia: "REF-1",
  descripcion: "Producto",
  unidadMedida: "UN",
  lote: null,
  cantidad: 10,
  precioUnitario: 1000,
  bruto: 10000,
  descuento: 0,
  impuestos: 0,
  neto: 10000,
  ...over,
});

describe("DetalleFacturaDialog: columna Lote", () => {
  it("muestra el lote de cada línea y guion cuando Siesa no lo trae", () => {
    detalle.value = {
      disponible: true,
      fecha: "2026-01-05T00:00:00.000Z",
      bruto: 20000,
      descuento: 0,
      impuestos: 0,
      neto: 20000,
      cuentasPorCobrar: 20000,
      lineas: [linea({ lote: "12102024" }), linea({ referencia: "REF-2", lote: null })],
    };
    const html = renderToStaticMarkup(
      <DetalleFacturaDialog clienteRowId={1} documento={documento} onCerrar={() => {}} />,
    );
    expect(html).toContain("Lote");
    expect(html).toContain("12102024");
    // La línea sin lote muestra guion, no el texto "null".
    expect(html).not.toContain(">null<");
  });
});

describe("DetalleFacturaDialog: retenciones", () => {
  it("muestra las retenciones y el total a cobrar de la factura", () => {
    detalle.value = {
      disponible: true,
      fecha: "2026-01-05T00:00:00.000Z",
      bruto: 7424000,
      descuento: 0,
      impuestos: 1410560,
      neto: 8834560,
      retenciones: 449152,
      cuentasPorCobrar: 8385408,
      lineas: [linea({})],
      facturaElectronica: {
        mensaje: "EXITO",
        rechazada: false,
        motivoRechazo: null,
        cufe: "abc123cufe",
        numero: "FEV14147",
        fecha: "2026-12-04",
        hora: "14:25:49-05:00",
        urlQr: "https://catalogo-vpfe.dian.gov.co/document/searchqr?documentkey=abc123cufe",
      },
    };
    const html = renderToStaticMarkup(
      <DetalleFacturaDialog clienteRowId={1} documento={documento} onCerrar={() => {}} />,
    );
    expect(html).toContain("Retenciones");
    expect(html).toContain("Total a cobrar");
    expect(html).toContain("449.152");
    expect(html).toContain("8.385.408");
    expect(html).toContain("FEV14147");
    expect(html).toContain("abc123cufe");
    expect(html).toContain("Verificar en la DIAN");
    expect(html).toContain("Imprimir");
  });
});

describe("DetalleFacturaVentaDialog: factura abierta desde un lote", () => {
  const detalleVenta = {
    disponible: true,
    numero: "FVE FV-32413",
    clienteNombre: "ARCOLOR S.A.S.",
    clienteNit: "811010410",
    fecha: "2025-07-08T00:00:00.000Z",
    bruto: 1000,
    descuento: 0,
    impuestos: 0,
    neto: 1000,
    cuentasPorCobrar: 1000,
    lineas: [linea({ lote: "12102024" })],
  };

  it("muestra número, cliente y el lote de las líneas", () => {
    detalle.value = detalleVenta;
    const html = renderToStaticMarkup(
      <DetalleFacturaVentaDialog docRowId={691477} onCerrar={() => {}} />,
    );
    expect(html).toContain("Factura FVE FV-32413");
    expect(html).toContain("ARCOLOR S.A.S.");
    expect(html).toContain("811010410");
    expect(html).toContain("12102024");
  });

  it("mientras carga usa el número ya conocido de la lista", () => {
    detalle.value = null;
    const html = renderToStaticMarkup(
      <DetalleFacturaVentaDialog docRowId={691477} titulo="FVE FV-32413" onCerrar={() => {}} />,
    );
    expect(html).toContain("Factura FVE FV-32413");
  });
});
