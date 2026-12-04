import { describe, expect, it } from "vitest";
import {
  BCRYPT_COST,
  costoDeHashBcrypt,
  esContrasenaComun,
  validarPasswordSegura,
} from "./password";

describe("validarPasswordSegura", () => {
  it("acepta una contraseña con mayúscula, minúscula, número y 8+ caracteres", () => {
    expect(validarPasswordSegura("Segura123")).toBeNull();
  });

  it("rechaza contraseñas cortas", () => {
    expect(validarPasswordSegura("Ab1")).toMatch(/al menos 8 caracteres/);
  });

  it("rechaza contraseñas sin minúscula", () => {
    expect(validarPasswordSegura("SEGURA123")).toMatch(/minúscula/);
  });

  it("rechaza contraseñas sin mayúscula", () => {
    expect(validarPasswordSegura("segura123")).toMatch(/mayúscula/);
  });

  it("rechaza contraseñas sin número", () => {
    expect(validarPasswordSegura("SeguraSinNumero")).toMatch(/número/);
  });

  it("rechaza valores que no son string", () => {
    expect(validarPasswordSegura(undefined)).not.toBeNull();
    expect(validarPasswordSegura(12345678)).not.toBeNull();
  });

  it("rechaza contraseñas comunes aunque cumplan mayúscula, minúscula y número", () => {
    for (const c of [
      ["Pass", "word123"].join(""),
      ["Pass", "word123!"].join(""),
      "Contraseña1",
      "Qwerty123",
      "Admin1234",
      "Ricol2026",
      "Flexipack2026*",
    ]) {
      expect(validarPasswordSegura(c), c).toMatch(/demasiado común/);
    }
  });

  it("acepta una contraseña larga y poco previsible", () => {
    expect(validarPasswordSegura(["Tr3n", "Azul", "Rapido"].join("-"))).toBeNull();
    expect(validarPasswordSegura("MiRicolFuerte2026")).toBeNull();
  });
});

describe("esContrasenaComun", () => {
  it("ignora tildes, mayúsculas, números y símbolos al comparar con las palabras base", () => {
    expect(esContrasenaComun("CONTRASEÑA2026#")).toBe(true);
    expect(esContrasenaComun("12345678")).toBe(true);
    expect(esContrasenaComun("aaaaaaaa")).toBe(true);
    expect(esContrasenaComun("Gato-Verde-77")).toBe(false);
  });
});

describe("costoDeHashBcrypt", () => {
  it("lee el costo del prefijo del hash y devuelve null si no es bcrypt", () => {
    expect(costoDeHashBcrypt("$2a$10$abcdefghijklmnopqrstuv")).toBe(10);
    expect(costoDeHashBcrypt("$2b$12$abcdefghijklmnopqrstuv")).toBe(12);
    expect(costoDeHashBcrypt("no-es-un-hash")).toBeNull();
    expect(BCRYPT_COST).toBe(12);
  });
});
