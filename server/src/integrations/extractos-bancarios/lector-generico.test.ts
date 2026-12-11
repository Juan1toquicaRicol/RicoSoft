import { describe, it, expect } from "vitest";
import { leerExtracto, parsearMonto } from "./lector-generico";
import type { ItemTexto, PaginaItems } from "./pdf-items";

/**
 * El lector se prueba con extractos SINTÉTICOS: no hay PDFs reales de ningún
 * banco en el repositorio. Estas pruebas fijan el CRITERIO (no adivinar), no el
 * formato de un banco concreto.
 */
const ancho = (t: string) => t.length * 6;
const izq = (x: number, y: number, texto: string): ItemTexto => ({
  x,
  y,
  ancho: ancho(texto),
  texto,
});
/** Texto alineado a la DERECHA contra `derecha` (como los importes de un extracto). */
const der = (derecha: number, y: number, texto: string): ItemTexto => ({
  x: derecha - ancho(texto),
  y,
  ancho: ancho(texto),
  texto,
});

const encabezado = (y: number): ItemTexto[] => [
  izq(40, y, "Fecha"),
  izq(120, y, "Descripción"),
  der(420, y, "Débitos"),
  der(490, y, "Créditos"),
  der(560, y, "Saldo"),
];

const pagina = (n: number, items: ItemTexto[]): PaginaItems => ({ pagina: n, items });

describe("parsearMonto", () => {
  const casos: Array<[string, number, boolean]> = [
    ["1.234.567,89", 1234567.89, false],
    ["1,234,567.89", 1234567.89, false],
    ["1234567.89", 1234567.89, false],
    ["1.000", 1000, false],
    ["1.000,00", 1000, false],
    ["500,5", 500.5, false],
    ["$ 2.500.000", 2500000, false],
    ["-1.000,00", 1000, true],
    ["(1.000)", 1000, true],
    ["1.000,00-", 1000, true],
    ["0,00", 0, false],
    ["12345", 12345, false],
  ];
  it.each(casos)("interpreta %s", (texto, valor, negativo) => {
    expect(parsearMonto(texto)).toMatchObject({ valor, negativo });
  });

  it("reconoce la marca explícita CR / DB", () => {
    expect(parsearMonto("1.000,00 CR")).toMatchObject({ valor: 1000, marca: "CR" });
    expect(parsearMonto("250,00 db")).toMatchObject({ valor: 250, marca: "DB" });
  });

  it("ante cualquier ambigüedad devuelve null en vez de adivinar", () => {
    for (const t of [
      "",
      "abc",
      "1.23.456",
      "12,345,67",
      "1.234,567",
      "1,2,3",
      "12 34",
      "1.000,00,00",
      "--5",
    ]) {
      expect(parsearMonto(t), t).toBeNull();
    }
  });
});

describe("leerExtracto — columnas de crédito y débito", () => {
  const extracto = pagina(1, [
    ...encabezado(700),
    izq(40, 680, "01/12/2026"),
    izq(120, 680, "TRANSFERENCIA PLASTICOS ANDINOS"),
    der(490, 680, "1.500.000,00"),
    der(560, 680, "9.500.000,00"),
    izq(40, 660, "02/12/2026"),
    izq(120, 660, "PAGO PROVEEDOR"),
    der(420, 660, "300.000,00"),
    der(560, 660, "9.200.000,00"),
  ]);

  it("una columna de crédito es un ABONO_CIERTO y una de débito un DEBITO", () => {
    const r = leerExtracto([extracto]);
    expect(r.encabezadosReconocidos).toBe(true);
    expect(r.movimientos).toHaveLength(2);
    expect(r.movimientos[0]).toMatchObject({
      fecha: new Date("2026-12-01T00:00:00.000Z"),
      descripcion: "TRANSFERENCIA PLASTICOS ANDINOS",
      valorAbs: 1500000,
      clasificacion: "ABONO_CIERTO",
      motivo: "Columna de crédito",
    });
    expect(r.movimientos[1]).toMatchObject({ valorAbs: 300000, clasificacion: "DEBITO" });
    expect(r.lineasNoInterpretadas).toBe(0);
  });

  it("el saldo corrido NUNCA se toma como el valor del movimiento", () => {
    const r = leerExtracto([extracto]);
    expect(r.movimientos.map((m) => m.valorAbs)).toEqual([1500000, 300000]);
  });

  it("los ceros de la columna que no aplica se ignoran", () => {
    const r = leerExtracto([
      pagina(1, [
        ...encabezado(700),
        izq(40, 680, "01/12/2026"),
        izq(120, 680, "ABONO"),
        der(420, 680, "0,00"),
        der(490, 680, "800.000,00"),
        der(560, 680, "800.000,00"),
      ]),
    ]);
    expect(r.movimientos).toHaveLength(1);
    expect(r.movimientos[0]).toMatchObject({ valorAbs: 800000, clasificacion: "ABONO_CIERTO" });
  });

  it("crédito y débito con valor en la misma línea no se interpretan", () => {
    const r = leerExtracto([
      pagina(1, [
        ...encabezado(700),
        izq(40, 680, "01/12/2026"),
        izq(120, 680, "RARO"),
        der(420, 680, "100,00"),
        der(490, 680, "100,00"),
      ]),
    ]);
    expect(r.movimientos).toHaveLength(0);
    expect(r.lineasNoInterpretadas).toBe(1);
  });

  it("una marca DB en la columna de crédito se contradice: no se afirma nada", () => {
    const r = leerExtracto([
      pagina(1, [
        ...encabezado(700),
        izq(40, 680, "01/12/2026"),
        izq(120, 680, "RARO"),
        der(490, 680, "100,00 DB"),
      ]),
    ]);
    expect(r.movimientos).toHaveLength(0);
    expect(r.lineasNoInterpretadas).toBe(1);
  });

  it("un importe fuera de toda columna no se toma como importe (queda en la descripción)", () => {
    const r = leerExtracto([
      pagina(1, [
        ...encabezado(700),
        izq(40, 680, "01/12/2026"),
        izq(120, 680, "CUOTA 12.345.678"),
        der(490, 680, "50.000,00"),
      ]),
    ]);
    expect(r.movimientos[0].valorAbs).toBe(50000);
  });
});

describe("leerExtracto — columna única de valor (no se adivina)", () => {
  const conValor = (y: number, importe: string, extra: string[] = []): ItemTexto[] => [
    izq(40, y, "01/12/2026"),
    izq(120, y, "MOVIMIENTO X"),
    der(490, y, importe),
    ...extra.map((e) => izq(500, y, e)),
  ];
  const encabezadoValor = (y: number): ItemTexto[] => [
    izq(40, y, "Fecha"),
    izq(120, y, "Descripción"),
    der(490, y, "Valor"),
    der(560, y, "Saldo"),
  ];

  it("un importe POSITIVO sin marca es NO_CLASIFICABLE (no se supone que sea abono)", () => {
    const r = leerExtracto([
      pagina(1, [...encabezadoValor(700), ...conValor(680, "1.000.000,00")]),
    ]);
    expect(r.movimientos[0]).toMatchObject({
      clasificacion: "NO_CLASIFICABLE",
      valorAbs: 1000000,
    });
    expect(r.movimientos[0].motivo).toMatch(/sin indicador/);
  });

  it("sin indicador, una descripción «PAGO A ...» o de nómina es egreso (DEBITO)", () => {
    const fila = (y: number, desc: string, importe: string): ItemTexto[] => [
      izq(40, y, "01/12/2026"),
      izq(120, y, desc),
      der(490, y, importe),
    ];
    const r = leerExtracto([
      pagina(1, [
        ...encabezadoValor(700),
        ...fila(680, "PAGO A PROVEEDOR XYZ", "100.000,00"),
        ...fila(660, "PAGO NOMINA DICIEMBRE", "200.000,00"),
        ...fila(640, "PAGO DE PROV FLEXIBLES TOCAN", "300.000,00"),
        ...fila(620, "PAGO AL DIA", "400.000,00"),
      ]),
    ]);
    expect(r.movimientos.map((m) => m.clasificacion)).toEqual([
      "DEBITO",
      "DEBITO",
      "NO_CLASIFICABLE",
      "NO_CLASIFICABLE",
    ]);
  });

  it("la descripción nunca contradice una columna o marca: una marca CR sigue siendo abono", () => {
    const r = leerExtracto([
      pagina(1, [
        ...encabezadoValor(700),
        izq(40, 680, "01/12/2026"),
        izq(120, 680, "PAGO A PROVEEDOR"),
        der(490, 680, "100,00 CR"),
      ]),
    ]);
    expect(r.movimientos[0].clasificacion).toBe("ABONO_CIERTO");
  });

  it("un importe NEGATIVO es débito", () => {
    const r = leerExtracto([pagina(1, [...encabezadoValor(700), ...conValor(680, "-250.000,00")])]);
    expect(r.movimientos[0]).toMatchObject({ clasificacion: "DEBITO", valorAbs: 250000 });
  });

  it("la marca CR es abono y la DB es débito", () => {
    const r = leerExtracto([
      pagina(1, [
        ...encabezadoValor(700),
        ...conValor(680, "900.000,00 CR"),
        ...conValor(660, "400.000,00 DB"),
      ]),
    ]);
    expect(r.movimientos.map((m) => m.clasificacion)).toEqual(["ABONO_CIERTO", "DEBITO"]);
  });

  it("un encabezado con Débito/Crédito juntos es ambiguo: no se clasifica por columna", () => {
    const r = leerExtracto([
      pagina(1, [
        izq(40, 700, "Fecha"),
        izq(120, 700, "Descripción"),
        der(490, 700, "Débito/Crédito"),
        izq(40, 680, "01/12/2026"),
        izq(120, 680, "X"),
        der(490, 680, "100,00"),
      ]),
    ]);
    expect(r.movimientos).toHaveLength(0);
    expect(r.lineasNoInterpretadas).toBe(1);
  });
});

describe("leerExtracto — estructura del documento", () => {
  it("sin encabezado de columnas reconocido no se interpreta ninguna línea", () => {
    const r = leerExtracto([
      pagina(1, [izq(40, 680, "01/12/2026"), izq(120, 680, "ALGO"), der(490, 680, "1.000,00")]),
    ]);
    expect(r.encabezadosReconocidos).toBe(false);
    expect(r.movimientos).toHaveLength(0);
    expect(r.lineasNoInterpretadas).toBe(1);
  });

  it("un PDF sin texto (escaneado) se detecta", () => {
    expect(leerExtracto([pagina(1, [])]).hayTexto).toBe(false);
    expect(leerExtracto([]).hayTexto).toBe(false);
  });

  it("la descripción que continúa en la línea siguiente se une al movimiento", () => {
    const r = leerExtracto([
      pagina(1, [
        ...encabezado(700),
        izq(40, 680, "01/12/2026"),
        izq(120, 680, "TRANSFERENCIA DESDE"),
        der(490, 680, "1.000,00"),
        izq(120, 668, "NIT 900.111.222"),
        izq(40, 650, "02/12/2026"),
        izq(120, 650, "OTRO"),
        der(490, 650, "2.000,00"),
      ]),
    ]);
    expect(r.movimientos[0].descripcion).toBe("TRANSFERENCIA DESDE NIT 900.111.222");
    expect(r.movimientos[1].descripcion).toBe("OTRO");
  });

  it("una página sin encabezado reutiliza el de la anterior y guarda el número de página", () => {
    const r = leerExtracto([
      pagina(1, [
        ...encabezado(700),
        izq(40, 680, "01/12/2026"),
        izq(120, 680, "A"),
        der(490, 680, "1.000,00"),
      ]),
      pagina(2, [izq(40, 680, "03/12/2026"), izq(120, 680, "B"), der(490, 680, "2.000,00")]),
    ]);
    expect(r.movimientos.map((m) => [m.pagina, m.valorAbs])).toEqual([
      [1, 1000],
      [2, 2000],
    ]);
  });

  it("la fecha pegada a la descripción en un mismo fragmento también se reconoce", () => {
    const r = leerExtracto([
      pagina(1, [
        ...encabezado(700),
        izq(40, 680, "01/12/2026 TRANSFERENCIA ACME"),
        der(490, 680, "1.000,00"),
      ]),
    ]);
    expect(r.movimientos[0]).toMatchObject({ descripcion: "TRANSFERENCIA ACME", valorAbs: 1000 });
  });

  it("totales y saldos sin fecha no se confunden con movimientos", () => {
    const r = leerExtracto([
      pagina(1, [
        ...encabezado(700),
        izq(120, 690, "SALDO ANTERIOR"),
        der(560, 690, "5.000.000,00"),
        izq(40, 680, "01/12/2026"),
        izq(120, 680, "A"),
        der(490, 680, "1.000,00"),
        izq(120, 660, "TOTAL CREDITOS"),
        der(490, 660, "1.000,00"),
      ]),
    ]);
    expect(r.movimientos).toHaveLength(1);
  });
});

describe("leerExtracto — fechas", () => {
  const una = (fecha: string, y: number) => [
    izq(40, y, fecha),
    izq(120, y, "X"),
    der(490, y, "1.000,00"),
  ];

  it("año primero (yyyy-mm-dd) no es ambiguo", () => {
    const r = leerExtracto([pagina(1, [...encabezado(700), ...una("2026-03-12", 680)])]);
    expect(r.movimientos[0].fecha).toEqual(new Date("2026-03-12T00:00:00.000Z"));
  });

  it("por defecto dd/mm/yyyy (día primero)", () => {
    const r = leerExtracto([pagina(1, [...encabezado(700), ...una("03/12/2026", 680)])]);
    expect(r.movimientos[0].fecha).toEqual(new Date("2026-12-03T00:00:00.000Z"));
  });

  it("si el propio extracto demuestra mes primero (el 2.º número supera 12), lo respeta", () => {
    const r = leerExtracto([
      pagina(1, [...encabezado(700), ...una("12/25/2026", 680), ...una("03/12/2026", 660)]),
    ]);
    expect(r.movimientos.map((m) => m.fecha.toISOString().slice(0, 10))).toEqual([
      "2026-12-25",
      "2026-03-12",
    ]);
  });

  it("una fecha inexistente no se inventa: cuenta como línea no interpretada", () => {
    const r = leerExtracto([pagina(1, [...encabezado(700), ...una("31/02/2026", 680)])]);
    expect(r.movimientos).toHaveLength(0);
    expect(r.lineasNoInterpretadas).toBe(1);
  });
});

describe("leerExtracto — banco que marca los egresos en negativo", () => {
  const fila = (y: number, desc: string, importe: string): ItemTexto[] => [
    izq(40, y, "01/12/2026"),
    izq(120, y, desc),
    der(490, y, importe),
  ];

  it("un importe positivo es abono y uno negativo o «PAGO A» sigue siendo egreso", () => {
    const r = leerExtracto(
      [
        pagina(1, [
          izq(40, 700, "Fecha"),
          izq(120, 700, "Descripción"),
          der(490, 700, "Valor"),
          der(560, 700, "Saldo"),
          ...fila(680, "PAGO DE PROV CLIENTE", "300.000,00"),
          ...fila(660, "IMPTO GOBIERNO", "-1.200,00"),
          ...fila(640, "PAGO A PROVEEDOR", "100.000,00"),
        ]),
      ],
      { positivoEsAbono: true },
    );
    expect(r.movimientos.map((m) => m.clasificacion)).toEqual(["ABONO_CIERTO", "DEBITO", "DEBITO"]);
  });
});
