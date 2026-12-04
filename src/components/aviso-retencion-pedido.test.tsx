import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";

const sesion = vi.hoisted(() => ({
  user: null as null | { activo: boolean; isSuperadmin: boolean; permisos: string[] },
}));

vi.mock("@/lib/session-context", () => ({
  useSession: () => ({ user: sesion.user }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    search,
    ...rest
  }: {
    children?: ReactNode;
    to: string;
    search?: { buscar?: string; cliente?: number };
  }) => (
    <a data-to={to} data-buscar={search?.buscar} data-cliente={search?.cliente} {...rest}>
      {children}
    </a>
  ),
}));

import { terminoBusquedaCartera } from "@/lib/cartera-busqueda";
import { AvisoRetencionPedido } from "./aviso-retencion-pedido";

const CON_CARTERA = { activo: true, isSuperadmin: false, permisos: ["creditos.ver"] };

beforeEach(() => {
  sesion.user = CON_CARTERA;
});

describe("terminoBusquedaCartera", () => {
  it("usa el NIT sin dígito de verificación", () => {
    expect(terminoBusquedaCartera("900123456-7", "ACME")).toBe("900123456");
    expect(terminoBusquedaCartera("900123456", "ACME")).toBe("900123456");
  });
  it("sin NIT cae al nombre; sin ninguno, undefined", () => {
    expect(terminoBusquedaCartera(null, "ACME SAS")).toBe("ACME SAS");
    expect(terminoBusquedaCartera("  ", "ACME SAS")).toBe("ACME SAS");
    expect(terminoBusquedaCartera(null, null)).toBeUndefined();
  });
});

describe("AvisoRetencionPedido", () => {
  it("sin motivos no muestra nada", () => {
    expect(renderToStaticMarkup(<AvisoRetencionPedido motivos={[]} />)).toBe("");
  });

  it("solo un icono accesible: el motivo va en la etiqueta, no como texto visible", () => {
    const html = renderToStaticMarkup(
      <AvisoRetencionPedido motivos={["Cupo", "Mora"]} clienteBusqueda="900123456" />,
    );
    expect(html).toContain('aria-label="Retenido por Cupo, Mora. Ver cartera del cliente"');
    expect(html).not.toMatch(/<p[ >]/);
    expect(html).toContain("<svg");
  });

  it("con creditos.ver, el clic abre Cartera con el cliente ya buscado", () => {
    const html = renderToStaticMarkup(
      <AvisoRetencionPedido motivos={["Bloqueo"]} clienteBusqueda="900123456" clienteRowId={42} />,
    );
    expect(html).toContain('data-to="/creditos"');
    expect(html).toContain('data-cliente="42"');
    expect(html).toContain('data-buscar="900123456"');
  });

  it("sin creditos.ver el icono muestra el motivo, sin enlace", () => {
    sesion.user = { activo: true, isSuperadmin: false, permisos: ["ventas.ver"] };
    const html = renderToStaticMarkup(
      <AvisoRetencionPedido motivos={["Mora"]} clienteBusqueda="900123456" />,
    );
    expect(html).not.toContain("data-to");
    expect(html).toContain('aria-label="Retenido por Mora"');
  });

  it("sin término de búsqueda no hay a dónde ir", () => {
    const html = renderToStaticMarkup(<AvisoRetencionPedido motivos={["Mora"]} />);
    expect(html).not.toContain("data-to");
  });
});
