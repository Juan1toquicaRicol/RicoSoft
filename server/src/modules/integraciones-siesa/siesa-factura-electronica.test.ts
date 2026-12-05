import { describe, it, expect } from "vitest";
import { parsearCertificadoFe } from "./siesa-factura-electronica";

// Forma real de t305_co_cfd.f305_xml_cfd (CUFE y datos de ejemplo recortados).
const XML =
  ' <Certificado UUID="abc123" codigo="-1" mensaje="EXITO" DoctoRef="" ' +
  'qrdata="NumFac:FEV14147&#x0A;FecFac:2026-12-04&#x0A;HorFac:14:25:49-05:00&#x0A;NitFac:900215771&#x0A;' +
  "DocAdq:901029016&#x0A;ValFac:7424000.00&#x0A;ValIva:1410560.00&#x0A;ValOtroIm:0.00&#x0A;" +
  "ValTolFac:8834560.00&#x0A;CUFE:abc123&#x0A;" +
  'QRCode:https://catalogo-vpfe.dian.gov.co/document/searchqr?documentkey=abc123" MailDest="x@y.co"/> ';

describe("parsearCertificadoFe", () => {
  it("lee número, fecha, hora, NIT, valores, CUFE y URL del QR", () => {
    expect(parsearCertificadoFe(XML)).toEqual({
      mensaje: "EXITO",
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
    });
  });

  it("sin certificado legible devuelve null", () => {
    expect(parsearCertificadoFe(null)).toBeNull();
    expect(parsearCertificadoFe("")).toBeNull();
    expect(parsearCertificadoFe("<otra cosa/>")).toBeNull();
  });

  it("sin qrdata usa el UUID como CUFE y deja los demás campos vacíos", () => {
    const r = parsearCertificadoFe('<Certificado UUID="zzz" mensaje="EXITO"/>');
    expect(r).toMatchObject({ cufe: "zzz", numero: null, valorTotal: null, urlQr: null });
  });
});
