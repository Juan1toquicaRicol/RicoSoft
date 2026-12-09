import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { OrdenCompraIntl } from "@/hooks/use-importaciones";
import { ImportacionProgreso } from "./orden-detalle";

const orden = (lote: Record<string, unknown>) =>
  ({
    estado: "Confirmada",
    novedades: [],
    pagos: [],
    lotes: [{ estado: "En tránsito", expediente: null, hitos: [], ...lote }],
  }) as unknown as OrdenCompraIntl;

const completadas = (html: string) => (html.match(/bg-blue-50/g) ?? []).length;

describe("ImportacionProgreso con hitos reales", () => {
  it("la llegada a puerto registrada (p. ej. leída de un documento) avanza el progreso aunque el estado del lote siga En tránsito", () => {
    const sin = completadas(renderToStaticMarkup(<ImportacionProgreso orden={orden({})} />));
    const con = completadas(
      renderToStaticMarkup(
        <ImportacionProgreso
          orden={orden({ hitos: [{ tipo: "LLEGADA_PUERTO", fecha: "2026-12-06T00:00:00.000Z" }] })}
        />,
      ),
    );
    expect(con).toBeGreaterThan(sin);
  });

  it("el levante en el expediente completa la etapa de Aduana", () => {
    const sin = completadas(
      renderToStaticMarkup(<ImportacionProgreso orden={orden({ estado: "En puerto" })} />),
    );
    const con = completadas(
      renderToStaticMarkup(
        <ImportacionProgreso
          orden={orden({
            estado: "En puerto",
            expediente: { estado: "En trámite", fechaLevante: "2026-12-08T00:00:00.000Z" },
          })}
        />,
      ),
    );
    expect(con).toBeGreaterThan(sin);
  });
});
