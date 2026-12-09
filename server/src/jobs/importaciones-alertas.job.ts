import { schedule, type ScheduledTask } from "node-cron";
import { ejecutarRegistrado, quitarScheduler, registrarScheduler } from "../lib/job-registry";
import { ejecutarCicloAlertasImportaciones } from "../modules/importaciones/importaciones-alertas";

/** Una vez al día, 7:00 a.m. Apagado salvo que se habilite explícitamente. */
const CRON_DEFAULT = "0 7 * * *";

export function leerConfigSchedulerAlertasImportaciones() {
  return {
    habilitado: process.env.IMPORTACIONES_ALERTAS_ENABLED === "true",
    expresionCron: process.env.IMPORTACIONES_ALERTAS_CRON || CRON_DEFAULT,
  };
}

let tareaProgramada: ScheduledTask | null = null;

export function iniciarSchedulerAlertasImportaciones(): ScheduledTask | null {
  const config = leerConfigSchedulerAlertasImportaciones();
  if (!config.habilitado) {
    console.log(
      "[importaciones-alertas] Scheduler deshabilitado (IMPORTACIONES_ALERTAS_ENABLED distinto de 'true').",
    );
    return null;
  }
  if (tareaProgramada) return tareaProgramada;
  tareaProgramada = schedule(
    config.expresionCron,
    () => {
      ejecutarRegistrado("importaciones-alertas", () => ejecutarCicloAlertasImportaciones()).catch(
        (error) => console.error("[importaciones-alertas] Error inesperado en el ciclo:", error),
      );
    },
    { noOverlap: true, name: "importaciones-alertas" },
  );
  registrarScheduler("importaciones-alertas", config.expresionCron, tareaProgramada);
  console.log(
    `[importaciones-alertas] Scheduler iniciado (expresión cron: "${config.expresionCron}").`,
  );
  return tareaProgramada;
}

export function detenerSchedulerAlertasImportaciones(): void {
  tareaProgramada?.stop();
  tareaProgramada = null;
  quitarScheduler("importaciones-alertas");
}
