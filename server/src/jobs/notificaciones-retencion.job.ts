import { schedule, type ScheduledTask } from "node-cron";
import { prisma } from "../config/prisma";
import { ejecutarRegistrado, quitarScheduler, registrarScheduler } from "../lib/job-registry";

/** Limpieza semanal. Por defecto domingos 03:00 (hora del servidor). */
const CRON_DEFAULT = "0 3 * * 0";
const DIAS_DEFAULT = 90;

export function leerConfigRetencionNotificaciones() {
  const dias = Number.parseInt(process.env.NOTIFICACIONES_RETENCION_DIAS ?? "", 10);
  return {
    habilitado: process.env.NOTIFICACIONES_RETENCION_ENABLED === "true",
    expresionCron: process.env.NOTIFICACIONES_RETENCION_CRON || CRON_DEFAULT,
    // Mínimo 30 días: nunca se borran avisos recientes por una mala configuración.
    dias: Number.isFinite(dias) && dias >= 30 ? dias : DIAS_DEFAULT,
  };
}

/**
 * Borra SOLO notificaciones ya leídas y anteriores al plazo. Las no leídas se
 * conservan siempre, y los InboxItem (trabajo) no se tocan. Mantenimiento
 * global: no recibe tenant ni usuario de ningún cliente.
 */
export async function ejecutarRetencionNotificaciones(dias: number, ahora = new Date()) {
  const limite = new Date(ahora.getTime() - dias * 24 * 60 * 60 * 1000);
  const { count } = await prisma.notificacion.deleteMany({
    where: { leida: true, createdAt: { lt: limite } },
  });
  return count;
}

let tareaProgramada: ScheduledTask | null = null;

export function iniciarSchedulerRetencionNotificaciones(): ScheduledTask | null {
  const config = leerConfigRetencionNotificaciones();
  if (!config.habilitado) {
    console.log(
      "[notificaciones-retencion] Scheduler deshabilitado (NOTIFICACIONES_RETENCION_ENABLED distinto de 'true').",
    );
    return null;
  }
  if (tareaProgramada) return tareaProgramada;
  tareaProgramada = schedule(
    config.expresionCron,
    () => {
      ejecutarRegistrado("notificaciones-retencion", async () => {
        const borradas = await ejecutarRetencionNotificaciones(config.dias);
        console.log(`[notificaciones-retencion] ${borradas} notificaciones leídas eliminadas.`);
      }).catch((error) => {
        console.error("[notificaciones-retencion] Error inesperado en el ciclo:", error);
      });
    },
    { noOverlap: true, name: "notificaciones-retencion" },
  );
  registrarScheduler("notificaciones-retencion", config.expresionCron, tareaProgramada);
  console.log(
    `[notificaciones-retencion] Scheduler iniciado (cron "${config.expresionCron}", ${config.dias} días).`,
  );
  return tareaProgramada;
}

export function detenerSchedulerRetencionNotificaciones(): void {
  tareaProgramada?.stop();
  tareaProgramada = null;
  quitarScheduler("notificaciones-retencion");
}
