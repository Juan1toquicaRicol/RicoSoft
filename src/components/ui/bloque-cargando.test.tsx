import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BloqueCargando } from "./bloque-cargando";
import { confirmar } from "./confirmar";

describe("BloqueCargando", () => {
  it("muestra la silueta y conserva el aviso para lectores de pantalla", () => {
    const html = renderToStaticMarkup(
      <BloqueCargando etiqueta="Cargando pedidos..." lineas={2} className="p-6" />,
    );
    expect(html).toContain('role="status"');
    expect(html).toContain('<span class="sr-only">Cargando pedidos...</span>');
    expect(html.match(/animate-pulse/g)).toHaveLength(2);
    expect(html).toContain("p-6");
  });
});

describe("confirmar", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sin el diálogo montado usa la confirmación del navegador con la pregunta", async () => {
    const confirmNavegador = vi.fn(() => false);
    vi.stubGlobal("window", { confirm: confirmNavegador });
    await expect(
      confirmar({ titulo: "¿Eliminar el rol X?", accion: "Eliminar rol" }),
    ).resolves.toBe(false);
    expect(confirmNavegador).toHaveBeenCalledWith("¿Eliminar el rol X?");
  });
});
