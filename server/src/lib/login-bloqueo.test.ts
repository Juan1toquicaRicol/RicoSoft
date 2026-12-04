import { beforeEach, describe, expect, it } from "vitest";
import {
  limpiarFallosLogin,
  loginBloqueado,
  MAX_FALLOS_LOGIN,
  registrarFalloLogin,
  reiniciarBloqueoLogin,
  VENTANA_BLOQUEO_LOGIN_MS,
} from "./login-bloqueo";

const T0 = 1_000_000;

describe("bloqueo de login por cuenta", () => {
  beforeEach(() => reiniciarBloqueoLogin());

  it("no bloquea antes de llegar al máximo de fallos", () => {
    for (let i = 0; i < MAX_FALLOS_LOGIN - 1; i++) registrarFalloLogin("a@x.co", T0 + i);
    expect(loginBloqueado("a@x.co", T0 + 10)).toBe(false);
  });

  it("bloquea al llegar al máximo y avisa solo en el fallo que lo provoca", () => {
    const avisos = Array.from({ length: MAX_FALLOS_LOGIN + 1 }, (_, i) =>
      registrarFalloLogin("a@x.co", T0 + i),
    );
    expect(loginBloqueado("a@x.co", T0 + 10)).toBe(true);
    expect(avisos.filter(Boolean)).toHaveLength(1);
    expect(avisos[MAX_FALLOS_LOGIN - 1]).toBe(true);
  });

  it("el bloqueo es por correo: otro correo no se ve afectado", () => {
    for (let i = 0; i < MAX_FALLOS_LOGIN; i++) registrarFalloLogin("a@x.co", T0 + i);
    expect(loginBloqueado("b@x.co", T0 + 10)).toBe(false);
  });

  it("se levanta cuando vencen los fallos (ventana deslizante)", () => {
    for (let i = 0; i < MAX_FALLOS_LOGIN; i++) registrarFalloLogin("a@x.co", T0 + i);
    expect(loginBloqueado("a@x.co", T0 + VENTANA_BLOQUEO_LOGIN_MS - 1)).toBe(true);
    expect(loginBloqueado("a@x.co", T0 + VENTANA_BLOQUEO_LOGIN_MS + MAX_FALLOS_LOGIN)).toBe(false);
  });

  it("un login correcto reinicia el contador", () => {
    for (let i = 0; i < MAX_FALLOS_LOGIN - 1; i++) registrarFalloLogin("a@x.co", T0 + i);
    limpiarFallosLogin("a@x.co");
    registrarFalloLogin("a@x.co", T0 + 100);
    expect(loginBloqueado("a@x.co", T0 + 101)).toBe(false);
  });
});
