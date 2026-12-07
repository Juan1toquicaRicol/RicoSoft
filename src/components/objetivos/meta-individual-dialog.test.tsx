import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { MetaIndividualDialog } from "./meta-individual-dialog";

const periodo = {
  tipoPeriodo: "MENSUAL" as const,
  fechaInicio: "2026-12-01T00:00:00.000Z",
  fechaFin: "2026-12-31T00:00:00.000Z",
};

describe("MetaIndividualDialog", () => {
  it("cerrado (sin vendedor) no renderiza el formulario", () => {
    const html = renderToStaticMarkup(
      <MetaIndividualDialog
        vendedor={null}
        periodo={periodo}
        onOpenChange={() => {}}
        onCrear={async () => {}}
      />,
    );
    expect(html).not.toContain("Asignar meta");
  });
});
