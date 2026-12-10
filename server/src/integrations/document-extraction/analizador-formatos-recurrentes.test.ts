import { describe, expect, it } from "vitest";
import { analizarDocumentoImportacion } from "./analizador-documentos-importacion";

const relleno = " Texto adicional del documento para que se considere legible.".repeat(3);
const analizar = (t: string) => analizarDocumentoImportacion(t + relleno);

describe("formatos recurrentes que antes quedaban sin reconocer", () => {
  it("factura de cargos de la naviera: BL, total y contenedores", () => {
    const a = analizar(
      "Numero de Factura 7000000309 Código de Cliente 1 Service provider Maersk A/S " +
        "Número de BL 200000046 Total a pagar COP 1,861,055 1 MRSU0000001 40/9'6/DRY",
    );
    expect(a.clasificacion).toBe("Factura de naviera");
    expect(a.datos).toEqual({
      "Factura No.": "7000000309",
      BL: "200000046",
      "Total a pagar (COP)": "1,861,055",
      Contenedores: "MRSU0000001",
    });
    expect(a.pago).toBeUndefined();
  });

  it("pago por lotes del banco: se identifica pero no crea un pago", () => {
    const a = analizar(
      "Consulta Detalle - Pago Proveedores por Lotes Número de Proceso Estado Valor total del Lote " +
        "100000001 EJECUT ADO OK 102,443.00 0 Cuenta de Ahorros NAVIERA SA Traslados Otras",
    );
    expect(a.clasificacion).toBe("Soporte de pago a terceros");
    expect(a.datos).toEqual({
      "Valor (COP)": "102,443.00",
      Destinatario: "NAVIERA SA",
      "Estado en el banco": "EJECUTADO",
    });
    expect(a.pago).toBeUndefined();
  });

  it("comprobante PSE al terminal portuario: no crea un pago", () => {
    const a = analizar(
      "La operación arrojó como resultado: Empresa : Terminal Portuario Factura No. : 458951 " +
        "Valor Pagado : $991,125.00 Código Unico de Seguimiento : 800000001",
    );
    expect(a.clasificacion).toBe("Soporte de pago a terceros");
    expect(a.datos["Valor (COP)"]).toBe("991,125.00");
    expect(a.pago).toBeUndefined();
  });

  it.each([
    [
      "Certificacion de Pagos a Terceros realizados por la agencia. 1,103,800.61 Total general",
      "Certificación de pagos a terceros",
    ],
    ["SOLICITUD DE ANTICIPO CLIENTE: 1 $ 13.400.000TOTAL ANTICIPO", "Solicitud de anticipo"],
    ["No. 1 de 1 DO: 00000001-1 DI: 1000001 DAV: 2000002", "Borrador de declaración"],
    [
      "BOOKING CONFIRMATION ETA : 20261203 Booking Number : 100GX21391 ETD : 20261027",
      "Reserva de naviera (booking)",
    ],
    [
      "This letter is to confirm the information on file. Account number: 000 Wire routing number: 1",
      "Certificación bancaria",
    ],
  ])("reconoce %s", (texto, esperado) => {
    expect(analizar(texto).clasificacion).toBe(esperado);
  });

  it("la certificación bancaria no copia el número de cuenta", () => {
    const a = analizar(
      "This letter is to confirm. Account number: 4715000000 SWIFT/BIC code: X Bank name and address: Banco Uno, calle 1",
    );
    expect(a.datos).toEqual({ Banco: "Banco Uno" });
  });
});
