import { describe, it, expect } from "vitest";
import { normalizarTexto, sugerirPorSimilitud } from "./similitud-texto";

const CLIENTES = [
  "Acme S.A.S.",
  "Acme Colombia Ltda",
  "Constructora Andina",
  "Distribuciones El Pórtico",
  "Ferretería Los Álamos",
  "Plásticos del Norte",
];

describe("normalizarTexto", () => {
  it("quita tildes, mayúsculas y signos", () => {
    expect(normalizarTexto("  Ferretería  LOS-Álamos. ")).toBe("ferreteria los alamos");
  });
});

describe("sugerirPorSimilitud", () => {
  it("coincidencia parcial sin importar tildes ni mayúsculas", () => {
    expect(sugerirPorSimilitud("porti", CLIENTES)).toEqual(["Distribuciones El Pórtico"]);
    expect(sugerirPorSimilitud("ferreteria", CLIENTES)).toEqual(["Ferretería Los Álamos"]);
  });

  it("los que empiezan por lo escrito van primero", () => {
    expect(sugerirPorSimilitud("acme", CLIENTES)).toEqual(["Acme S.A.S.", "Acme Colombia Ltda"]);
  });

  it("tolera errores de digitación", () => {
    expect(sugerirPorSimilitud("acne", CLIENTES)).toContain("Acme S.A.S.");
    expect(sugerirPorSimilitud("constructra", CLIENTES)).toEqual(["Constructora Andina"]);
    expect(sugerirPorSimilitud("plastikos", CLIENTES)).toEqual(["Plásticos del Norte"]);
  });

  it("varias palabras en cualquier orden de aparición", () => {
    expect(sugerirPorSimilitud("norte plasticos", CLIENTES)).toEqual(["Plásticos del Norte"]);
  });

  it("lo que no se parece no se sugiere; con 1–2 letras solo cuenta el prefijo", () => {
    expect(sugerirPorSimilitud("zzzz", CLIENTES)).toEqual([]);
    expect(sugerirPorSimilitud("ol", CLIENTES)).toEqual([]);
    expect(sugerirPorSimilitud("co", CLIENTES).sort()).toEqual([
      "Acme Colombia Ltda",
      "Constructora Andina",
    ]);
  });

  it("respeta el límite, ignora vacíos y duplicados (por texto normalizado)", () => {
    expect(sugerirPorSimilitud("acme", ["Acme", "ACME", "", "Acme Uno", "Acme Dos"], 2)).toEqual([
      "Acme",
      "Acme Dos",
    ]);
    expect(sugerirPorSimilitud("", CLIENTES)).toEqual([]);
  });
});
