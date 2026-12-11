import { describe, expect, it } from "vitest";
import {
  CHEQUE_APLICACION_CXC,
  CHEQUE_ENCABEZADO,
  CHEQUE_MEDIO_PAGO,
  REGISTRO_FINAL,
  REGISTRO_INICIAL,
} from "./layouts";
import {
  construirLinea,
  fmtAlfa,
  fmtFecha,
  fmtMoneda,
  fmtNumerico,
  generarTxt,
  type Layout,
} from "./motor";

describe("formatos", () => {
  it("moneda: signo, 15 enteros, punto y 4 decimales", () => {
    expect(fmtMoneda(0)).toBe("+000000000000000.0000");
    expect(fmtMoneda(1234567.5)).toBe("+000000001234567.5000");
    expect(fmtMoneda(-98.12345)).toBe("-000000000000098.1235");
    expect(fmtMoneda(-0)).toBe("+000000000000000.0000");
    expect(fmtMoneda(-0.00001)).toBe("+000000000000000.0000");
  });

  it("moneda rechaza lo que no es un número o no cabe", () => {
    expect(() => fmtMoneda(Number.NaN)).toThrow();
    expect(() => fmtMoneda(1e16)).toThrow(/15 dígitos/);
  });

  it("numérico rellena con ceros y nunca recorta", () => {
    expect(fmtNumerico(7, 7)).toBe("0000007");
    expect(fmtNumerico("", 3)).toBe("000");
    expect(() => fmtNumerico("123456789", 8)).toThrow(/más de 8/);
    expect(() => fmtNumerico("-5", 8)).toThrow(/solo dígitos/);
    expect(() => fmtNumerico(1.5, 8)).toThrow();
  });

  it("alfanumérico quita tildes y saltos, rellena y recorta", () => {
    expect(fmtAlfa("Peñón\r\nÁrbol", 15)).toBe("Penon Arbol    ");
    expect(fmtAlfa("abcdef", 3)).toBe("abc");
    expect(fmtAlfa("", 4)).toBe("    ");
    expect(fmtAlfa("﻿x€", 3)).toBe("x  ");
  });

  it("fecha AAAAMMDD, rechaza las que no existen", () => {
    expect(fmtFecha("2026-12-10")).toBe("20261210");
    expect(fmtFecha("20261210")).toBe("20261210");
    expect(() => fmtFecha("2026-02-30")).toThrow(/no es una fecha/);
    expect(() => fmtFecha("10/12/2026")).toThrow();
  });
});

describe("layouts de la plantilla de Siesa", () => {
  const casos: [string, Layout, number][] = [
    ["inicial", REGISTRO_INICIAL, 18],
    ["encabezado 357-10", CHEQUE_ENCABEZADO, 449],
    ["medio de pago 357-11", CHEQUE_MEDIO_PAGO, 466],
    ["aplicación CxC 357-12", CHEQUE_APLICACION_CXC, 121],
    ["final", REGISTRO_FINAL, 18],
  ];

  it.each(casos)("%s: campos contiguos que suman el largo exacto", (_n, layout, largo) => {
    let posicion = 1;
    for (const campo of layout.campos) {
      expect(campo.inicio, campo.nombre).toBe(posicion);
      posicion += campo.tamano;
    }
    expect(posicion - 1).toBe(largo);
    expect(layout.longitud).toBe(largo);
  });

  it("la línea inicial es idéntica a la del INICIO.TXT de referencia", () => {
    expect(construirLinea(REGISTRO_INICIAL, { F_NUMERO_REG: 1, F_CIA: 2 })).toBe(
      "000000100000001002",
    );
    expect(construirLinea(REGISTRO_FINAL, { F_NUMERO_REG: 506, F_CIA: 2 })).toBe(
      "000050699990001002",
    );
  });

  it("un campo obligatorio vacío dice cuál es", () => {
    expect(() => construirLinea(REGISTRO_INICIAL, { F_NUMERO_REG: 1 })).toThrow(/F_CIA/);
  });

  it("un layout mal definido no genera archivo", () => {
    const roto: Layout = { ...REGISTRO_INICIAL, longitud: 20 };
    expect(() => generarTxt([{ layout: roto, valores: { F_CIA: 1 } }])).toThrow(/mide 18/);
  });

  it("numera las líneas, usa CRLF y no pone BOM", () => {
    const { contenido } = generarTxt([
      { layout: REGISTRO_INICIAL, valores: { F_CIA: 1 } },
      { layout: REGISTRO_FINAL, valores: { F_CIA: 1 } },
    ]);
    expect(contenido).toBe("000000100000001001\r\n000000299990001001\r\n");
    expect(contenido.charCodeAt(0)).not.toBe(0xfeff);
  });
});
