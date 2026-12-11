import { describe, expect, it } from "vitest";
import { embarquesDelBl, mismoBl, normalizarBl } from "./bl";
// El frontend es un paquete aparte y lleva su propia copia de la regla (archivo sin
// dependencias); esta prueba evita que diverjan en silencio.
import { mismoBl as mismoBlFrontend } from "../../../../src/lib/bl-importacion";

const CASOS: Array<[string, string, boolean]> = [
  ["100GX21391", "100GX21391", true],
  ["100gx-21391", "100GX 21391", true],
  ["MAEU100GX21391", "100GX21391", true],
  ["200000046", "MAEU200000046", true],
  // Menos de 8 caracteres: solo vale la coincidencia exacta.
  ["MAEU1234567", "1234567", false],
  ["1234567", "1234567", true],
  ["MAEU100GX21391", "100GX21392", false],
  ["MAEU100GX21391", "COSU100GX21391", false],
  ["", "", false],
  ["---", "100GX21391", false],
];

describe("mismoBl", () => {
  it.each(CASOS)("%s y %s → %s", (a, b, esperado) => {
    expect(mismoBl(a, b)).toBe(esperado);
    expect(mismoBl(b, a)).toBe(esperado);
    expect(mismoBlFrontend(a, b)).toBe(esperado);
  });

  it("normaliza mayúsculas y separadores", () => {
    expect(normalizarBl(" maeu-100 gx.21391 ")).toBe("MAEU100GX21391");
  });
});

describe("embarquesDelBl", () => {
  const maersk = { id: "a", blAwb: "MAEU100GX21391" };
  const cosco = { id: "b", blAwb: "COSU100GX21391" };
  const corto = { id: "c", blAwb: "100GX21391" };

  it("encuentra el embarque aunque el documento no traiga el prefijo de la naviera", () => {
    expect(embarquesDelBl([maersk], "100GX21391")).toEqual([maersk]);
  });

  it("si hay uno idéntico, gana sobre las coincidencias parciales", () => {
    expect(embarquesDelBl([maersk, corto], "100GX21391")).toEqual([corto]);
  });

  it("devuelve todos los parciales para que quien llama no adivine", () => {
    expect(embarquesDelBl([maersk, cosco], "100GX21391")).toEqual([maersk, cosco]);
  });

  it("sin coincidencia devuelve vacío", () => {
    expect(embarquesDelBl([maersk], "ZZZZ99999999")).toEqual([]);
  });
});
