import { describe, it, expect } from "vitest";
import {
  anotarTrackingSimulado,
  componerJobsMonitoreados,
  estadoSincronizacionProveedores,
} from "./jobs-monitoreo";

const jobs = () =>
  componerJobsMonitoreados(
    estadoSincronizacionProveedores({ ultimo: null, ultimoCompletado: null, ultimoFallido: null }),
  );

describe("anotarTrackingSimulado", () => {
  it("proveedor real: no toca nada", () => {
    const base = jobs();
    expect(anotarTrackingSimulado(base, { simulado: false, permitirSimulado: false })).toEqual(
      base,
    );
  });
  it("simulado bloqueado: avisa que no registra datos", () => {
    const t = anotarTrackingSimulado(jobs(), { simulado: true, permitirSimulado: false }).find(
      (j) => j.id === "tracking-maritimo",
    );
    expect(t?.motivo).toContain("bloqueada");
  });
  it("simulado permitido: advierte que se registran datos inventados", () => {
    const t = anotarTrackingSimulado(jobs(), { simulado: true, permitirSimulado: true }).find(
      (j) => j.id === "tracking-maritimo",
    );
    expect(t?.motivo).toContain("ATENCIÓN");
  });
  it("no altera los demás procesos", () => {
    const antes = jobs().filter((j) => j.id !== "tracking-maritimo");
    const despues = anotarTrackingSimulado(jobs(), {
      simulado: true,
      permitirSimulado: true,
    }).filter((j) => j.id !== "tracking-maritimo");
    expect(despues).toEqual(antes);
  });
});
