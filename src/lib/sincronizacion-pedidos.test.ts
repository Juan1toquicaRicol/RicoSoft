import { describe, expect, it } from "vitest";
import {
  resumenSincronizacionPedidos,
  type ResultadoSincronizacionPedidos,
} from "./sincronizacion-pedidos";

const base: ResultadoSincronizacionPedidos = {
  modo: "SIMULACION",
  total: 5,
  hayMas: false,
  nuevos: 3,
  yaVinculados: 2,
  creados: 0,
  omitidos: 0,
  errores: [],
  advertencias: [],
};

describe("resumenSincronizacionPedidos", () => {
  it("simulación: muestra lo que se haría, sin omitidos ni errores", () => {
    expect(resumenSincronizacionPedidos(base)).toEqual([
      { etiqueta: "Nuevos por crear", valor: 3, tono: "success" },
      { etiqueta: "Ya vinculados", valor: 2, tono: "info" },
    ]);
  });

  it("guardado: muestra los creados", () => {
    const lineas = resumenSincronizacionPedidos({ ...base, modo: "GUARDADO", creados: 3 });
    expect(lineas[0]).toEqual({ etiqueta: "Nuevos creados", valor: 3, tono: "success" });
  });

  it("guardado: agrega omitidos y errores solo si los hay", () => {
    const lineas = resumenSincronizacionPedidos({
      ...base,
      modo: "GUARDADO",
      creados: 1,
      omitidos: 1,
      errores: [{ erpRowId: 9, consecutivo: "PDV-9", motivo: "x" }],
    });
    expect(lineas.map((l) => l.etiqueta)).toEqual([
      "Nuevos creados",
      "Ya vinculados",
      "Omitidos (otro proceso los vinculó)",
      "Con error",
    ]);
  });
});
