import { beforeEach, describe, expect, it } from "vitest";
import {
  cifrarSecretoTotp,
  codificarBase32,
  codigoTotp,
  decodificarBase32,
  descifrarSecretoTotp,
  generarSecretoTotp,
  pasoTotp,
  uriOtpauth,
  verificarCodigoTotp,
} from "./totp";

// Secreto ASCII "12345678901234567890" del apéndice B de la RFC 6238 (SHA-1).
const SECRETO_RFC = codificarBase32(Buffer.from("12345678901234567890"));

beforeEach(() => {
  process.env.JWT_SECRET = "secreto-de-prueba-de-al-menos-32-caracteres";
});

describe("TOTP (RFC 6238)", () => {
  it("coincide con los vectores de prueba de la RFC (últimos 6 dígitos)", () => {
    // t=59 -> 94287082 ; t=1111111109 -> 07081804 ; t=1234567890 -> 89005924
    expect(codigoTotp(SECRETO_RFC, pasoTotp(59_000))).toBe("287082");
    expect(codigoTotp(SECRETO_RFC, pasoTotp(1_111_111_109_000))).toBe("081804");
    expect(codigoTotp(SECRETO_RFC, pasoTotp(1_234_567_890_000))).toBe("005924");
  });

  it("base32 hace ida y vuelta", () => {
    const original = Buffer.from("secreto-de-prueba");
    expect(decodificarBase32(codificarBase32(original)).equals(original)).toBe(true);
    expect(() => decodificarBase32("1!")).toThrow();
  });

  it("verifica el código actual y devuelve su paso", () => {
    const ahora = 1_700_000_000_000;
    const codigo = codigoTotp(SECRETO_RFC, pasoTotp(ahora));
    expect(verificarCodigoTotp(SECRETO_RFC, codigo, ahora)).toBe(pasoTotp(ahora));
  });

  it("tolera ±1 ventana pero no más", () => {
    const ahora = 1_700_000_000_000;
    const paso = pasoTotp(ahora);
    expect(verificarCodigoTotp(SECRETO_RFC, codigoTotp(SECRETO_RFC, paso - 1), ahora)).toBe(
      paso - 1,
    );
    expect(verificarCodigoTotp(SECRETO_RFC, codigoTotp(SECRETO_RFC, paso + 1), ahora)).toBe(
      paso + 1,
    );
    expect(verificarCodigoTotp(SECRETO_RFC, codigoTotp(SECRETO_RFC, paso - 2), ahora)).toBeNull();
    expect(verificarCodigoTotp(SECRETO_RFC, codigoTotp(SECRETO_RFC, paso + 2), ahora)).toBeNull();
  });

  it("rechaza formatos inválidos", () => {
    for (const malo of ["", "12345", "1234567", "abcdef", "12 456"]) {
      expect(verificarCodigoTotp(SECRETO_RFC, malo)).toBeNull();
    }
  });

  it("genera secretos distintos de 160 bits (32 caracteres base32)", () => {
    const a = generarSecretoTotp();
    expect(a).toMatch(/^[A-Z2-7]{32}$/);
    expect(generarSecretoTotp()).not.toBe(a);
  });

  it("arma la URI otpauth con emisor y cuenta codificados", () => {
    const uri = uriOtpauth("ABC234", "ana@ricol.com.co");
    expect(uri.startsWith("otpauth://totp/RicoSoft%3Aana%40ricol.com.co?")).toBe(true);
    expect(uri).toContain("secret=ABC234");
    expect(uri).toContain("issuer=RicoSoft");
  });
});

describe("cifrado del secreto", () => {
  it("cifra y descifra, y el texto cifrado no contiene el secreto", () => {
    const secreto = generarSecretoTotp();
    const guardado = cifrarSecretoTotp(secreto);
    expect(guardado).not.toContain(secreto);
    expect(descifrarSecretoTotp(guardado)).toBe(secreto);
    // IV aleatorio: dos cifrados del mismo secreto difieren.
    expect(cifrarSecretoTotp(secreto)).not.toBe(guardado);
  });

  it("detecta manipulación y llave distinta", () => {
    const guardado = cifrarSecretoTotp("ABCDEFGH");
    const partes = guardado.split(":");
    partes[3] = Buffer.from("manipulado").toString("base64");
    expect(() => descifrarSecretoTotp(partes.join(":"))).toThrow();
    process.env.JWT_SECRET = "otro-secreto-distinto-de-al-menos-32-caracteres";
    expect(() => descifrarSecretoTotp(guardado)).toThrow();
  });
});
