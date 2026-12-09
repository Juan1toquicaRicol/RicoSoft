import { describe, expect, it } from "vitest";
import {
  mensajeAsociacionEmbarque,
  tipoSugeridoParaAsociar,
  type ResultadoAsociacionEmbarque,
} from "./asociacion-embarque-ia";

describe("tipoSugeridoParaAsociar", () => {
  const tipos = [
    { tipo: "bl-awb", etiqueta: "B/L o AWB" },
    { tipo: "certificado-fletes", etiqueta: "Certificado de fletes" },
    { tipo: "otros", etiqueta: "Otros" },
  ];
  it("sugiere el tipo que coincide con la clasificación", () => {
    expect(tipoSugeridoParaAsociar("Certificado de fletes", tipos)).toBe("certificado-fletes");
    expect(tipoSugeridoParaAsociar("B/L o AWB", tipos)).toBe("bl-awb");
  });
  it("si no coincide (declaración, escaneado, sin dato) sugiere «otros»", () => {
    expect(tipoSugeridoParaAsociar("Declaración de importación", tipos)).toBe("otros");
    expect(tipoSugeridoParaAsociar("Documento ilegible (OCR)", tipos)).toBe("otros");
    expect(tipoSugeridoParaAsociar(undefined, tipos)).toBe("otros");
  });
});

describe("mensajeAsociacionEmbarque", () => {
  it("asociado y ya asociado son éxito y muestran el BL", () => {
    expect(
      mensajeAsociacionEmbarque({
        estado: "asociado",
        modo: "manual",
        bl: "100GX21391",
        loteId: "l1",
      }),
    ).toEqual({ tono: "ok", mensaje: "Documento asociado al embarque con BL 100GX21391." });
    expect(mensajeAsociacionEmbarque({ estado: "ya_estaba", bl: "X1", loteId: "l1" }).tono).toBe(
      "ok",
    );
  });

  it("sin embarque, ambiguo, contradicción y revisión pendiente son avisos", () => {
    const avisos: ResultadoAsociacionEmbarque[] = [
      { estado: "sin_embarque", bl: "X1" },
      { estado: "ambiguo", bl: "X1" },
      { estado: "contradice", bl: "X1" },
      { estado: "requiere_confirmacion", motivo: "La IA pide revisión.", bl: "X1" },
    ];
    for (const r of avisos) expect(mensajeAsociacionEmbarque(r).tono).toBe("aviso");
  });

  it("documento no leído o no asociable es error", () => {
    expect(mensajeAsociacionEmbarque({ estado: "sin_lectura_ia" }).tono).toBe("error");
    expect(mensajeAsociacionEmbarque({ estado: "no_asociable" }).tono).toBe("error");
  });

  it("el mensaje de contradicción incluye el BL propuesto", () => {
    expect(mensajeAsociacionEmbarque({ estado: "contradice", bl: "ABC123" }).mensaje).toContain(
      "ABC123",
    );
  });
});
