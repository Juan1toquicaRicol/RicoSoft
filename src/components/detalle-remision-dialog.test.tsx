import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/hooks/use-cliente-360", () => ({
  useDetalleRemision: () => ({
    consultar: vi.fn(() => new Promise(() => undefined)),
    loading: false,
  }),
}));
// Radix Dialog usa portal y no se renderiza en SSR: se sustituye por contenedores planos.
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: unknown }) =>
    open ? <div>{children as never}</div> : null,
  DialogContent: ({ children }: { children: unknown }) => <div>{children as never}</div>,
  DialogHeader: ({ children }: { children: unknown }) => <div>{children as never}</div>,
  DialogTitle: ({ children }: { children: unknown }) => <h2>{children as never}</h2>,
}));

import { DetalleRemisionDialog } from "./detalle-remision-dialog";

describe("DetalleRemisionDialog", () => {
  it("cerrado no renderiza nada", () => {
    const html = renderToStaticMarkup(
      <DetalleRemisionDialog clienteRowId={1} remision={null} onCerrar={() => undefined} />,
    );
    expect(html).toBe("");
  });

  it("abierto muestra el número de la remisión y las columnas de líneas", () => {
    const html = renderToStaticMarkup(
      <DetalleRemisionDialog
        clienteRowId={1}
        remision={{ rowId: 805246, numero: "REM 67774" }}
        onCerrar={() => undefined}
      />,
    );
    expect(html).toContain("Remisión REM 67774");
    expect(html).toContain("Lote");
    expect(html).toContain("Bodega");
  });
});
