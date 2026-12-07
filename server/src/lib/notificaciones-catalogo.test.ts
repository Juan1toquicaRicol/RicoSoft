import { describe, expect, it } from "vitest";
import { categoriaDeNotificacion } from "./notificaciones-catalogo";

describe("categoriaDeNotificacion", () => {
  it("clasifica tipos conocidos", () => {
    expect(categoriaDeNotificacion("FACTURA_PENDIENTE")).toBe("ACCION");
    expect(categoriaDeNotificacion("despacho_novedad")).toBe("ALERTA");
    expect(categoriaDeNotificacion("despacho")).toBe("INFO");
  });

  it("un tipo desconocido es INFO, nunca ACCION", () => {
    expect(categoriaDeNotificacion("CUALQUIER_COSA")).toBe("INFO");
  });
});
