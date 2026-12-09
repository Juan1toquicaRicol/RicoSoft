import { describe, expect, it } from "vitest";
import { lecturaIaVista, type ExtraccionIaDocumento } from "./lectura-ia";

const ok = (over: Partial<ExtraccionIaDocumento> = {}): ExtraccionIaDocumento => ({
  estado: "ok",
  modelo: "gemini-3.5-flash-lite",
  intentos: 1,
  fecha: "2026-12-09T15:00:00.000Z",
  discrepancias: [],
  resultado: {
    datos_extraidos: {
      bl: "MAEU123456",
      naviera: null,
      contenedores: ["TEMU7654321", "MSKU1234567"],
      insumo_nuestro_a_tiempo: false,
      pendientes: [],
      costos: { ejecutado: "1000", por_cubrir: null, moneda: "USD" },
    },
    evidencia_y_confianza: {
      confianza: 0.874,
      requiere_revision_humana: false,
      motivo_revision: null,
    },
  },
  ...over,
});

describe("lecturaIaVista", () => {
  it("sin propuesta no muestra nada", () => {
    expect(lecturaIaVista(undefined)).toBeNull();
    expect(lecturaIaVista(null)).toBeNull();
  });

  it("propuesta correcta: confianza en porcentaje y solo datos con valor", () => {
    const v = lecturaIaVista(ok())!;
    expect(v.etiqueta).toBe("IA · 87%");
    expect(v.tono).toBe("ok");
    expect(v.filas).toEqual([
      { campo: "BL", valor: "MAEU123456" },
      { campo: "Contenedores", valor: "TEMU7654321, MSKU1234567" },
      { campo: "Insumo nuestro a tiempo", valor: "No" },
      { campo: "Costos", valor: "ejecutado: 1000 · moneda: USD" },
    ]);
  });

  it("marca revisión si la IA la pide o hay discrepancias", () => {
    const pide = ok();
    pide.resultado!.evidencia_y_confianza.requiere_revision_humana = true;
    pide.resultado!.evidencia_y_confianza.motivo_revision = "Señales de atribución sin confirmar.";
    expect(lecturaIaVista(pide)!.tono).toBe("revision");
    expect(lecturaIaVista(pide)!.motivoRevision).toContain("atribución");

    const disc = lecturaIaVista(ok({ discrepancias: [{ campo: "bl", reglas: "A", ia: "B" }] }))!;
    expect(disc.tono).toBe("revision");
    expect(disc.discrepancias).toHaveLength(1);
  });

  it("error: etiqueta de error con el código y sin filas", () => {
    const v = lecturaIaVista({ estado: "error", modelo: "m", intentos: 2, codigo: "api" })!;
    expect(v.etiqueta).toBe("IA · error");
    expect(v.tono).toBe("error");
    expect(v.detalle).toContain("código api");
    expect(v.motivoError).toBe("No se pudo consultar a la IA.");
    expect(v.filas).toEqual([]);
  });

  it("error: explica la causa según el código y cae en el genérico si es desconocido", () => {
    const de = (codigo: string) =>
      lecturaIaVista({ estado: "error", modelo: "m", intentos: 1, codigo })!.motivoError;
    expect(de("cuota")).toContain("limitó");
    expect(de("sobrecarga")).toContain("saturado");
    expect(de("tiempo_agotado")).toContain("tardó");
    expect(de("credenciales")).toContain("clave");
    expect(de("modelo")).toContain("modelo");
    expect(de("codigo_futuro")).toBe("No se pudo consultar a la IA.");
  });
});
