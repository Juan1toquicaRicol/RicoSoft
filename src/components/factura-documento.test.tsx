import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/session-context", () => ({
  useSession: () => ({ user: { tenantNombre: "Ricol" } }),
}));

import { FacturaDocumento } from "./factura-documento";
import type { DetalleFacturaSiesa } from "@/hooks/use-creditos";
import type { EncabezadoFacturaVenta } from "@/hooks/use-ventas";

const detalle = {
  disponible: true,
  fecha: "2026-12-07T00:00:00.000Z",
  bruto: 1507500,
  descuento: 0,
  impuestos: 286425,
  neto: 1793925,
  retenciones: 80652,
  cuentasPorCobrar: 1713273,
  lineas: [
    {
      referencia: "1003",
      descripcion: "BLANCO RICOL PE 1003",
      unidadMedida: "KG",
      lote: "16120",
      cantidad: 150,
      precioUnitario: 10050,
      bruto: 1507500,
      descuento: 0,
      impuestos: 286425,
      neto: 1793925,
    },
  ],
  facturaElectronica: null,
} as DetalleFacturaSiesa;

const encabezado: EncabezadoFacturaVenta = {
  empresa: { razonSocial: "RICOL S.A.S.", nit: "805006906", dv: "5", notas: "Yumbo" },
  cliente: { nit: "860013809", razonSocial: "PRODENVASES S.A.S", sucursal: "PRODENVASES S.A.S" },
  contacto: {
    nombre: null,
    direccion: "CR 64 C 96 26",
    ciudad: "Medellín",
    telefono: "6044708000",
  },
  vendedor: "JARAMILLO TORO LUZ ENIDH",
  ordenCompra: "PER.DI.M.DIC7",
  documentoAlterno: "COT-35524",
  condicionPago: "CREDITO A 60 DIAS",
  formaPago: "Crédito",
  fechaVencimiento: "2027-02-07T00:00:00.000Z",
  moneda: "COP",
  notas: "ENVIAR DOCUMENTOS",
  remisiones: ["REM-00067789"],
  impuestos: [{ descripcion: "IMPUESTOS POR VENTAS 19%", base: 1507500, tasa: 19, valor: 286425 }],
  retenciones: [{ descripcion: "POR VENTAS 2,5%", base: 1507500, tasa: 2.5, valor: 37688 }],
};

describe("FacturaDocumento", () => {
  it("muestra encabezado, condiciones, totales y valor en letras", () => {
    const html = renderToStaticMarkup(
      <FacturaDocumento numero="FVE-33695" detalle={detalle} encabezado={encabezado} />,
    );
    expect(html).toContain("FVE-33695");
    expect(html).toContain("PRODENVASES S.A.S");
    expect(html).toContain("REM-00067789");
    expect(html).toContain("2027/02/07");
    expect(html).toContain("CREDITO A 60 DIAS");
    expect(html).toContain("POR VENTAS 2,5%");
    expect(html).toContain("150 kg");
    expect(html).toContain("UN MILLON SETECIENTOS TRECE MIL DOSCIENTOS SETENTA Y TRES PESOS M/CTE");
  });

  it("oculta tablas y campos sin datos", () => {
    const html = renderToStaticMarkup(
      <FacturaDocumento
        numero="FVE-1"
        detalle={detalle}
        encabezado={{
          ...encabezado,
          retenciones: [],
          impuestos: [],
          ordenCompra: null,
          remisiones: [],
        }}
      />,
    );
    expect(html).not.toContain("Retención");
    expect(html).not.toContain("OC Nro.");
    expect(html).not.toContain("Remisiones");
  });
});
