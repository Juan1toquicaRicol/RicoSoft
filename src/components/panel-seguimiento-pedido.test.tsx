import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { VistaSeguimientoPedido } from "./panel-seguimiento-pedido";
import type { EventoSeguimientoPedido } from "@/hooks/use-comercial";

const evento = (over: Partial<EventoSeguimientoPedido> = {}): EventoSeguimientoPedido => ({
  id: "e1",
  fecha: "2026-12-01T10:00:00.000Z",
  accion: "PEDIDO_COMERCIAL_CONFIRMADO",
  etiqueta: "Pedido confirmado",
  detalle: "Ana confirmó el pedido.",
  actor: "Ana",
  estadoAnterior: "BORRADOR",
  estadoNuevo: "CONFIRMADO",
  ...over,
});

const render = (props: Partial<Parameters<typeof VistaSeguimientoPedido>[0]>) =>
  renderToStaticMarkup(
    <VistaSeguimientoPedido
      eventos={[]}
      loading={false}
      error=""
      onReintentar={() => undefined}
      {...props}
    />,
  );

describe("VistaSeguimientoPedido", () => {
  it("muestra cada evento con su etiqueta, detalle y actor", () => {
    const html = render({ eventos: [evento()] });
    expect(html).toContain("Seguimiento del pedido");
    expect(html).toContain("Pedido confirmado");
    expect(html).toContain("Ana confirmó el pedido.");
    expect(html).toContain("Ana");
  });

  it("muestra el cambio de estado solo cuando hay estado anterior y nuevo", () => {
    expect(render({ eventos: [evento()] })).toContain("BORRADOR");
    const sin = render({ eventos: [evento({ estadoAnterior: null, estadoNuevo: null })] });
    expect(sin).not.toContain("BORRADOR");
  });

  it("sin eventos lo dice; con error ofrece reintentar", () => {
    expect(render({})).toContain("aún no tiene eventos");
    const conError = render({ error: "No fue posible cargar el seguimiento." });
    expect(conError).toContain("No fue posible cargar el seguimiento.");
    expect(conError).toContain("Reintentar");
    expect(conError).not.toContain("aún no tiene eventos");
  });

  it("marca con 'Siesa' los eventos que vienen de Siesa y no los de RicoSoft", () => {
    const siesa = render({
      eventos: [
        evento({
          id: "siesa-remision-1",
          origen: "siesa",
          etiqueta: "Remisión REM 10",
          detalle: "Se remisionaron 100 (acumulado 100 de 150).",
          estadoAnterior: null,
          estadoNuevo: null,
        }),
      ],
    });
    expect(siesa).toContain("Remisión REM 10");
    expect(siesa).toContain("Siesa");
    expect(render({ eventos: [evento({ origen: "ricosoft" })] })).not.toContain(">Siesa<");
  });

  it("si Siesa no respondió, avisa que faltan compromiso, remisiones y facturas", () => {
    const html = render({ eventos: [evento()], siesaDisponible: false });
    expect(html).toContain("No fue posible consultar Siesa");
    expect(html).toContain("Pedido confirmado");
    expect(render({ eventos: [evento()] })).not.toContain("No fue posible consultar Siesa");
  });
});
