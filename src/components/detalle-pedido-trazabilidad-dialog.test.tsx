import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/hooks/use-cliente-360", () => ({
  useTrazabilidadPedido: () => ({
    consultar: vi.fn(() => new Promise(() => undefined)),
    loading: false,
  }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: unknown; to: string }) => (
    <a href={to}>{children as never}</a>
  ),
}));
// Radix Dialog usa portal y no se renderiza en SSR: se sustituye por contenedores planos.
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: unknown }) =>
    open ? <div>{children as never}</div> : null,
  DialogContent: ({ children }: { children: unknown }) => <div>{children as never}</div>,
  DialogHeader: ({ children }: { children: unknown }) => <div>{children as never}</div>,
  DialogTitle: ({ children }: { children: unknown }) => <h2>{children as never}</h2>,
}));

import { DetallePedidoTrazabilidadDialog } from "./detalle-pedido-trazabilidad-dialog";

describe("DetallePedidoTrazabilidadDialog", () => {
  it("cerrado (sin pedido) no renderiza nada", () => {
    const html = renderToStaticMarkup(
      <DetallePedidoTrazabilidadDialog
        clienteRowId={1}
        pedidoRowId={null}
        onClose={() => undefined}
      />,
    );
    expect(html).toBe("");
  });

  it("abierto muestra el título recibido", () => {
    const html = renderToStaticMarkup(
      <DetallePedidoTrazabilidadDialog
        clienteRowId={1}
        pedidoRowId={10}
        titulo="Pedido 56668"
        onClose={() => undefined}
      />,
    );
    expect(html).toContain("Pedido 56668");
    expect(html).not.toContain("Abrir el pedido en Comercial");
  });

  it("ofrece abrir el pedido en Comercial solo si ya existe en RicoSoft", () => {
    const html = renderToStaticMarkup(
      <DetallePedidoTrazabilidadDialog
        clienteRowId={1}
        pedidoRowId={10}
        pedidoComercialId="abc"
        onClose={() => undefined}
      />,
    );
    expect(html).toContain("Abrir el pedido en Comercial");
  });
});
