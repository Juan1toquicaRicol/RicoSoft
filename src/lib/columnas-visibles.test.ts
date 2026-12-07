import { describe, expect, it } from "vitest";
import { normalizarColumnasVisibles } from "./columnas-visibles";

const VALIDAS = ["a", "b", "c", "d"] as const;
const DEFECTO = ["a", "b", "c"] as const;

describe("normalizarColumnasVisibles", () => {
  it("conserva las elegidas en el orden de la tabla, no en el guardado", () => {
    expect(normalizarColumnasVisibles(["d", "a"], VALIDAS, DEFECTO)).toEqual(["a", "d"]);
  });

  it("descarta claves que ya no existen", () => {
    expect(normalizarColumnasVisibles(["a", "zzz", 7, null], VALIDAS, DEFECTO)).toEqual(["a"]);
  });

  it("sin nada válido (o dato corrupto) vuelve al defecto", () => {
    expect(normalizarColumnasVisibles([], VALIDAS, DEFECTO)).toEqual(["a", "b", "c"]);
    expect(normalizarColumnasVisibles(["x"], VALIDAS, DEFECTO)).toEqual(["a", "b", "c"]);
    expect(normalizarColumnasVisibles("a", VALIDAS, DEFECTO)).toEqual(["a", "b", "c"]);
    expect(normalizarColumnasVisibles(null, VALIDAS, DEFECTO)).toEqual(["a", "b", "c"]);
  });
});
