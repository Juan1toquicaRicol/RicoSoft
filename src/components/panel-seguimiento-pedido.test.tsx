import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { VistaSeguimientoPedido } from "./panel-seguimiento-pedido";
import type { EventoSeguimientoPedido } from "@/hooks/use-comercial";

const evento = (over: Partial<EventoSeguimientoPedido> = {}): EventoSeguimientoPedido => ({
  id: "e1",
  fecha: "2026-12-01T10:00:00.000Z",
  accion: "PEDIDO_COMERCIAL_CONFIRMADO",
  etiqueta: "Pedido confirmado",
  detalle: "Ana confirmó el pedido PC-00001.",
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
    expect(html).toContain("Ana confirmó el pedido PC-00001.");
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
});
