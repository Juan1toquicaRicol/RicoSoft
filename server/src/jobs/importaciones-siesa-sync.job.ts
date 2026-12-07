import { schedule, type ScheduledTask } from "node-cron";
import { ejecutarRegistrado, quitarScheduler, registrarScheduler } from "../lib/job-registry";
import { ejecutarCicloImportacionesSiesa } from "../modules/importaciones/importaciones-siesa-sync.service";

/** Cada 6 horas por defecto; `noOverlap` evita ciclos encimados. Apagado salvo que se habilite. */
const CRON_DEFAULT = "0 */6 * * *";

export function leerConfigSchedulerImportacionesSiesa() {
  return {
    habilitado: process.env.IMPORTACIONES_SIESA_SYNC_ENABLED === "true",
    expresionCron: process.env.IMPORTACIONES_SIESA_SYNC_CRON || CRON_DEFAULT,
  };
}

let tareaProgramada: ScheduledTask | null = null;

export function iniciarSchedulerImportacionesSiesa(): ScheduledTask | null {
  const config = leerConfigSchedulerImportacionesSiesa();
  if (!config.habilitado) {
    console.log(
      "[importaciones-siesa-sync] Scheduler deshabilitado (IMPORTACIONES_SIESA_SYNC_ENABLED distinto de 'true').",
    );
    return null;
  }
  if (tareaProgramada) return tareaProgramada;
  tareaProgramada = schedule(
    config.expresionCron,
    () => {
      ejecutarRegistrado("importaciones-siesa-sync", () => ejecutarCicloImportacionesSiesa()).catch(
        (error) => {
          console.error("[importaciones-siesa-sync] Error inesperado en el ciclo:", error);
        },
      );
    },
    { noOverlap: true, name: "importaciones-siesa-sync" },
  );
  registrarScheduler("importaciones-siesa-sync", config.expresionCron, tareaProgramada);
  console.log(
    `[importaciones-siesa-sync] Scheduler iniciado (expresión cron: "${config.expresionCron}").`,
  );
  return tareaProgramada;
}

export function detenerSchedulerImportacionesSiesa(): void {
  tareaProgramada?.stop();
  tareaProgramada = null;
  quitarScheduler("importaciones-siesa-sync");
}
