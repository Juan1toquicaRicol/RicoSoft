import { describe, expect, it } from "vitest";
import type { Empleado, FaltaStrike, Permiso } from "@/lib/data";
import {
  buscarColaboradores,
  buscarPorColaborador,
  colaboradoresVigentes,
  diasEntreFechas,
  filtrarPorEmpresa,
  resumenGestionHumana,
} from "./gestion-humana-listas";

const emp = (over: Partial<Empleado>): Empleado => ({
  id: "1",
  empresaId: "RC",
  documento: "1020",
  nombres: "José",
  apellidos: "Pérez",
  correo: "jose@ricol.com.co",
  cargo: "Operario",
  area: "Producción",
  fechaContratacion: "2026-01-01",
  salarioActual: 0,
  historicoSalario: [],
  estado: "Activo",
  strikesCount: 0,
  ...over,
});

describe("listas de Gestión Humana", () => {
  it("filtra por empresa; ALL devuelve todo", () => {
    const lista = [emp({ id: "1" }), emp({ id: "2", empresaId: "FL" })];
    expect(filtrarPorEmpresa(lista, "ALL")).toHaveLength(2);
    expect(filtrarPorEmpresa(lista, "FL").map((e) => e.id)).toEqual(["2"]);
  });

  it("busca colaboradores sin tildes ni mayúsculas, por nombre, cédula o cargo", () => {
    const lista = [
      emp({ id: "1" }),
      emp({ id: "2", nombres: "Ana", documento: "999", cargo: "Analista" }),
    ];
    expect(buscarColaboradores(lista, "jose perez").map((e) => e.id)).toEqual(["1"]);
    expect(buscarColaboradores(lista, "999").map((e) => e.id)).toEqual(["2"]);
    expect(buscarColaboradores(lista, "ANALISTA").map((e) => e.id)).toEqual(["2"]);
    expect(buscarColaboradores(lista, "  ")).toHaveLength(2);
  });

  it("busca registros por colaborador y por sus textos propios", () => {
    const lista = [
      { nombreEmpleado: "Ana Ruiz", motivo: "Llegada tarde" },
      { nombreEmpleado: "Luis Gómez", motivo: "Ausencia" },
    ];
    expect(buscarPorColaborador(lista, "gomez")).toHaveLength(1);
    expect(buscarPorColaborador(lista, "tarde", (x) => [x.motivo])).toHaveLength(1);
  });

  it("excluye liquidados de los vigentes", () => {
    const lista = [emp({ id: "1" }), emp({ id: "2", estado: "Liquidado" })];
    expect(colaboradoresVigentes(lista).map((e) => e.id)).toEqual(["1"]);
  });

  it("cuenta días con ambos extremos y rechaza rangos inválidos", () => {
    expect(diasEntreFechas("2026-12-10", "2026-12-10")).toBe(1);
    expect(diasEntreFechas("2026-12-01", "2026-12-10")).toBe(10);
    expect(diasEntreFechas("2026-12-31", "2027-01-01")).toBe(2);
    expect(diasEntreFechas("2026-12-10", "2026-12-01")).toBe(0);
    expect(diasEntreFechas("", "2026-12-01")).toBe(0);
  });

  it("resume activos, liquidados, permisos pendientes y faltas", () => {
    const r = resumenGestionHumana(
      [emp({ id: "1" }), emp({ id: "2", estado: "Liquidado" })],
      [{ estado: "Pendiente" }, { estado: "Aprobado" }] as Permiso[],
      [{}, {}, {}] as FaltaStrike[],
    );
    expect(r).toEqual({ activos: 1, liquidados: 1, permisosPendientes: 1, faltas: 3 });
  });
});
