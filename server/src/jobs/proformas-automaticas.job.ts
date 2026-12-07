import { schedule, type ScheduledTask } from "node-cron";
import { ejecutarRegistrado, quitarScheduler, registrarScheduler } from "../lib/job-registry";
import { ejecutarCicloProformasAutomaticas } from "../modules/comercial/proformas-automaticas.service";

/**
 * Scheduler in-process (mismo patrón que despachos-sync.job.ts): solo orquesta CUÁNDO corre el
 * ciclo; la lógica vive en proformas-automaticas.service.ts. Apagado por defecto.
 */
const CRON_DEFAULT = "*/5 * * * *";

export function leerConfigSchedulerProformasAutomaticas() {
  return {
    habilitado: process.env.PROFORMAS_AUTO_ENABLED === "true",
    expresionCron: process.env.PROFORMAS_AUTO_CRON || CRON_DEFAULT,
  };
}

let tareaProgramada: ScheduledTask | null = null;

export function iniciarSchedulerProformasAutomaticas(): ScheduledTask | null {
  const config = leerConfigSchedulerProformasAutomaticas();
  if (!config.habilitado) {
    console.log(
      "[proformas-auto] Scheduler deshabilitado (PROFORMAS_AUTO_ENABLED distinto de 'true').",
    );
    return null;
  }
  if (tareaProgramada) return tareaProgramada;
  tareaProgramada = schedule(
    config.expresionCron,
    () => {
      ejecutarRegistrado("proformas-automaticas", () => ejecutarCicloProformasAutomaticas()).catch(
        (error) => console.error("[proformas-auto] Error inesperado en el ciclo:", error),
      );
    },
    { noOverlap: true, name: "proformas-automaticas" },
  );
  registrarScheduler("proformas-automaticas", config.expresionCron, tareaProgramada);
  console.log(`[proformas-auto] Scheduler iniciado (expresión cron: "${config.expresionCron}").`);
  return tareaProgramada;
}

export function detenerSchedulerProformasAutomaticas(): void {
  tareaProgramada?.stop();
  tareaProgramada = null;
  quitarScheduler("proformas-automaticas");
}
