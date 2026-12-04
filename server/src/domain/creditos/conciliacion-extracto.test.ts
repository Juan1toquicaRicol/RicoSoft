import { describe, it, expect } from "vitest";
import {
  calcularCuadre,
  cuadreDesdeAgregados,
  estadoRevisionAbono,
  valorPendienteAbono,
} from "./conciliacion-extracto";

const m = (clasificacion: string, valorAbs: number) => ({ clasificacion, valorAbs });

describe("calcularCuadre", () => {
  it("cuenta cada movimiento una sola vez y cumple la identidad total = abonos + débitos + no clasificables", () => {
    const c = calcularCuadre([
      m("ABONO_CIERTO", 1000),
      m("ABONO_CIERTO", 500.5),
      m("DEBITO", 200),
      m("NO_CLASIFICABLE", 75.25),
    ]);
    expect(c.abonos).toEqual({ cantidad: 2, valor: 1500.5 });
    expect(c.debitos).toEqual({ cantidad: 1, valor: 200 });
    expect(c.noClasificables).toEqual({ cantidad: 1, valor: 75.25 });
    expect(c.total).toEqual({ cantidad: 4, valor: 1775.75 });
    expect(c.identidadOk).toBe(true);
  });

  it("compara en valor absoluto: un importe negativo cuenta por su magnitud", () => {
    const c = calcularCuadre([m("DEBITO", -300), m("ABONO_CIERTO", 300)]);
    expect(c.debitos.valor).toBe(300);
    expect(c.total.valor).toBe(600);
  });

  it("aritmética exacta en centavos", () => {
    const c = calcularCuadre([m("ABONO_CIERTO", 0.1), m("ABONO_CIERTO", 0.2)]);
    expect(c.abonos.valor).toBe(0.3);
    expect(c.total.valor).toBe(0.3);
  });

  it("una clasificación desconocida se trata como no clasificable, nunca como abono", () => {
    const c = calcularCuadre([m("RARO", 100)]);
    expect(c.abonos.cantidad).toBe(0);
    expect(c.noClasificables).toEqual({ cantidad: 1, valor: 100 });
    expect(c.identidadOk).toBe(true);
  });

  it("estado: sin pendientes solo si no hay no clasificables ni líneas sin interpretar", () => {
    expect(calcularCuadre([m("ABONO_CIERTO", 1), m("DEBITO", 1)]).estado).toBe("SIN_PENDIENTES");
    expect(calcularCuadre([m("NO_CLASIFICABLE", 1)]).estado).toBe("CON_PENDIENTES");
    expect(calcularCuadre([m("ABONO_CIERTO", 1)], 2).estado).toBe("CON_PENDIENTES");
  });

  it("un extracto vacío no tiene pendientes y su identidad se cumple", () => {
    const c = calcularCuadre([]);
    expect(c.total).toEqual({ cantidad: 0, valor: 0 });
    expect(c.identidadOk).toBe(true);
    expect(c.estado).toBe("SIN_PENDIENTES");
  });

  it("verificar un no clasificable lo MUEVE de categoría (no se duplica)", () => {
    const antes = calcularCuadre([m("NO_CLASIFICABLE", 400), m("ABONO_CIERTO", 100)]);
    const despues = calcularCuadre([m("ABONO_CIERTO", 400), m("ABONO_CIERTO", 100)]);
    expect(antes.total).toEqual(despues.total);
    expect(antes.noClasificables.cantidad).toBe(1);
    expect(despues.noClasificables.cantidad).toBe(0);
    expect(despues.abonos).toEqual({ cantidad: 2, valor: 500 });
  });
});

describe("estado de revisión de un abono", () => {
  it("se deriva de lo aplicado", () => {
    expect(estadoRevisionAbono(1000, 0)).toBe("POR_REVISAR");
    expect(estadoRevisionAbono(1000, 400)).toBe("PARCIAL");
    expect(estadoRevisionAbono(1000, 1000)).toBe("APLICADO");
  });
  it("el sobrante queda pendiente", () => {
    expect(valorPendienteAbono(1000, 400)).toBe(600);
    expect(valorPendienteAbono(1000, 1000)).toBe(0);
    expect(valorPendienteAbono(1000, 1200)).toBe(0);
  });
  it("compara en centavos", () => {
    expect(estadoRevisionAbono(0.3, 0.1 + 0.2)).toBe("APLICADO");
  });
});

describe("cuadreDesdeAgregados", () => {
  it("da el mismo resultado que calcularCuadre sobre los movimientos", () => {
    const movs = [
      m("ABONO_CIERTO", 1000),
      m("ABONO_CIERTO", 500.5),
      m("DEBITO", 200),
      m("NO_CLASIFICABLE", 75.25),
    ];
    const desdeAgregados = cuadreDesdeAgregados(
      [
        { clasificacion: "ABONO_CIERTO", cantidad: 2, valor: 1500.5 },
        { clasificacion: "DEBITO", cantidad: 1, valor: 200 },
        { clasificacion: "NO_CLASIFICABLE", cantidad: 1, valor: 75.25 },
      ],
      3,
    );
    expect(desdeAgregados).toEqual(calcularCuadre(movs, 3));
  });

  it("una clasificación desconocida cuenta como no clasificable", () => {
    const c = cuadreDesdeAgregados([{ clasificacion: "RARO", cantidad: 1, valor: 10 }]);
    expect(c.abonos.cantidad).toBe(0);
    expect(c.noClasificables.cantidad).toBe(1);
  });
});
