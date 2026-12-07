import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { VistaDespachoPedido } from "./panel-despacho-pedido";
import type { DespachoPedido } from "@/hooks/use-comercial";

const completo: DespachoPedido = {
  pedidoId: "p1",
  vinculado: true,
  encontradoEnSiesa: true,
  resumen: {
    cantidadPedida: 200,
    cantidadRemisionada: 200,
    cantidadPendiente: 0,
    estado: "Remisionado completo",
  },
  remisiones: [
    {
      remisionRowId: 804741,
      numero: "REM-67762",
      fecha: "2026-12-03T00:00:00.000Z",
      anulada: false,
      factura: {
        rowId: 804748,
        numero: "FVE-33668",
        fechaEmision: "2026-12-03T00:00:00.000Z",
        horaEmision: "2026-12-03T09:51:55.303Z",
      },
      cantidadTotal: 200,
      lineas: [{ lineaRowId: 1, referencia: "REF-1", descripcion: "Producto", cantidad: 200 }],
    },
  ],
};

const render = (props: Partial<Parameters<typeof VistaDespachoPedido>[0]>) =>
  renderToStaticMarkup(
    <VistaDespachoPedido
      despacho={null}
      loading={false}
      error=""
      onActualizar={() => undefined}
      {...props}
    />,
  );

describe("VistaDespachoPedido", () => {
  it("muestra el estado, la remisión con su número, fecha y factura", () => {
    const html = render({ despacho: completo });
    expect(html).toContain("Despacho del pedido");
    expect(html).toContain("Remisionado completo");
    expect(html).toContain("REM-67762");
    expect(html).toContain("FVE-33668");
    expect(html).toContain("REF-1");
    // la fecha 'solo día' de Siesa no retrocede un día
    expect(html).toContain("3/12/2026");
  });

  it("la factura va debajo de su remisión, con día y hora de emisión", () => {
    const html = render({ despacho: completo });
    expect(html).toMatch(/emitida 3\/12\/2026 a las 09:51/);
    expect(html.indexOf("REM-67762")).toBeLessThan(html.indexOf("FVE-33668"));
  });

  it("sin factura muestra 'Sin facturar' debajo de la remisión", () => {
    const html = render({
      despacho: {
        ...completo,
        remisiones: [{ ...completo.remisiones[0], factura: null }],
      },
    });
    expect(html).toContain("Sin facturar");
  });

  it("una remisión sin factura dice 'Sin facturar' y una anulada lo indica", () => {
    const html = render({
      despacho: {
        ...completo,
        remisiones: [{ ...completo.remisiones[0], factura: null, anulada: true }],
      },
    });
    expect(html).toContain("Sin facturar");
    expect(html).toContain("Anulada");
  });

  it("las cantidades van en kg bajo 1.000 y en toneladas desde 1.000", () => {
    const html = render({
      despacho: {
        ...completo,
        resumen: {
          cantidadPedida: 24750,
          cantidadRemisionada: 850,
          cantidadPendiente: 23900,
          estado: "Parcialmente remisionado",
        },
        remisiones: [
          {
            ...completo.remisiones[0],
            cantidadTotal: 850,
            lineas: [{ lineaRowId: 1, referencia: "REF-1", descripcion: "P", cantidad: 1000 }],
          },
        ],
      },
    });
    expect(html).toContain("24,75 t");
    expect(html).toContain("850 kg");
    expect(html).toContain("23,9 t");
    expect(html).toContain("REF-1 × 1 t");
  });

  it("pedido sin remisiones lo dice", () => {
    const html = render({
      despacho: {
        ...completo,
        resumen: {
          cantidadPedida: 10,
          cantidadRemisionada: 0,
          cantidadPendiente: 10,
          estado: "Sin remisionar",
        },
        remisiones: [],
      },
    });
    expect(html).toContain("Sin remisionar");
    expect(html).toContain("Aún no se ha remisionado nada");
  });

  it("sin vínculo, vinculado no encontrado y error se explican", () => {
    expect(
      render({
        despacho: {
          pedidoId: "p",
          vinculado: false,
          encontradoEnSiesa: false,
          resumen: null,
          remisiones: [],
        },
      }),
    ).toContain("no tiene documento del CRM vinculado");
    expect(
      render({
        despacho: {
          pedidoId: "p",
          vinculado: true,
          encontradoEnSiesa: false,
          resumen: null,
          remisiones: [],
        },
      }),
    ).toContain("no existe en la compañía Siesa");
    const conError = render({ error: "No fue posible consultar Siesa." });
    expect(conError).toContain("No fue posible consultar Siesa.");
    expect(conError).toContain("Reintentar");
  });
});
