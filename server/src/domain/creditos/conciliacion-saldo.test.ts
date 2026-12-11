import { describe, it, expect } from "vitest";
import {
  descuentaDelSaldo,
  descuentoPorReflejar,
  descuentoSuperaSaldo,
  observarReflejo,
  reflejoConfirmado,
  saldoPorConciliar,
  type AplicacionParaSaldo,
} from "./conciliacion-saldo";

const app = (
  estado: string,
  valorAplicado: number,
  saldoSiesaAlMarcar: number | null = null,
): AplicacionParaSaldo => ({ estado, valorAplicado, saldoSiesaAlMarcar });

describe("saldo por conciliar", () => {
  it("LISTA_PARA_SIESA y MARCADA_EN_SIESA descuentan; REFLEJADA y ANULADA no", () => {
    expect(descuentaDelSaldo("LISTA_PARA_SIESA")).toBe(true);
    expect(descuentaDelSaldo("MARCADA_EN_SIESA")).toBe(true);
    expect(descuentaDelSaldo("REFLEJADA")).toBe(false);
    expect(descuentaDelSaldo("ANULADA")).toBe(false);
  });

  it("resta del saldo oficial solo lo que todavía no se verificó como reflejado", () => {
    const apps = [
      app("LISTA_PARA_SIESA", 300),
      app("MARCADA_EN_SIESA", 200),
      app("REFLEJADA", 100),
    ];
    expect(descuentoPorReflejar(apps)).toBe(500);
    expect(saldoPorConciliar(1000, apps)).toBe(500);
  });

  it("sin aplicaciones el saldo por conciliar es el oficial", () => {
    expect(saldoPorConciliar(1234.56, [])).toBe(1234.56);
  });

  it("nunca queda negativo y permite avisar que el descuento supera el saldo", () => {
    const apps = [app("LISTA_PARA_SIESA", 1500)];
    expect(saldoPorConciliar(1000, apps)).toBe(0);
    expect(descuentoSuperaSaldo(1000, apps)).toBe(true);
    expect(descuentoSuperaSaldo(1500, apps)).toBe(false);
  });

  it("suma en centavos exactos", () => {
    const apps = [app("LISTA_PARA_SIESA", 0.1), app("LISTA_PARA_SIESA", 0.2)];
    expect(descuentoPorReflejar(apps)).toBe(0.3);
    expect(saldoPorConciliar(1, apps)).toBe(0.7);
  });
});

describe("observarReflejo", () => {
  const abierta = (saldoSiesaActual: number, aplicaciones: AplicacionParaSaldo[]) =>
    observarReflejo({ estadoSiesa: "ABIERTA", saldoSiesaActual, aplicaciones });

  it("sin aplicaciones marcadas no hay observación", () => {
    expect(abierta(900, [app("LISTA_PARA_SIESA", 100)])).toBeNull();
    expect(abierta(900, [app("REFLEJADA", 100, 1000)])).toBeNull();
  });

  it("COINCIDE: el saldo bajó exactamente lo marcado", () => {
    expect(abierta(900, [app("MARCADA_EN_SIESA", 100, 1000)])).toEqual({
      observacion: "COINCIDE",
      bajaObservada: 100,
      bajaEsperada: 100,
      diferencia: 0,
    });
  });

  it("PARCIAL: bajó menos de lo marcado", () => {
    expect(abierta(960, [app("MARCADA_EN_SIESA", 100, 1000)])).toMatchObject({
      observacion: "PARCIAL",
      bajaObservada: 40,
      diferencia: -60,
    });
  });

  it("SIN_BAJA: el saldo no se movió", () => {
    expect(abierta(1000, [app("MARCADA_EN_SIESA", 100, 1000)])).toMatchObject({
      observacion: "SIN_BAJA",
      bajaObservada: 0,
    });
  });

  it("SALDO_SUBIO: el saldo aumentó desde la marca", () => {
    expect(abierta(1100, [app("MARCADA_EN_SIESA", 100, 1000)])).toMatchObject({
      observacion: "SALDO_SUBIO",
      bajaObservada: -100,
    });
  });

  it("BAJA_MAYOR: bajó más de lo marcado (puede haber otros pagos)", () => {
    expect(abierta(700, [app("MARCADA_EN_SIESA", 100, 1000)])).toMatchObject({
      observacion: "BAJA_MAYOR",
      bajaObservada: 300,
      diferencia: 200,
    });
  });

  it("varias marcadas de la misma factura se miden juntas desde la base más antigua", () => {
    // A (100) se marcó con saldo 1000; hubo sincronización (saldo 900) y luego B (50) con base 900.
    const apps = [app("MARCADA_EN_SIESA", 100, 1000), app("MARCADA_EN_SIESA", 50, 900)];
    expect(abierta(850, apps)).toMatchObject({ observacion: "COINCIDE", bajaEsperada: 150 });
    expect(abierta(900, apps)).toMatchObject({ observacion: "PARCIAL", bajaObservada: 100 });
  });

  it("solo cuentan las marcadas: las listas o reflejadas no entran en la comparación", () => {
    const apps = [
      app("MARCADA_EN_SIESA", 100, 1000),
      app("LISTA_PARA_SIESA", 500),
      app("REFLEJADA", 70, 1100),
    ];
    expect(abierta(900, apps)).toMatchObject({ observacion: "COINCIDE", bajaEsperada: 100 });
  });

  it("una fila que ya no está abierta se explica por su estado en SIESA, no por el saldo", () => {
    const apps = [app("MARCADA_EN_SIESA", 100, 1000)];
    for (const [estadoSiesa, esperado] of [
      ["CANCELADA", "CANCELADA_EN_SIESA"],
      ["SALDO_CERO", "SALDO_CERO"],
      ["FUERA_DEL_FILTRO", "FUERA_DEL_FILTRO"],
      ["NO_ENCONTRADA", "NO_ENCONTRADA"],
    ] as const) {
      expect(observarReflejo({ estadoSiesa, saldoSiesaActual: 0, aplicaciones: apps })).toEqual({
        observacion: esperado,
        bajaObservada: null,
        bajaEsperada: 100,
        diferencia: null,
      });
    }
  });

  it("sin saldo base no inventa una baja", () => {
    expect(abierta(900, [app("MARCADA_EN_SIESA", 100, null)])).toEqual({
      observacion: "SIN_BAJA",
      bajaObservada: null,
      bajaEsperada: 100,
      diferencia: null,
    });
  });

  it("compara en centavos", () => {
    expect(abierta(999.9, [app("MARCADA_EN_SIESA", 0.1, 1000)])?.observacion).toBe("COINCIDE");
  });
});

describe("reflejoConfirmado", () => {
  const enviada = (valorAplicado: number, saldoSiesaAlMarcar: number) => ({
    estado: "MARCADA_EN_SIESA",
    valorAplicado,
    saldoSiesaAlMarcar,
  });
  const confirma = (estadoSiesa: string, saldo: number, ...apps: ReturnType<typeof enviada>[]) =>
    reflejoConfirmado({ estadoSiesa, saldoSiesaActual: saldo, aplicaciones: apps });

  it("pago parcial: solo si el saldo bajó exactamente lo enviado", () => {
    expect(confirma("ABIERTA", 600, enviada(400, 1000))).toBe(true);
    expect(confirma("ABIERTA", 1000, enviada(400, 1000))).toBe(false); // aún no se importó
    expect(confirma("ABIERTA", 800, enviada(400, 1000))).toBe(false);
    expect(confirma("ABIERTA", 500, enviada(400, 1000))).toBe(false);
  });

  it("factura saldada: solo si lo enviado era todo su saldo", () => {
    expect(confirma("SALDO_CERO", 0, enviada(1000, 1000))).toBe(true);
    expect(confirma("CANCELADA", 0, enviada(600, 1000), enviada(400, 1000))).toBe(true);
    expect(confirma("CANCELADA", 0, enviada(400, 1000))).toBe(false);
    expect(confirma("NO_ENCONTRADA", 0, enviada(1000, 1000))).toBe(false);
  });

  it("sin pagos enviados no confirma nada", () => {
    expect(confirma("ABIERTA", 600)).toBe(false);
  });
});
