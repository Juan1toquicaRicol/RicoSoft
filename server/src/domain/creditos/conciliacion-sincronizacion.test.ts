import { describe, it, expect } from "vitest";
import {
  planificarSincronizacion,
  rowIdsAConsultar,
  type CopiaExistente,
  type DatosFacturaCopia,
  type EstadoFilaConocida,
} from "./conciliacion-sincronizacion";

const fecha = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const abierta = (rowId: number, extra: Partial<DatosFacturaCopia> = {}): DatosFacturaCopia => ({
  siesaRowId: rowId,
  terceroRowId: 100,
  terceroNit: "900111222",
  terceroNombre: "CLIENTE UNO SAS",
  tipoDocto: "FVE",
  prefijo: null,
  consecutivo: 5000 + rowId,
  nroCuota: 0,
  fechaDocumento: fecha("2026-10-01"),
  fechaVencimiento: fecha("2026-11-30"),
  monedaDocumento: "COP",
  saldo: 1000,
  ...extra,
});

const existente = (rowId: number, extra: Partial<CopiaExistente> = {}): CopiaExistente => {
  const base = abierta(rowId);
  return {
    id: `id-${rowId}`,
    siesaRowId: rowId,
    terceroRowId: base.terceroRowId,
    terceroNit: base.terceroNit,
    terceroNombre: base.terceroNombre,
    tipoDocto: base.tipoDocto,
    prefijo: base.prefijo,
    consecutivo: base.consecutivo,
    nroCuota: base.nroCuota,
    fechaDocumento: base.fechaDocumento,
    fechaVencimiento: base.fechaVencimiento,
    monedaDocumento: base.monedaDocumento,
    saldoSiesa: base.saldo,
    estadoSiesa: "ABIERTA",
    canceladaEnSiesa: null,
    ...extra,
  };
};

const SIN_EXCLUIDOS = new Set<number>();
const SIN_CONOCIDAS = new Map<number, EstadoFilaConocida>();

describe("planificarSincronizacion — filas abiertas", () => {
  it("crea las filas nuevas y resume filas y saldo", () => {
    const plan = planificarSincronizacion({
      existentes: [],
      abiertas: [abierta(1), abierta(2, { saldo: 250.5 })],
      excluidos: SIN_EXCLUIDOS,
      estadoConocidas: SIN_CONOCIDAS,
    });
    expect(plan.crear.map((f) => f.siesaRowId)).toEqual([1, 2]);
    expect(plan.actualizar).toEqual([]);
    expect(plan.resumen).toMatchObject({ filasAbiertas: 2, saldoTotal: 1250.5, creadas: 2 });
  });

  it("confirma sin cambios una fila idéntica (solo refresca sincronizadoEn)", () => {
    const plan = planificarSincronizacion({
      existentes: [existente(1)],
      abiertas: [abierta(1)],
      excluidos: SIN_EXCLUIDOS,
      estadoConocidas: SIN_CONOCIDAS,
    });
    expect(plan.crear).toEqual([]);
    expect(plan.actualizar).toEqual([]);
    expect(plan.confirmarSinCambios).toEqual(["id-1"]);
    expect(plan.resumen.sinCambios).toBe(1);
  });

  it("actualiza solo lo que cambió: un pago parcial baja el saldo", () => {
    const plan = planificarSincronizacion({
      existentes: [existente(1, { saldoSiesa: 1000 })],
      abiertas: [abierta(1, { saldo: 400 })],
      excluidos: SIN_EXCLUIDOS,
      estadoConocidas: SIN_CONOCIDAS,
    });
    expect(plan.actualizar).toEqual([{ id: "id-1", cambios: { saldoSiesa: 400 } }]);
    expect(plan.resumen.actualizadas).toBe(1);
  });

  it("detecta cambio de vencimiento y de nombre del tercero", () => {
    const plan = planificarSincronizacion({
      existentes: [existente(1)],
      abiertas: [
        abierta(1, { fechaVencimiento: fecha("2026-12-15"), terceroNombre: "CLIENTE UNO S.A.S." }),
      ],
      excluidos: SIN_EXCLUIDOS,
      estadoConocidas: SIN_CONOCIDAS,
    });
    expect(plan.actualizar[0].cambios).toEqual({
      fechaVencimiento: fecha("2026-12-15"),
      terceroNombre: "CLIENTE UNO S.A.S.",
    });
  });

  it("una fila cerrada que reaparece abierta vuelve a ABIERTA y limpia la cancelación", () => {
    const plan = planificarSincronizacion({
      existentes: [
        existente(1, {
          estadoSiesa: "CANCELADA",
          canceladaEnSiesa: fecha("2026-11-01"),
          saldoSiesa: 0,
        }),
      ],
      abiertas: [abierta(1, { saldo: 700 })],
      excluidos: SIN_EXCLUIDOS,
      estadoConocidas: SIN_CONOCIDAS,
    });
    expect(plan.actualizar).toEqual([
      { id: "id-1", cambios: { saldoSiesa: 700, estadoSiesa: "ABIERTA", canceladaEnSiesa: null } },
    ]);
  });

  it("compara el saldo en centavos (sin ruido de punto flotante)", () => {
    const plan = planificarSincronizacion({
      existentes: [existente(1, { saldoSiesa: 0.1 + 0.2 })],
      abiertas: [abierta(1, { saldo: 0.3 })],
      excluidos: SIN_EXCLUIDOS,
      estadoConocidas: SIN_CONOCIDAS,
    });
    expect(plan.actualizar).toEqual([]);
    expect(plan.confirmarSinCambios).toEqual(["id-1"]);
  });

  it("suma el saldo total en centavos exactos", () => {
    const plan = planificarSincronizacion({
      existentes: [],
      abiertas: [abierta(1, { saldo: 0.1 }), abierta(2, { saldo: 0.2 })],
      excluidos: SIN_EXCLUIDOS,
      estadoConocidas: SIN_CONOCIDAS,
    });
    expect(plan.resumen.saldoTotal).toBe(0.3);
  });

  it("ignora saldos <= 0 y no duplica un rowid repetido", () => {
    const plan = planificarSincronizacion({
      existentes: [],
      abiertas: [
        abierta(1),
        abierta(1, { saldo: 5 }),
        abierta(2, { saldo: 0 }),
        abierta(3, { saldo: -10 }),
      ],
      excluidos: SIN_EXCLUIDOS,
      estadoConocidas: SIN_CONOCIDAS,
    });
    expect(plan.crear.map((f) => f.siesaRowId)).toEqual([1]);
    expect(plan.crear[0].saldo).toBe(1000);
  });
});

describe("planificarSincronizacion — terceros excluidos", () => {
  it("nunca crea filas de un tercero excluido", () => {
    const plan = planificarSincronizacion({
      existentes: [],
      abiertas: [abierta(1, { terceroRowId: 777 }), abierta(2, { terceroRowId: 100 })],
      excluidos: new Set([777]),
      estadoConocidas: SIN_CONOCIDAS,
    });
    expect(plan.crear.map((f) => f.siesaRowId)).toEqual([2]);
    expect(plan.resumen.filasAbiertas).toBe(1);
  });

  it("una fila ABIERTA de un tercero excluido después pasa a FUERA_DEL_FILTRO sin consultar SIESA", () => {
    const entrada = {
      existentes: [existente(1, { terceroRowId: 777 })],
      abiertas: [abierta(1, { terceroRowId: 777 })],
      excluidos: new Set([777]),
      estadoConocidas: SIN_CONOCIDAS,
    };
    expect(rowIdsAConsultar(entrada)).toEqual([]);
    const plan = planificarSincronizacion(entrada);
    expect(plan.actualizar).toEqual([
      { id: "id-1", cambios: { estadoSiesa: "FUERA_DEL_FILTRO", canceladaEnSiesa: null } },
    ]);
    expect(plan.resumen.fueraDelFiltro).toBe(1);
  });
});

describe("planificarSincronizacion — filas que dejan de aparecer entre las abiertas", () => {
  const sinAbiertas = (
    conocidas: Map<number, EstadoFilaConocida>,
    extra: Partial<CopiaExistente> = {},
  ) =>
    planificarSincronizacion({
      existentes: [existente(1, extra)],
      abiertas: [],
      excluidos: SIN_EXCLUIDOS,
      estadoConocidas: conocidas,
    });

  it("CANCELADA: la fila existe con fecha de cancelación (factura saldada, no desaparecida)", () => {
    const plan = sinAbiertas(new Map([[1, { canceladaEn: fecha("2026-11-20"), saldo: 0 }]]));
    expect(plan.actualizar).toEqual([
      {
        id: "id-1",
        cambios: { estadoSiesa: "CANCELADA", canceladaEnSiesa: fecha("2026-11-20"), saldoSiesa: 0 },
      },
    ]);
    expect(plan.resumen.canceladas).toBe(1);
  });

  it("SALDO_CERO: existe sin cancelación pero ya no tiene saldo", () => {
    const plan = sinAbiertas(new Map([[1, { canceladaEn: null, saldo: 0 }]]));
    expect(plan.actualizar[0].cambios).toMatchObject({ estadoSiesa: "SALDO_CERO", saldoSiesa: 0 });
    expect(plan.resumen.saldoCero).toBe(1);
  });

  it("FUERA_DEL_FILTRO: existe, abierta y con saldo, pero ya no cumple el criterio", () => {
    const plan = sinAbiertas(new Map([[1, { canceladaEn: null, saldo: 1000 }]]));
    expect(plan.actualizar[0].cambios).toEqual({
      estadoSiesa: "FUERA_DEL_FILTRO",
      canceladaEnSiesa: null,
    });
    expect(plan.resumen.fueraDelFiltro).toBe(1);
  });

  it("NO_ENCONTRADA: la fila ya no existe en SIESA, y se distingue de una cancelada", () => {
    const plan = sinAbiertas(new Map());
    expect(plan.actualizar[0].cambios).toEqual({
      estadoSiesa: "NO_ENCONTRADA",
      canceladaEnSiesa: null,
    });
    expect(plan.resumen.noEncontradas).toBe(1);
    expect(plan.resumen.canceladas).toBe(0);
  });

  it("no vuelve a tocar filas que ya estaban cerradas y siguen sin aparecer", () => {
    const plan = sinAbiertas(new Map(), {
      estadoSiesa: "CANCELADA",
      canceladaEnSiesa: fecha("2026-11-01"),
    });
    expect(plan.actualizar).toEqual([]);
    expect(plan.confirmarSinCambios).toEqual([]);
  });
});

describe("rowIdsAConsultar", () => {
  it("solo pide las ABIERTAS que ya no aparecen y no son de terceros excluidos", () => {
    const ids = rowIdsAConsultar({
      existentes: [
        existente(1), // sigue abierta → no se consulta
        existente(2), // desapareció → se consulta
        existente(3, { estadoSiesa: "CANCELADA" }), // ya cerrada → no se consulta
        existente(4, { terceroRowId: 777 }), // excluida → no se consulta
      ],
      abiertas: [abierta(1)],
      excluidos: new Set([777]),
    });
    expect(ids).toEqual([2]);
  });
});
