import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { AvisoProformaPedido } from "./aviso-proforma-pedido";

describe("AvisoProformaPedido", () => {
  it("indica el número cuando el pedido tiene proforma", () => {
    const html = renderToStaticMarkup(<AvisoProformaPedido proformaNumero="125" />);
    expect(html).toContain('aria-label="Tiene proforma 125"');
    expect(html).toContain("text-estado-success-fg");
  });

  it("indica que no tiene proforma", () => {
    const html = renderToStaticMarkup(<AvisoProformaPedido proformaNumero={null} />);
    expect(html).toContain('aria-label="Sin proforma"');
    expect(html).toContain("text-slate-500");
  });
});
