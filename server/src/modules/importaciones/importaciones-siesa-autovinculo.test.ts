import { describe, expect, it } from "vitest";
import type { DocumentoImportacionSiesa } from "../integraciones-siesa/siesa-importaciones.service";
import { elegirDocumentoUnico } from "./importaciones-siesa-autovinculo";

const doc = (rowId: number, lineas: Array<[number, number]>, estado = "ABIERTO") =>
  ({
    rowId,
    numero: `IMP-${rowId}`,
    estado,
    lineas: lineas.map(([itemRowId, cantidadImportada]) => ({ itemRowId, cantidadImportada })),
  }) as unknown as DocumentoImportacionSiesa;
const cant = new Map([
  [1, 100],
  [2, 50],
]);

describe("elegirDocumentoUnico", () => {
  it("elige el único documento que cubre todos los ítems con cantidades suficientes", () => {
    expect(
      elegirDocumentoUnico([1, 2], cant, [
        doc(10, [
          [1, 100],
          [2, 50],
        ]),
        doc(11, [[1, 100]]),
      ])?.rowId,
    ).toBe(10);
  });
  it("no elige si hay ambigüedad, cantidades distintas, faltan ítems o está anulado", () => {
    expect(
      elegirDocumentoUnico([1, 2], cant, [
        doc(10, [
          [1, 100],
          [2, 50],
        ]),
        doc(12, [
          [1, 100],
          [2, 50],
        ]),
      ]),
    ).toBeNull();
    expect(
      elegirDocumentoUnico([1, 2], cant, [
        doc(10, [
          [1, 90],
          [2, 50],
        ]),
      ]),
    ).toBeNull();
    expect(elegirDocumentoUnico([1, 2], cant, [doc(11, [[1, 100]])])).toBeNull();
    expect(
      elegirDocumentoUnico([1, 2], cant, [
        doc(
          13,
          [
            [1, 100],
            [2, 50],
          ],
          "ANULADO",
        ),
      ]),
    ).toBeNull();
    expect(elegirDocumentoUnico([], cant, [doc(10, [[1, 100]])])).toBeNull();
  });
});
