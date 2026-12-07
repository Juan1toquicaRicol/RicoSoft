import { schedule, type ScheduledTask } from "node-cron";
import { ejecutarRegistrado, quitarScheduler, registrarScheduler } from "../lib/job-registry";
import { ejecutarCicloSnapshotCartera } from "../modules/cobranza/cobranza.service";

/** Foto diaria de cartera. Por defecto 23:30 todos los días (hora del servidor). */
const CRON_DEFAULT = "30 23 * * *";

export function leerConfigSchedulerCobranzaSnapshot() {
  return {
    habilitado: process.env.COBRANZA_SNAPSHOT_ENABLED === "true",
    expresionCron: process.env.COBRANZA_SNAPSHOT_CRON || CRON_DEFAULT,
  };
}

let tareaProgramada: ScheduledTask | null = null;

export function iniciarSchedulerCobranzaSnapshot(): ScheduledTask | null {
  const config = leerConfigSchedulerCobranzaSnapshot();
  if (!config.habilitado) {
    console.log(
      "[cobranza-snapshot] Scheduler deshabilitado (COBRANZA_SNAPSHOT_ENABLED distinto de 'true').",
    );
    return null;
  }
  if (tareaProgramada) return tareaProgramada;
  tareaProgramada = schedule(
    config.expresionCron,
    () => {
      ejecutarRegistrado("cobranza-snapshot", () => ejecutarCicloSnapshotCartera()).catch(
        (error) => {
          console.error("[cobranza-snapshot] Error inesperado en el ciclo:", error);
        },
      );
    },
    { noOverlap: true, name: "cobranza-snapshot" },
  );
  registrarScheduler("cobranza-snapshot", config.expresionCron, tareaProgramada);
  console.log(
    `[cobranza-snapshot] Scheduler iniciado (expresión cron: "${config.expresionCron}").`,
  );
  return tareaProgramada;
}

export function detenerSchedulerCobranzaSnapshot(): void {
  tareaProgramada?.stop();
  tareaProgramada = null;
  quitarScheduler("cobranza-snapshot");
}
