import { describe, it, expect } from "vitest";
import { construirDocumentosCartera } from "./documentos-cartera";

describe("construirDocumentosCartera", () => {
  const ahora = new Date(Date.UTC(2026, 11, 3, 12)); // 3 de diciembre de 2026
  const dia = (n: number) => new Date(ahora.getTime() + n * 24 * 60 * 60 * 1000);

  it("conserva la identificación del documento y clasifica cada uno por su propia fecha", () => {
    const docs = construirDocumentosCartera(
      [
        {
          tipoDocto: "FVE",
          prefijo: "FE",
          consecutivo: 1001,
          nroCuota: 1,
          fecha: dia(-40),
          vence: dia(-10),
          saldo: 500,
        },
        { tipoDocto: "FVE", prefijo: "FE", consecutivo: 1002, vence: dia(3), saldo: 300 },
        { tipoDocto: "FV", prefijo: null, consecutivo: 77, vence: dia(30), saldo: 200 },
      ],
      ahora,
    );

    expect(docs.map((d) => [d.tipoDocto, d.prefijo, d.consecutivo, d.estado, d.diasMora])).toEqual([
      ["FVE", "FE", 1001, "Vencido", 10],
      ["FVE", "FE", 1002, "Por vencer", 0],
      ["FV", null, 77, "Al día", 0],
    ]);
    expect(docs[0].nroCuota).toBe(1);
    expect(docs[0].fecha).toEqual(dia(-40));
  });

  it("ordena del vencimiento más antiguo al más reciente", () => {
    const docs = construirDocumentosCartera(
      [
        { consecutivo: 3, vence: dia(20), saldo: 1 },
        { consecutivo: 1, vence: dia(-5), saldo: 1 },
        { consecutivo: 2, vence: dia(1), saldo: 1 },
      ],
      ahora,
    );
    expect(docs.map((d) => d.consecutivo)).toEqual([1, 2, 3]);
  });

  it("excluye saldos en cero o a favor del tercero (CxP), que no son cartera", () => {
    const docs = construirDocumentosCartera(
      [
        { consecutivo: 1, vence: dia(5), saldo: 100 },
        { consecutivo: 2, vence: dia(5), saldo: 0 },
        { consecutivo: 3, vence: dia(5), saldo: -80 },
      ],
      ahora,
    );
    expect(docs.map((d) => d.consecutivo)).toEqual([1]);
  });

  it("devuelve null (no inventa) cuando Siesa no trae identificación del documento", () => {
    const [doc] = construirDocumentosCartera([{ vence: dia(10), saldo: 50 }], ahora);
    expect(doc.tipoDocto).toBeNull();
    expect(doc.prefijo).toBeNull();
    expect(doc.consecutivo).toBeNull();
    expect(doc.nroCuota).toBeNull();
    expect(doc.fecha).toBeNull();
  });
});
