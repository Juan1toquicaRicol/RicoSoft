import { describe, it, expect } from "vitest";
import { normalizarTexto, sugerirCruces, type FacturaParaCruce } from "./conciliacion-matching";

const f = (id: string, extra: Partial<FacturaParaCruce> = {}): FacturaParaCruce => ({
  id,
  terceroRowId: 1,
  terceroNit: "900111222",
  terceroNombre: "PLASTICOS ANDINOS SAS",
  tipoDocto: "FVE",
  prefijo: null,
  consecutivo: 4500,
  saldoPorConciliar: 1000,
  ...extra,
});

const mov = (valorPendiente: number, descripcion = "TRANSFERENCIA RECIBIDA") => ({
  valorPendiente,
  descripcion,
});

describe("sugerirCruces — coincidencia exacta", () => {
  it("UNICO: un solo candidato con el mismo valor", () => {
    const r = sugerirCruces(mov(1000), [
      f("a"),
      f("b", { terceroRowId: 2, saldoPorConciliar: 999 }),
    ]);
    expect(r.resultado).toBe("UNICO");
    expect(r.sugerencias[0]).toMatchObject({ tipo: "FACTURA", facturaIds: ["a"], total: 1000 });
  });

  it("una diferencia de valor NO genera sugerencia (queda para relación manual)", () => {
    expect(sugerirCruces(mov(1000.01), [f("a")]).resultado).toBe("NINGUNO");
    expect(sugerirCruces(mov(999), [f("a")]).resultado).toBe("NINGUNO");
  });

  it("AMBIGUO: el mismo valor en varias facturas lista los candidatos y no elige", () => {
    const r = sugerirCruces(mov(1000), [
      f("a"),
      f("b", { terceroRowId: 2, terceroNombre: "OTRO CLIENTE", terceroNit: "800" }),
    ]);
    expect(r.resultado).toBe("AMBIGUO");
    expect(r.sugerencias).toHaveLength(2);
  });

  it("compara en centavos", () => {
    const r = sugerirCruces(mov(0.1 + 0.2), [f("a", { saldoPorConciliar: 0.3 })]);
    expect(r.resultado).toBe("UNICO");
  });

  it("ignora facturas sin saldo por conciliar y movimientos sin valor pendiente", () => {
    expect(sugerirCruces(mov(1000), [f("a", { saldoPorConciliar: 0 })]).resultado).toBe("NINGUNO");
    expect(sugerirCruces(mov(0), [f("a")]).resultado).toBe("NINGUNO");
  });
});

describe("sugerirCruces — total de un cliente", () => {
  const dos = [
    f("a", { saldoPorConciliar: 600, consecutivo: 4501 }),
    f("b", { saldoPorConciliar: 400, consecutivo: 4502 }),
  ];

  it("la suma exacta de todas las facturas abiertas de un cliente (2 o más)", () => {
    const r = sugerirCruces(mov(1000), dos);
    expect(r.resultado).toBe("UNICO");
    expect(r.sugerencias[0]).toMatchObject({
      tipo: "TOTAL_CLIENTE",
      facturaIds: ["a", "b"],
      total: 1000,
    });
  });

  it("no busca subconjuntos arbitrarios: eso es manual", () => {
    const tres = [...dos, f("c", { saldoPorConciliar: 300, consecutivo: 4503 })];
    expect(sugerirCruces(mov(1000), tres).resultado).toBe("NINGUNO"); // 600+400 existe, pero no es el total
  });

  it("con una sola factura no duplica el candidato como total de cliente", () => {
    expect(sugerirCruces(mov(1000), [f("a")]).sugerencias).toHaveLength(1);
  });

  it("no mezcla facturas de clientes distintos", () => {
    const r = sugerirCruces(mov(1000), [
      f("a", { saldoPorConciliar: 600 }),
      f("b", { terceroRowId: 2, saldoPorConciliar: 400 }),
    ]);
    expect(r.resultado).toBe("NINGUNO");
  });
});

describe("sugerirCruces — señales de identidad (solo ordenan y explican)", () => {
  const dos = [
    f("a", { terceroRowId: 1, terceroNit: "900111222", terceroNombre: "PLASTICOS ANDINOS SAS" }),
    f("b", {
      terceroRowId: 2,
      terceroNit: "800333444",
      terceroNombre: "EMPAQUES DEL SUR LTDA",
      consecutivo: 7777,
    }),
  ];

  it("el NIT en la descripción (con puntos o guiones, con o sin dígito de verificación) sube el candidato", () => {
    for (const texto of ["PAGO NIT 800.333.444", "CONSIGNACION 800333444-7", "ABONO 8003334447"]) {
      const r = sugerirCruces(mov(1000, texto), dos);
      expect(r.resultado).toBe("AMBIGUO");
      expect(r.sugerencias[0].facturaIds).toEqual(["b"]);
      expect(r.sugerencias[0].conIdentidad).toBe(true);
      expect(r.sugerencias[0].senales.map((s) => s.tipo)).toContain("NIT_EN_TEXTO");
    }
  });

  it("el número de factura en la descripción es una señal", () => {
    const r = sugerirCruces(mov(1000, "PAGO FACTURA FVE 7777"), dos);
    expect(r.sugerencias[0].facturaIds).toEqual(["b"]);
    expect(r.sugerencias[0].senales.map((s) => s.tipo)).toContain("NUMERO_EN_TEXTO");
  });

  it("un número corto no cuenta como número de factura", () => {
    const r = sugerirCruces(mov(1000, "PAGO 77"), [f("b", { consecutivo: 77 })]);
    expect(r.sugerencias[0].senales.map((s) => s.tipo)).not.toContain("NUMERO_EN_TEXTO");
  });

  it("el nombre cuenta con 2 palabras significativas (ignora sufijos societarios)", () => {
    const r = sugerirCruces(mov(1000, "PLASTICOS ANDINOS PAGO"), dos);
    expect(r.sugerencias[0].facturaIds).toEqual(["a"]);
    expect(r.sugerencias[0].senales.map((s) => s.tipo)).toContain("NOMBRE_PARECIDO");
  });

  it("un nombre abreviado o ausente no genera señal ni cambia el resultado: solo cuenta el valor", () => {
    const r = sugerirCruces(mov(1000, "PLAST ANDIN"), [f("a")]);
    expect(r.resultado).toBe("UNICO");
    expect(r.sugerencias[0]).toMatchObject({ conIdentidad: false });
    expect(r.sugerencias[0].senales.map((s) => s.tipo)).toEqual(["VALOR_EXACTO"]);
    expect(sugerirCruces(mov(1000, ""), [f("a")]).resultado).toBe("UNICO");
  });

  it("limita la cantidad de candidatos devueltos", () => {
    const muchas = Array.from({ length: 30 }, (_, i) =>
      f(`f${i}`, { terceroRowId: i + 10, terceroNombre: `CLIENTE ${i}`, terceroNit: `${i}` }),
    );
    const r = sugerirCruces(mov(1000), muchas, 5);
    expect(r.resultado).toBe("AMBIGUO");
    expect(r.sugerencias).toHaveLength(5);
  });
});

describe("normalizarTexto", () => {
  it("quita tildes, signos y pasa a mayúsculas", () => {
    expect(normalizarTexto("Pago—Compañía Ñandú, S.A.")).toBe("PAGO COMPANIA NANDU S A");
  });
});
