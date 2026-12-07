import { schedule, type ScheduledTask } from "node-cron";
import { ejecutarRegistrado, quitarScheduler, registrarScheduler } from "../lib/job-registry";
import { ejecutarCicloSincronizacionDespachos } from "../modules/despachos/despachos-sincronizacion.service";

/**
 * Scheduler in-process (mismo patrón que servicios-renovacion.job.ts): solo
 * orquesta CUÁNDO corre el ciclo; la lógica vive en
 * despachos-sincronizacion.service.ts. Por defecto cada minuto (decisión del
 * responsable: lo más rápido posible); `noOverlap` evita ciclos encimados.
 */
const CRON_DEFAULT = "* * * * *";

export function leerConfigSchedulerDespachosSync() {
  return {
    habilitado: process.env.DESPACHOS_SYNC_ENABLED === "true",
    expresionCron: process.env.DESPACHOS_SYNC_CRON || CRON_DEFAULT,
  };
}

let tareaProgramada: ScheduledTask | null = null;

export function iniciarSchedulerDespachosSync(): ScheduledTask | null {
  const config = leerConfigSchedulerDespachosSync();
  if (!config.habilitado) {
    console.log(
      "[despachos-sync] Scheduler deshabilitado (DESPACHOS_SYNC_ENABLED distinto de 'true').",
    );
    return null;
  }
  if (tareaProgramada) return tareaProgramada;
  tareaProgramada = schedule(
    config.expresionCron,
    () => {
      ejecutarRegistrado("despachos-sync", () => ejecutarCicloSincronizacionDespachos()).catch(
        (error) => {
          console.error("[despachos-sync] Error inesperado en el ciclo:", error);
        },
      );
    },
    { noOverlap: true, name: "despachos-sync" },
  );
  registrarScheduler("despachos-sync", config.expresionCron, tareaProgramada);
  console.log(`[despachos-sync] Scheduler iniciado (expresión cron: "${config.expresionCron}").`);
  return tareaProgramada;
}

export function detenerSchedulerDespachosSync(): void {
  tareaProgramada?.stop();
  tareaProgramada = null;
  quitarScheduler("despachos-sync");
}
