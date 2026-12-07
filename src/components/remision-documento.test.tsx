import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/session-context", () => ({
  useSession: () => ({ user: { tenantNombre: "Ricol" } }),
}));

import { RemisionDocumento } from "./remision-documento";
import type { EncabezadoRemisionSiesa, LineaRemisionSiesa } from "@/hooks/use-cliente-360";

const encabezado: EncabezadoRemisionSiesa = {
  remisionRowId: 805678,
  tipo: "REM",
  prefijo: null,
  consecutivo: 67789,
  fecha: "2026-12-07T00:00:00.000Z",
  anulada: false,
  empresa: { razonSocial: "RICOL S.A.S.", nit: "805006906", dv: "5", notas: "Yumbo" },
  cliente: { nit: "860013809", razonSocial: "PRODENVASES S.A.S", sucursal: "001" },
  contacto: {
    nombre: null,
    direccion: "CR 64 C 96 26",
    ciudad: "Medellín",
    telefono: "6044708000",
    fax: null,
  },
  vendedor: { nit: "43677270", nombre: "JARAMILLO TORO LUZ ENIDH" },
  ordenCompra: "PER.DI.M.DIC7",
  documentoAlterno: "COT-35524",
  pedido: { tipo: "PDV", consecutivo: 56727 },
  observacion: "ENVIAR DOCUMENTOS",
  elaboradoPor: "sebastian perea",
  aprobadoPor: "sebastian perea",
};

const linea = (cantidad: number, unidad = "KG"): LineaRemisionSiesa => ({
  movtoRowId: 1,
  lineaPedidoRowId: 9,
  concepto: 501,
  origen: "PEDIDO",
  itemRowId: 5,
  referencia: "1003",
  descripcion: "BLANCO RICOL PE 1003",
  cantidad,
  unidadMedida: unidad,
  bodegaRowId: 1,
  bodegaNombre: "Medellín",
  lote: "16120",
  costoTotal: 0,
});

describe("RemisionDocumento", () => {
  it("muestra encabezado, referencias y firmas", () => {
    const html = renderToStaticMarkup(
      <RemisionDocumento encabezado={encabezado} lineas={[linea(150)]} />,
    );
    expect(html).toContain("REM-67789");
    expect(html).toContain("7/12/2026");
    expect(html).toContain("PRODENVASES S.A.S");
    expect(html).toContain("PDV-00056727");
    expect(html).toContain("COT-35524");
    expect(html).toContain("NIT 805006906-5");
    expect(html).toContain("Recibido");
    expect(html).not.toContain("ANULADA");
  });

  it("formatea kg y pasa a toneladas desde 1000", () => {
    const poco = renderToStaticMarkup(
      <RemisionDocumento encabezado={encabezado} lineas={[linea(150)]} />,
    );
    expect(poco).toContain("150 kg");
    const mucho = renderToStaticMarkup(
      <RemisionDocumento encabezado={encabezado} lineas={[linea(2500)]} />,
    );
    expect(mucho).toContain("2,5 t");
  });

  it("marca la remisión anulada y oculta campos sin dato", () => {
    const html = renderToStaticMarkup(
      <RemisionDocumento
        encabezado={{
          ...encabezado,
          anulada: true,
          ordenCompra: null,
          contacto: { ...encabezado.contacto, fax: null },
        }}
        lineas={[linea(10)]}
      />,
    );
    expect(html).toContain("ANULADA");
    expect(html).not.toContain("OC Nro.");
    expect(html).not.toContain("Fax");
  });
});
