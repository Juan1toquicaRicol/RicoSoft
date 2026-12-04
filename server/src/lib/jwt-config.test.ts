import { describe, expect, it } from "vitest";
import jwt from "jsonwebtoken";
import { ALGORITMO_JWT, LARGO_MINIMO_JWT_SECRET, validarJwtSecret } from "./jwt-config";

describe("validarJwtSecret", () => {
  it("rechaza un secreto ausente o demasiado corto", () => {
    expect(() => validarJwtSecret(undefined)).toThrow(/no está definido/);
    expect(() => validarJwtSecret("")).toThrow(/no está definido/);
    expect(() => validarJwtSecret("a".repeat(LARGO_MINIMO_JWT_SECRET - 1))).toThrow(
      /demasiado corto/,
    );
  });

  it("acepta un secreto del largo mínimo o mayor", () => {
    expect(() => validarJwtSecret("a".repeat(LARGO_MINIMO_JWT_SECRET))).not.toThrow();
    expect(() => validarJwtSecret("a".repeat(64))).not.toThrow();
  });
});

describe("algoritmo fijo del JWT", () => {
  const secreto = "s".repeat(40);

  it("verifica un token HS256", () => {
    const t = jwt.sign({ sub: "u" }, secreto, { algorithm: ALGORITMO_JWT });
    expect(() => jwt.verify(t, secreto, { algorithms: [ALGORITMO_JWT] })).not.toThrow();
  });

  it("rechaza un token firmado con otro algoritmo (HS512) y uno sin firma (none)", () => {
    const hs512 = jwt.sign({ sub: "u" }, secreto, { algorithm: "HS512" });
    expect(() => jwt.verify(hs512, secreto, { algorithms: [ALGORITMO_JWT] })).toThrow();
    const sinFirma = jwt.sign({ sub: "u" }, "", { algorithm: "none" });
    expect(() => jwt.verify(sinFirma, secreto, { algorithms: [ALGORITMO_JWT] })).toThrow();
  });
});
