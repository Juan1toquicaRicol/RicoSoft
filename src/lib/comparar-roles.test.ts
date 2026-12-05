import { describe, it, expect } from "vitest";
import { compararPermisos } from "./comparar-roles";

describe("compararPermisos", () => {
  it("separa exclusivos y comunes", () => {
    expect(compararPermisos(["b", "a", "c"], ["c", "d"])).toEqual({
      soloA: ["a", "b"],
      soloB: ["d"],
      comunes: ["c"],
    });
  });
  it("roles vacíos o iguales", () => {
    expect(compararPermisos([], [])).toEqual({ soloA: [], soloB: [], comunes: [] });
    expect(compararPermisos(["x"], ["x"]).soloA).toEqual([]);
  });
});
