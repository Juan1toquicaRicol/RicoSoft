import { describe, expect, it } from "vitest";
import {
  formatearRespuesta,
  historialParaEnviar,
  preguntaValida,
  type MensajeConsultaIa,
} from "./consulta-ia";

const msg = (
  id: string,
  rol: "usuario" | "ia",
  texto: string,
  error = false,
): MensajeConsultaIa => ({
  id,
  rol,
  texto,
  error,
});

describe("preguntaValida", () => {
  it("exige entre 3 y 1000 caracteres útiles", () => {
    expect(preguntaValida("")).toBe(false);
    expect(preguntaValida("  ab  ")).toBe(false);
    expect(preguntaValida("¿y?")).toBe(true);
    expect(preguntaValida("x".repeat(1000))).toBe(true);
    expect(preguntaValida("x".repeat(1001))).toBe(false);
  });
});

describe("historialParaEnviar", () => {
  it("no reenvía los mensajes de error", () => {
    expect(
      historialParaEnviar([msg("1", "usuario", "hola"), msg("2", "ia", "falló", true)]),
    ).toEqual([{ rol: "usuario", texto: "hola" }]);
  });

  it("envía solo los últimos 10 turnos", () => {
    const todos = Array.from({ length: 14 }, (_, i) =>
      msg(String(i), i % 2 === 0 ? "usuario" : "ia", `t${i}`),
    );
    const h = historialParaEnviar(todos);
    expect(h).toHaveLength(10);
    expect(h[0].texto).toBe("t4");
    expect(h[9].texto).toBe("t13");
  });

  it("recorta turnos enormes al tope que acepta el servidor", () => {
    expect(historialParaEnviar([msg("1", "ia", "x".repeat(9000))])[0].texto).toHaveLength(6000);
  });

  it("sin mensajes no envía nada", () => {
    expect(historialParaEnviar([])).toEqual([]);
  });
});

describe("formatearRespuesta", () => {
  it("separa párrafos y viñetas y marca las negritas", () => {
    const b = formatearRespuesta(
      "**Resumen:**\n* Primero **importante** y más\n- Segundo\n\nCierre",
    );
    expect(b).toEqual([
      { tipo: "parrafo", partes: [{ texto: "Resumen:", negrita: true }] },
      {
        tipo: "item",
        partes: [
          { texto: "Primero ", negrita: false },
          { texto: "importante", negrita: true },
          { texto: " y más", negrita: false },
        ],
      },
      { tipo: "item", partes: [{ texto: "Segundo", negrita: false }] },
      { tipo: "parrafo", partes: [{ texto: "Cierre", negrita: false }] },
    ]);
  });

  it("no interpreta HTML: lo deja como texto literal", () => {
    const b = formatearRespuesta("<img src=x onerror=alert(1)> **ok**");
    expect(b[0].partes.map((p) => p.texto).join("")).toBe("<img src=x onerror=alert(1)> ok");
  });

  it("asteriscos sueltos no rompen el formato", () => {
    expect(
      formatearRespuesta("5 * 3 = 15 ** fin")[0]
        .partes.map((p) => p.texto)
        .join(""),
    ).toBe("5 * 3 = 15 ** fin");
  });

  it("respuesta vacía no genera bloques", () => {
    expect(formatearRespuesta("  \n \n")).toEqual([]);
  });
});
