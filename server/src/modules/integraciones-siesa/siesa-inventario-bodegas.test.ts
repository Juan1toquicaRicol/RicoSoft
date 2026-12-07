import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ query: vi.fn(), input: vi.fn() }));

vi.mock("../../config/siesa", () => {
  const request = { input: m.input, query: m.query };
  m.input.mockReturnValue(request);
  return { getSiesaPool: vi.fn().mockResolvedValue({ request: () => request }) };
});

import { leerExistenciaItemPorBodegasSiesa } from "./siesa-inventario.service";

describe("leerExistenciaItemPorBodegasSiesa", () => {
  beforeEach(() => vi.clearAllMocks());

  it("filtra por compañía e ítem, limpia textos y calcula el disponible por bodega", async () => {
    m.query.mockResolvedValue({
      recordset: [
        {
          bodegaRowId: 1,
          codigo: "001 ",
          nombre: " PRODUCCION ",
          cantidadExistente: 100,
          cantidadComprometida: 30,
          cantidadPendienteEntrar: 5,
        },
        {
          bodegaRowId: 2,
          codigo: null,
          nombre: null,
          cantidadExistente: 10,
          cantidadComprometida: 40, // comprometida > existente: nunca disponible negativo
          cantidadPendienteEntrar: 0,
        },
      ],
    });
    const r = await leerExistenciaItemPorBodegasSiesa(7, 99);
    expect(m.input).toHaveBeenCalledWith("ciaId", 7);
    expect(m.input).toHaveBeenCalledWith("itemRowId", 99);
    expect(r[0]).toMatchObject({ codigo: "001", nombre: "PRODUCCION", disponibleLibre: 70 });
    expect(r[1]).toMatchObject({ codigo: "2", nombre: "Bodega 2", disponibleLibre: 0 });
  });

  it("omite bodegas sin existencia, compromisos ni entradas", async () => {
    m.query.mockResolvedValue({
      recordset: [
        {
          bodegaRowId: 3,
          codigo: "003",
          nombre: "VACIA",
          cantidadExistente: 0,
          cantidadComprometida: 0,
          cantidadPendienteEntrar: 0,
        },
      ],
    });
    expect(await leerExistenciaItemPorBodegasSiesa(7, 99)).toEqual([]);
  });
});
