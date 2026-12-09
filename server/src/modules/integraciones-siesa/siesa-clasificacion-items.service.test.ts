import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
const input = vi.fn();
vi.mock("../../config/siesa", () => ({
  getSiesaPool: async () => ({
    request: () => {
      const req = { input: (...a: unknown[]) => (input(...a), req), query };
      return req;
    },
  }),
}));

import {
  conClasificacionSiesa,
  leerClasificacionItemsSiesa,
} from "./siesa-clasificacion-items.service";

beforeEach(() => {
  query.mockReset();
  input.mockReset();
});

describe("leerClasificacionItemsSiesa", () => {
  it("agrupa línea y sublínea por ítem y deja null lo que falta", async () => {
    query.mockResolvedValue({
      recordset: [
        { itemRowId: 1, plan: "LINEA", descripcion: "RESINA " },
        { itemRowId: 1, plan: "SUBLINEA", descripcion: "LINEAL BUTENO" },
        { itemRowId: 2, plan: "LINEA", descripcion: "MASTERBATCH" },
      ],
    });
    const r = await leerClasificacionItemsSiesa(1, [1, 2, 3, 1]);
    expect(r.get(1)).toEqual({ linea: "RESINA", sublinea: "LINEAL BUTENO" });
    expect(r.get(2)).toEqual({ linea: "MASTERBATCH", sublinea: null });
    expect(r.has(3)).toBe(false);
    // ids repetidos se consultan una sola vez y la compañía viaja como parámetro
    expect(input).toHaveBeenCalledWith("ciaId", 1);
    expect(input).not.toHaveBeenCalledWith("i3", expect.anything());
  });

  it("sin ítems no consulta Siesa", async () => {
    const r = await leerClasificacionItemsSiesa(1, []);
    expect(r.size).toBe(0);
    expect(query).not.toHaveBeenCalled();
  });

  it("parte en lotes para no pasar el límite de parámetros de SQL Server", async () => {
    query.mockResolvedValue({ recordset: [] });
    await leerClasificacionItemsSiesa(
      1,
      Array.from({ length: 2500 }, (_, i) => i + 1),
    );
    expect(query).toHaveBeenCalledTimes(3);
  });
});

describe("conClasificacionSiesa", () => {
  it("agrega linea/sublinea y mantiene los demás campos", async () => {
    query.mockResolvedValue({
      recordset: [{ itemRowId: 7, plan: "LINEA", descripcion: "RESINA" }],
    });
    const r = await conClasificacionSiesa(1, [
      { itemRowId: 7, nombre: "a" },
      { itemRowId: null, nombre: "b" },
    ]);
    expect(r[0]).toEqual({ itemRowId: 7, nombre: "a", linea: "RESINA", sublinea: null });
    expect(r[1]).toEqual({ itemRowId: null, nombre: "b", linea: null, sublinea: null });
  });

  it("si Siesa falla devuelve los elementos con null y no lanza", async () => {
    query.mockRejectedValue(new Error("sin red"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await conClasificacionSiesa(1, [{ itemRowId: 7 }]);
    expect(r).toEqual([{ itemRowId: 7, linea: null, sublinea: null }]);
    spy.mockRestore();
  });

  it("sin compañía Siesa no consulta", async () => {
    const r = await conClasificacionSiesa(null, [{ itemRowId: 7 }]);
    expect(r).toEqual([{ itemRowId: 7, linea: null, sublinea: null }]);
    expect(query).not.toHaveBeenCalled();
  });
});
