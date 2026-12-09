import { schedule, type ScheduledTask } from "node-cron";
import { ejecutarRegistrado, quitarScheduler, registrarScheduler } from "../lib/job-registry";
import { revisarCorreosImportaciones } from "../modules/importaciones/importaciones-documentacion-correo";

/** Cada 10 minutos. Apagado salvo que se habilite explícitamente. */
const CRON_DEFAULT = "*/10 * * * *";

export function leerConfigSchedulerCorreosImportaciones() {
  return {
    habilitado: process.env.IMPORTACIONES_CORREOS_SYNC_ENABLED === "true",
    expresionCron: process.env.IMPORTACIONES_CORREOS_SYNC_CRON || CRON_DEFAULT,
  };
}

let tareaProgramada: ScheduledTask | null = null;

export function iniciarSchedulerCorreosImportaciones(): ScheduledTask | null {
  const config = leerConfigSchedulerCorreosImportaciones();
  if (!config.habilitado) {
    console.log(
      "[importaciones-correos] Scheduler deshabilitado (IMPORTACIONES_CORREOS_SYNC_ENABLED distinto de 'true').",
    );
    return null;
  }
  if (tareaProgramada) return tareaProgramada;
  tareaProgramada = schedule(
    config.expresionCron,
    () => {
      ejecutarRegistrado("importaciones-correos", () => revisarCorreosImportaciones()).catch(
        (error) => console.error("[importaciones-correos] Error inesperado en el ciclo:", error),
      );
    },
    { noOverlap: true, name: "importaciones-correos" },
  );
  registrarScheduler("importaciones-correos", config.expresionCron, tareaProgramada);
  console.log(
    `[importaciones-correos] Scheduler iniciado (expresión cron: "${config.expresionCron}").`,
  );
  return tareaProgramada;
}

export function detenerSchedulerCorreosImportaciones(): void {
  tareaProgramada?.stop();
  tareaProgramada = null;
  quitarScheduler("importaciones-correos");
}
