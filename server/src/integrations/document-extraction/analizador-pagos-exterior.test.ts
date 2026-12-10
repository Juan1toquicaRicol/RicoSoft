import { describe, expect, it } from "vitest";
import { analizarDocumentoImportacion } from "./analizador-documentos-importacion";

// Datos ficticios con la misma disposición que los documentos reales.
const SWIFT = `
Message Type: FIN 103 Single Customer Credit Transfer
20: Sender's Reference
Sender's Reference 900100200300
32A: Val Dte/Curr/Interbnk Settld Amt
Date : 25 November 2026
Currency : USD (US DOLLAR)
Amount : #12.345,67#
59: Beneficiary Customer-Name & Addr
/000111222333
PROVEEDOR DE PRUEBA JOINT STOCK COMPANY
SOME STREET 1
`;

const RECIBO_DIAN = `
Recibo Oficial de Pago Tributos Aduaneros
980. Pago total $ 3599990000000001
Fecha efectiva de la transacción
38,312,000 7000000000001 2 0 2 6 - 1 2 - 0 9 / 1 0 : 4 6 : 3 2
`;

describe("giro al exterior (SWIFT)", () => {
  it("lee valor en USD, fecha, beneficiario y referencia", () => {
    const r = analizarDocumentoImportacion(SWIFT);
    expect(r.clasificacion).toBe("Comprobante de pago");
    expect(r.pago).toEqual({
      valor: 12345.67,
      moneda: "USD",
      fecha: "2026-11-25",
      destinatario: "PROVEEDOR DE PRUEBA JOINT STOCK COMPANY",
      referencia: "900100200300",
    });
  });

  it("sin monto legible no inventa un pago", () => {
    const r = analizarDocumentoImportacion(SWIFT.replace("Amount : #12.345,67#", "Amount :"));
    expect(r.pago).toBeUndefined();
  });
});

describe("recibo de pago de la DIAN", () => {
  it("con el sello del banco es un pago hecho", () => {
    const r = analizarDocumentoImportacion(RECIBO_DIAN);
    expect(r.clasificacion).toBe("Comprobante de pago");
    expect(r.pago).toMatchObject({
      valor: 38312000,
      moneda: "COP",
      fecha: "2026-12-09",
      destinatario: "DIAN (impuestos de importación)",
    });
  });

  it("sin sello del banco (todavía no pagado) no registra pago", () => {
    const sinSello = "Recibo Oficial de Pago Tributos Aduaneros\nPago Total 0\n";
    expect(analizarDocumentoImportacion(sinSello).pago).toBeUndefined();
  });
});
