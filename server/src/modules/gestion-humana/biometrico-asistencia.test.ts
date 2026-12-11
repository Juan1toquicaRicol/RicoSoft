import { describe, expect, it } from "vitest";
import { analizarPersona, detectarTurno, type Marca } from "./biometrico-asistencia";

const entrada = (iso: string): Marca => ({ hora: new Date(`${iso}:00Z`), checkType: 0 });
const salida = (iso: string): Marca => ({ hora: new Date(`${iso}:00Z`), checkType: 3 });
const analizar = (...marcas: Marca[]) => analizarPersona(marcas, "2026-12-01", "2026-12-31");

describe("análisis de asistencia", () => {
  it("entra 10 minutos tarde y sale a su hora: debe 10 minutos", () => {
    const [j] = analizar(entrada("2026-12-01T07:40"), salida("2026-12-01T17:00"));
    expect(j.turno?.nombre).toBe("Oficina 7:30 a 17:00");
    expect(j.llegoTarde).toBe(10);
    expect(j.debe).toBe(10);
    // 9 h 20 min presente menos 1 h de almuerzo.
    expect(j.trabajado).toBe(500);
    expect(j.diagnostico).toContain("Debe 10 min");
  });

  it("el tiempo de más del mismo día compensa", () => {
    const [j] = analizar(entrada("2026-12-01T07:40"), salida("2026-12-01T17:10"));
    expect(j.llegoTarde).toBe(10);
    expect(j.debe).toBe(0);
    expect(j.diagnostico).toContain("Compensó");
  });

  it("salir antes también genera deuda", () => {
    const [j] = analizar(entrada("2026-12-01T06:00"), salida("2026-12-01T13:40"));
    expect(j.salioAntes).toBe(20);
    expect(j.debe).toBe(20);
  });

  it("el turno de noche cruza la medianoche y cuenta en el día que empezó", () => {
    const jornadas = analizar(
      entrada("2026-12-01T22:05"),
      salida("2026-12-02T06:00"),
      entrada("2026-12-02T21:55"),
      salida("2026-12-03T06:00"),
    );
    expect(jornadas.map((j) => j.fecha)).toEqual(["2026-12-01", "2026-12-02"]);
    expect(jornadas[0].debe).toBe(5);
    expect(jornadas[1].debe).toBe(0);
    expect(jornadas[0].trabajado).toBe(415);
  });

  it("distingue el turno de 8 h del de 12 h por la salida", () => {
    const hora = (iso: string) => new Date(`${iso}:00Z`);
    expect(detectarTurno(hora("2026-12-01T05:55"), hora("2026-12-01T14:02")).fin).toBe(14 * 60);
    expect(detectarTurno(hora("2026-12-01T05:55"), hora("2026-12-01T18:02")).fin).toBe(18 * 60);
  });

  it("sin salida no calcula horas ni deuda, y no se une con la entrada del día siguiente", () => {
    const jornadas = analizar(
      entrada("2026-12-01T07:30"),
      entrada("2026-12-02T07:30"),
      salida("2026-12-02T17:00"),
    );
    expect(jornadas).toHaveLength(2);
    expect(jornadas[0]).toMatchObject({ completa: false, debe: 0, trabajado: 0, salida: null });
    expect(jornadas[1].completa).toBe(true);
  });

  it("una salida suelta se reporta como falta de entrada", () => {
    const [j] = analizar(salida("2026-12-01T17:00"));
    expect(j.entrada).toBeNull();
    expect(j.diagnostico).toContain("no marcó entrada");
  });

  it("ignora el doble toque y tolera el botón equivocado al salir", () => {
    const jornadas = analizar(
      entrada("2026-12-01T07:30"),
      entrada("2026-12-01T07:31"),
      entrada("2026-12-01T17:00"),
    );
    expect(jornadas).toHaveLength(1);
    expect(jornadas[0]).toMatchObject({ completa: true, debe: 0 });
  });

  it("las marcas de almuerzo no parten la jornada", () => {
    const jornadas = analizar(
      entrada("2026-12-01T07:30"),
      salida("2026-12-01T12:00"),
      entrada("2026-12-01T13:00"),
      salida("2026-12-01T17:00"),
    );
    expect(jornadas).toHaveLength(1);
    expect(jornadas[0].trabajado).toBe(510);
  });
});
