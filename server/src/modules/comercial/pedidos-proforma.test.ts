import { describe, it, expect } from "vitest";
import {
  cantidadesAFacturar,
  cantidadesRemisionadas,
  calcularRetencionesSiesa,
  type ConfiguracionRetencionSiesa,
} from "./pedidos-proforma";

describe("cantidadesAFacturar", () => {
  it("con remisiones factura lo remisionado (parcial)", () => {
    expect(cantidadesAFacturar([2000], [250])).toEqual([250]);
  });

  it("completamente remisionado factura lo remisionado", () => {
    expect(cantidadesAFacturar([2000], [2000])).toEqual([2000]);
  });

  it("sin remisiones factura lo pedido", () => {
    expect(cantidadesAFacturar([2000], [0])).toEqual([2000]);
  });

  it("sin vínculo con Siesa factura lo pedido", () => {
    expect(cantidadesAFacturar([2000], null)).toEqual([2000]);
  });
});

const porcentajes = { retencionFuentePct: 2.5, retencionIvaPct: 15, retencionIcaPct: 0.7 };

describe("cantidadesRemisionadas", () => {
  it("empareja por posición cuando el ítem coincide", () => {
    expect(
      cantidadesRemisionadas(
        [{ itemRowId: 7265 }, { itemRowId: 9001 }],
        [
          { itemRowId: 7265, cantidadRemisionada: 250 },
          { itemRowId: 9001, cantidadRemisionada: 0 },
        ],
      ),
    ).toEqual([250, 0]);
  });

  it("si el número de líneas no coincide devuelve null", () => {
    expect(
      cantidadesRemisionadas(
        [{ itemRowId: 1 }],
        [
          { itemRowId: 1, cantidadRemisionada: 1 },
          { itemRowId: 2, cantidadRemisionada: 1 },
        ],
      ),
    ).toBeNull();
  });

  it("si un ítem no coincide en su posición devuelve null", () => {
    expect(
      cantidadesRemisionadas([{ itemRowId: 1 }], [{ itemRowId: 2, cantidadRemisionada: 1 }]),
    ).toBeNull();
  });
});

const llaves = new Map([
  ["1020", { tasa: 2.5, porcentajeBase: 100, baseMinima: 524000 }],
  ["2001", { tasa: 15, porcentajeBase: 100, baseMinima: 99560 }],
  ["3005", { tasa: 0.7, porcentajeBase: 100, baseMinima: 0 }],
  ["3007", { tasa: 1, porcentajeBase: 100, baseMinima: 0 }],
]);
const reglasG1 = [
  { grupo: "G1", clase: 1, llave: "1020", conGeografia: false },
  { grupo: "G1", clase: 2, llave: "2001", conGeografia: false },
  { grupo: "G1", clase: 3, llave: "3005", conGeografia: false },
];
const clienteTodo = [
  { clase: 1, aplica: true, llave: null },
  { clase: 2, aplica: true, llave: null },
  { clase: 3, aplica: true, llave: null },
];
const configBase = (
  extra: Partial<ConfiguracionRetencionSiesa> = {},
): ConfiguracionRetencionSiesa => ({
  clientes: clienteTodo,
  grupoPorItem: new Map([[10, "G1"]]),
  reglasGrupo: reglasG1,
  llaves,
  ...extra,
});
const linea = (bruto: number, itemRowId: number | null = 10) => ({
  itemRowId,
  bruto,
  iva: bruto * 0.19,
});

describe("calcularRetencionesSiesa", () => {
  it("factura real 805251: renta, reteIVA e ICA con la llave del grupo del ítem", () => {
    const { retenciones } = calcularRetencionesSiesa(
      [linea(7_424_000)],
      "COP",
      configBase(),
      porcentajes,
    );
    expect(retenciones).toEqual({
      aplicaRetencion: true,
      retencionPct: 2.5,
      aplicaRetencionIva: true,
      retencionIvaPct: 15,
      aplicaIca: true,
      icaPct: 0.7,
    });
  });

  it("base por debajo del mínimo: no aplica renta ni reteIVA, solo ICA (bruto 480.000)", () => {
    const { retenciones } = calcularRetencionesSiesa(
      [linea(480_000)],
      "COP",
      configBase(),
      porcentajes,
    );
    expect(retenciones.aplicaRetencion).toBe(false);
    expect(retenciones.aplicaRetencionIva).toBe(false);
    expect(retenciones.aplicaIca).toBe(true);
    expect(retenciones.icaPct).toBe(0.7);
  });

  it("la llave del cliente manda sobre la del grupo del ítem", () => {
    const config = configBase({
      clientes: [{ clase: 3, aplica: true, llave: "3007" }],
    });
    const { retenciones } = calcularRetencionesSiesa(
      [linea(1_000_000)],
      "COP",
      config,
      porcentajes,
    );
    expect(retenciones.aplicaIca).toBe(true);
    expect(retenciones.icaPct).toBe(1);
  });

  it("clase que el cliente no tiene activa no se aplica", () => {
    const config = configBase({ clientes: [{ clase: 1, aplica: false, llave: null }] });
    const { retenciones } = calcularRetencionesSiesa(
      [linea(7_424_000)],
      "COP",
      config,
      porcentajes,
    );
    expect(retenciones).toMatchObject({
      aplicaRetencion: false,
      aplicaRetencionIva: false,
      aplicaIca: false,
    });
  });

  it("ICA de Yumbo (clase 34) cuenta como ICA", () => {
    const config = configBase({
      clientes: [{ clase: 34, aplica: true, llave: "3007" }],
    });
    const { retenciones } = calcularRetencionesSiesa(
      [linea(1_000_000)],
      "COP",
      config,
      porcentajes,
    );
    expect(retenciones.aplicaIca).toBe(true);
    expect(retenciones.icaPct).toBe(1);
  });

  it("sin llave resoluble: renta e ICA no se retienen (como factura Siesa) y avisa", () => {
    const config = configBase({
      clientes: [
        { clase: 1, aplica: true, llave: null },
        { clase: 3, aplica: true, llave: null },
      ],
      grupoPorItem: new Map([[10, null]]),
    });
    const { retenciones, advertencias } = calcularRetencionesSiesa(
      [linea(7_424_000)],
      "COP",
      config,
      porcentajes,
    );
    expect(retenciones).toMatchObject({ aplicaRetencion: false, aplicaIca: false });
    expect(advertencias.length).toBeGreaterThan(0);
  });

  it("sin llave resoluble: ReteIVA usa el porcentaje de la empresa (compañía 3) y avisa", () => {
    const config = configBase({
      clientes: [{ clase: 2, aplica: true, llave: null }],
      grupoPorItem: new Map([[10, null]]),
    });
    const { retenciones, advertencias } = calcularRetencionesSiesa(
      [linea(7_424_000)],
      "COP",
      config,
      porcentajes,
    );
    expect(retenciones).toMatchObject({ aplicaRetencionIva: true, retencionIvaPct: 15 });
    expect(advertencias.length).toBeGreaterThan(0);
  });

  it("líneas con llaves distintas: porcentaje efectivo sobre la base de la clase", () => {
    const config = configBase({
      clientes: [{ clase: 3, aplica: true, llave: null }],
      grupoPorItem: new Map([
        [10, "G1"],
        [11, "G2"],
      ]),
      reglasGrupo: [...reglasG1, { grupo: "G2", clase: 3, llave: "3007", conGeografia: false }],
    });
    const { retenciones } = calcularRetencionesSiesa(
      [linea(1_000_000, 10), linea(1_000_000, 11)],
      "COP",
      config,
      porcentajes,
    );
    // 0,7% + 1% sobre 1.000.000 c/u = 17.000 sobre 2.000.000 = 0,85%
    expect(retenciones.icaPct).toBe(0.85);
  });

  it("regla sin geografía tiene prioridad sobre la de una ciudad concreta", () => {
    const config = configBase({
      clientes: [{ clase: 3, aplica: true, llave: null }],
      reglasGrupo: [
        { grupo: "G1", clase: 3, llave: "3007", conGeografia: true },
        { grupo: "G1", clase: 3, llave: "3005", conGeografia: false },
      ],
    });
    const { retenciones } = calcularRetencionesSiesa(
      [linea(1_000_000)],
      "COP",
      config,
      porcentajes,
    );
    expect(retenciones.icaPct).toBe(0.7);
  });

  it("en otra moneda no compara la base mínima y avisa", () => {
    const { retenciones, advertencias } = calcularRetencionesSiesa(
      [linea(1_000)],
      "USD",
      configBase(),
      porcentajes,
    );
    expect(retenciones.aplicaRetencion).toBe(true);
    expect(advertencias.some((a) => a.includes("USD"))).toBe(true);
  });

  it("% base de la llave reduce la base y puede dejarla bajo el mínimo", () => {
    const config = configBase({
      llaves: new Map([["1020", { tasa: 2.5, porcentajeBase: 50, baseMinima: 524000 }]]),
      clientes: [{ clase: 1, aplica: true, llave: null }],
    });
    // 50% de 1.000.000 = 500.000 < 524.000
    const { retenciones } = calcularRetencionesSiesa(
      [linea(1_000_000)],
      "COP",
      config,
      porcentajes,
    );
    expect(retenciones.aplicaRetencion).toBe(false);
    expect(retenciones.retencionPct).toBe(2.5);
  });
});
