import { describe, it, expect } from "vitest";
import { construirHtmlFacturaElectronica } from "./factura-electronica-impresion";
import type { DetalleFacturaSiesa } from "@/hooks/use-creditos";

const fe = {
  mensaje: "EXITO",
  rechazada: false,
  motivoRechazo: null,
  cufe: "abc123",
  numero: "FEV14147",
  fecha: "2026-12-04",
  hora: "14:25:49-05:00",
  nitEmisor: "900215771",
  nitAdquirente: "901029016",
  valorFactura: 7424000,
  valorIva: 1410560,
  valorOtrosImpuestos: 0,
  valorTotal: 8834560,
  urlQr: "https://catalogo-vpfe.dian.gov.co/document/searchqr?documentkey=abc123",
};

const detalle: DetalleFacturaSiesa = {
  disponible: true,
  bruto: 7424000,
  descuento: 0,
  impuestos: 1410560,
  neto: 8834560,
  retenciones: 449152,
  cuentasPorCobrar: 8385408,
  lineas: [
    {
      referencia: "R1",
      descripcion: "Producto <b>x</b>",
      unidadMedida: "KG",
      lote: "L1",
      cantidad: 10,
      precioUnitario: 1000,
      bruto: 10000,
      descuento: 0,
      impuestos: 1900,
      neto: 11900,
    },
  ],
  facturaElectronica: fe,
};

describe("construirHtmlFacturaElectronica", () => {
  it("incluye número FE, CUFE, estado, retenciones y total a cobrar", () => {
    const html = construirHtmlFacturaElectronica({
      detalle,
      numeroSiesa: "FVE FV-1",
      qrDataUrl: "data:image/png;base64,AA",
    });
    expect(html).toContain("FEV14147");
    expect(html).toContain("abc123");
    expect(html).toContain("EXITO");
    expect(html).toContain("449.152");
    expect(html).toContain("8.385.408");
    expect(html).toContain("data:image/png;base64,AA");
  });

  it("escapa el contenido que viene de Siesa", () => {
    const html = construirHtmlFacturaElectronica({ detalle });
    expect(html).not.toContain("<b>x</b>");
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
  });

  it("sin factura electrónica avisa en vez de inventar datos", () => {
    const html = construirHtmlFacturaElectronica({
      detalle: { ...detalle, facturaElectronica: null },
    });
    expect(html).toContain("no tiene registro de factura electrónica");
    expect(html).not.toContain("CUFE:");
  });

  it("no enlaza URLs que no sean de la DIAN", () => {
    const html = construirHtmlFacturaElectronica({
      detalle: { ...detalle, facturaElectronica: { ...fe, urlQr: "https://malo.example.com/x" } },
    });
    expect(html).not.toContain("malo.example.com");
  });
});
