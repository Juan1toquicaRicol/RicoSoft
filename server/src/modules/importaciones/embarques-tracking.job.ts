import { schedule, type ScheduledTask } from "node-cron";
import { ejecutarRegistrado, quitarScheduler, registrarScheduler } from "../../lib/job-registry";
import { prisma } from "../../config/prisma";
import { getTenantPrisma } from "../../lib/tenant-prisma";
import { resolverDestinatarios } from "../../lib/motor-destinatarios";
import { crearNotificacion } from "../../lib/notificaciones";
import { crearItemDeTrabajo } from "../../lib/inbox";
import { PERMISOS_SISTEMA } from "../../lib/permissions";
import { leerConfigTrackingMaritimo } from "../../integrations/maritime-tracking/config";
import { MockMaritimeTrackingProvider } from "../../integrations/maritime-tracking/mock-maritime-tracking-provider";
import { VesselFinderMaritimeTrackingProvider } from "../../integrations/maritime-tracking/vesselfinder-maritime-tracking-provider";
import type { MaritimeTrackingProvider } from "../../integrations/maritime-tracking/maritime-tracking-provider";
import { aplicarNovedadAutomatica } from "./importaciones-novedades-automaticas";

/**
 * Tracking Marítimo V1 — job de sincronización periódica (§8 de la
 * especificación). Separado de cualquier acción humana a propósito, mismo
 * principio que la Bandeja Inteligente: la automatización LEE/INTERPRETA/
 * PROPONE (posición, ETA, eventos, alertas), nunca decide nada financiero ni
 * crítico — jamás toca valor de la compra, FOB, proveedor, condiciones
 * comerciales, aprobación, contabilidad ni Siesa (§9).
 *
 * Solo sincroniza lotes "en camino" (En tránsito/En puerto/En inspección) —
 * uno ya nacionalizado o liberado no necesita tracking marítimo. Un error en
 * un lote concreto se guarda en `ultimoErrorTracking` y ese lote pasa a
 * estadoTracking "ERROR"; nunca detiene el resto de la corrida.
 */

const LIMITE_LOTES_POR_CORRIDA = 20;
export const ESTADOS_LOTE_EN_CAMINO = ["En tránsito", "En puerto", "En inspección"];
const EVENTO_ALERTA_EMBARQUE = "IMPORTACION_EMBARQUE_ALERTA";

/** vesselfinder solo si hay proveedor configurado Y clave; en cualquier otro caso, el simulado (bloqueado salvo opt-in). */
function crearProveedorConfigurado(): MaritimeTrackingProvider {
  const clave = process.env.VESSELFINDER_API_KEY?.trim();
  if (leerConfigTrackingMaritimo().proveedor === "vesselfinder" && clave) {
    return new VesselFinderMaritimeTrackingProvider(clave);
  }
  return new MockMaritimeTrackingProvider();
}

let provider: MaritimeTrackingProvider = crearProveedorConfigurado();

/** Solo para tests. */
export function _establecerProviderParaTests(p: MaritimeTrackingProvider): void {
  provider = p;
}

/** El adapter simulado inventa posición/ETA/eventos: sin opt-in explícito
 * (TRACKING_MARITIMO_PERMITIR_SIMULADO=true) no se permite sincronizar, ni
 * periódica ni manualmente, para que nunca se registren como reales. */
export class TrackingSimuladoNoPermitidoError extends Error {
  constructor() {
    super(
      "El proveedor de tracking marítimo activo es simulado (mock) y no está permitido sincronizar embarques con datos simulados. Configure un proveedor real o habilite TRACKING_MARITIMO_PERMITIR_SIMULADO solo para pruebas.",
    );
    this.name = "TrackingSimuladoNoPermitidoError";
  }
}

export function trackingSimuladoBloqueado(): boolean {
  return provider.nombre === "mock" && !leerConfigTrackingMaritimo().permitirSimulado;
}

/** Marca de todo lo que produzca el proveedor simulado (solo alcanzable con
 * TRACKING_MARITIMO_PERMITIR_SIMULADO=true, ver trackingSimuladoBloqueado): una
 * novedad, un historial o una notificación derivados de datos inventados nunca
 * deben leerse como hechos reales. */
export const ETIQUETA_SIMULADO = "[SIMULADO]";

function etiquetarSiSimulado(texto: string): string {
  return provider.nombre === "mock" ? `${ETIQUETA_SIMULADO} ${texto}` : texto;
}

function diferenciaEnDias(a: Date, b: Date): number {
  return Math.round((a.getTime() - b.getTime()) / (24 * 60 * 60 * 1000));
}

/** Notificación + Inbox de una alerta operativa de un lote — nunca falla la
 * corrida (mismo principio que crearNotificacion/crearItemDeTrabajo). El
 * `asignadoPermiso` garantiza que llegue a alguien aunque el tenant no haya
 * configurado todavía una ReglaDestinatarios para este evento. */
async function notificarAlertaEmbarque(
  tenantId: string,
  loteId: string,
  ordenCompraId: string,
  tituloOriginal: string,
  mensajeOriginal: string,
): Promise<void> {
  const titulo = etiquetarSiSimulado(tituloOriginal);
  const mensaje = etiquetarSiSimulado(mensajeOriginal);
  const tenantPrisma = getTenantPrisma(tenantId);
  await crearItemDeTrabajo(tenantPrisma, {
    tenantId,
    tipo: EVENTO_ALERTA_EMBARQUE,
    categoria: "ALERTA",
    sourceModule: "importaciones-tracking",
    sourceEntityTipo: "LoteImportacion",
    sourceEntityId: loteId,
    titulo,
    descripcion: mensaje,
    prioridad: "MEDIA",
    asignadoPermiso: PERMISOS_SISTEMA.IMPORTACIONES_GESTIONAR_TRANSITO,
    enlace: `/importaciones/${ordenCompraId}`,
  });

  const destinatarios = await resolverDestinatarios(
    tenantPrisma,
    tenantId,
    EVENTO_ALERTA_EMBARQUE,
    {
      responsableId: null,
    },
  );
  for (const usuarioId of destinatarios) {
    await crearNotificacion({
      tenantId,
      usuarioId,
      tipo: EVENTO_ALERTA_EMBARQUE,
      titulo,
      mensaje,
      enlace: `/importaciones/${ordenCompraId}`,
      entidadTipo: "LoteImportacion",
      entidadId: loteId,
    });
  }
}

async function registrarHistorial(
  tenantId: string,
  ordenCompraId: string,
  accion: string,
  detalle: string,
): Promise<void> {
  await prisma.importacionHistorial.create({
    data: {
      ordenCompraId,
      actor: "Sistema",
      accion: etiquetarSiSimulado(accion),
      detalle: etiquetarSiSimulado(detalle),
      origen: "Sistema",
      responsable: "Tracking Marítimo",
      etapa: "Tránsito",
    },
  });
  void tenantId;
}

/** Crea, reabre o resuelve la novedad automática de una regla de tracking —
 * misma lógica compartida que el motor de seguimiento (idempotente, tolera
 * concurrencia y novedades ya resueltas; ver
 * importaciones-novedades-automaticas.ts). La novedad nace con origen
 * PorDeterminar: una variación de ETA o la falta de actualización es un dato
 * observado, no la causa; el proveedor de datos (naviera/AIS) NO se asigna
 * como responsable. */
async function sincronizarNovedadAutomatica(
  tenantId: string,
  ordenCompraId: string,
  reglaOrigen: string,
  condicionVigente: boolean,
  datos: { tipo: string; descripcion: string; prioridad?: string },
): Promise<void> {
  await aplicarNovedadAutomatica({
    tenantId,
    ordenCompraId,
    reglaOrigen,
    condicionVigente,
    datos: {
      tipo: datos.tipo,
      descripcion: etiquetarSiSimulado(datos.descripcion),
      prioridad: datos.prioridad || "Media",
    },
  });
}

async function sincronizarBuqueDelLote(lote: {
  id: string;
  tenantId: string;
  ordenCompraId: string;
  buqueNombre: string | null;
  buqueImo: string | null;
  buqueMmsi: string | null;
  fechaLlegadaEstimada: Date | null;
  ultimaSincronizacionTracking: Date | null;
}): Promise<void> {
  if (!lote.buqueImo && !lote.buqueMmsi && !lote.buqueNombre) return;

  try {
    const info = await provider.buscarBuque({
      imo: lote.buqueImo,
      mmsi: lote.buqueMmsi,
      nombre: lote.buqueNombre,
    });

    if (!info) {
      await prisma.loteImportacion.update({
        where: { id: lote.id },
        data: {
          estadoTracking: "SIN_DATOS",
          proveedorTracking: provider.nombre,
          // Sin datos NO es una sincronización exitosa: no se renueva la
          // fecha (solo se inicia el reloj la primera vez), para que la
          // alerta "sin actualización" pueda dispararse tras N días.
          ultimaSincronizacionTracking: lote.ultimaSincronizacionTracking ?? new Date(),
          ultimoErrorTracking: null,
        },
      });
      return;
    }

    const etaAnterior = lote.fechaLlegadaEstimada;
    await prisma.loteImportacion.update({
      where: { id: lote.id },
      data: {
        ultimaPosicionLat: info.latitud,
        ultimaPosicionLon: info.longitud,
        ultimaPosicionFecha: info.ultimaActualizacion,
        velocidadNudos: info.velocidadNudos,
        rumboGrados: info.rumboGrados,
        etaTrackingActual: info.etaEstimada,
        estadoTracking: "ACTIVO",
        proveedorTracking: provider.nombre,
        ultimaSincronizacionTracking: new Date(),
        ultimoErrorTracking: null,
      },
    });

    if (etaAnterior && info.etaEstimada) {
      const config = leerConfigTrackingMaritimo();
      const variacionDias = diferenciaEnDias(info.etaEstimada, etaAnterior);
      const hayRetraso = variacionDias >= config.umbralVariacionEtaDias;

      await sincronizarNovedadAutomatica(
        lote.tenantId,
        lote.ordenCompraId,
        `embarque:${lote.id}:eta-variacion`,
        hayRetraso,
        {
          tipo: "Retraso",
          descripcion: `El tracking marítimo estima una variación de ${variacionDias} día(s) frente al ETA informado por el proveedor (lote ${lote.id.slice(0, 8)}).`,
          prioridad: variacionDias >= config.umbralVariacionEtaDias * 3 ? "Alta" : "Media",
        },
      );

      if (hayRetraso) {
        await registrarHistorial(
          lote.tenantId,
          lote.ordenCompraId,
          "ETA actualizada por tracking",
          `ETA proveedor ${etaAnterior.toISOString().slice(0, 10)} → ETA tracking ${info.etaEstimada.toISOString().slice(0, 10)} (variación de ${variacionDias} día(s)).`,
        );
        await notificarAlertaEmbarque(
          lote.tenantId,
          lote.id,
          lote.ordenCompraId,
          "Variación de ETA detectada",
          `El embarque presenta una variación de ETA de ${variacionDias} día(s) frente a lo informado por el proveedor.`,
        );
      }
    }
  } catch (error) {
    await prisma.loteImportacion.update({
      where: { id: lote.id },
      data: {
        estadoTracking: "ERROR",
        ultimoErrorTracking: error instanceof Error ? error.message : "Error desconocido.",
      },
    });
  }
}

async function sincronizarContenedoresDelLote(lote: {
  id: string;
  tenantId: string;
  ordenCompraId: string;
  blAwb: string;
  booking: string | null;
  naviera: string | null;
}): Promise<void> {
  const contenedores = await prisma.contenedorLote.findMany({ where: { loteId: lote.id } });

  for (const contenedor of contenedores) {
    try {
      const info = await provider.buscarContenedor({
        numero: contenedor.numero,
        blAwb: lote.blAwb,
        booking: lote.booking,
        naviera: lote.naviera,
      });
      if (!info || info.eventos.length === 0) continue;

      const eventosOrdenados = [...info.eventos].sort(
        (a, b) => a.fecha.getTime() - b.fecha.getTime(),
      );
      const ultimo = eventosOrdenados[eventosOrdenados.length - 1];
      const eraNuevoEvento = contenedor.ultimoEvento !== ultimo.tipo;

      await prisma.contenedorLote.update({
        where: { id: contenedor.id },
        data: {
          ultimoEvento: ultimo.tipo,
          ultimoEventoFecha: ultimo.fecha,
          eventosJson: JSON.stringify(eventosOrdenados),
        },
      });

      if (eraNuevoEvento && (ultimo.tipo === "DEPARTED" || ultimo.tipo === "ARRIVED_PORT")) {
        const esZarpe = ultimo.tipo === "DEPARTED";
        await registrarHistorial(
          lote.tenantId,
          lote.ordenCompraId,
          esZarpe ? "Buque zarpó" : "Buque arribó a puerto",
          `Contenedor ${contenedor.numero}: ${ultimo.tipo}.`,
        );
        await notificarAlertaEmbarque(
          lote.tenantId,
          lote.id,
          lote.ordenCompraId,
          esZarpe ? "El embarque zarpó" : "El embarque arribó a puerto",
          `Contenedor ${contenedor.numero} — evento ${ultimo.tipo} confirmado por la naviera.`,
        );
      }
    } catch {
      // Un contenedor sin datos disponibles no es un error de la corrida —
      // el próximo ciclo lo vuelve a intentar.
      continue;
    }
  }
}

async function verificarAusenciaDeActualizacion(lote: {
  id: string;
  tenantId: string;
  ordenCompraId: string;
  estadoTracking: string;
  ultimaSincronizacionTracking: Date | null;
  buqueImo: string | null;
  buqueMmsi: string | null;
}): Promise<void> {
  const tieneIdentificadorTracking = !!(lote.buqueImo || lote.buqueMmsi);
  if (!tieneIdentificadorTracking) return;

  const config = leerConfigTrackingMaritimo();
  const limite = Date.now() - config.diasSinActualizacionAlerta * 24 * 60 * 60 * 1000;
  const sinActualizar =
    lote.estadoTracking !== "PENDIENTE" &&
    (!lote.ultimaSincronizacionTracking || lote.ultimaSincronizacionTracking.getTime() < limite);

  await sincronizarNovedadAutomatica(
    lote.tenantId,
    lote.ordenCompraId,
    `embarque:${lote.id}:sin-actualizacion`,
    sinActualizar,
    {
      tipo: "ProblemaTransporte",
      descripcion: `El tracking marítimo no logra actualizar este embarque desde hace más de ${config.diasSinActualizacionAlerta} día(s).`,
      prioridad: "Media",
    },
  );
}

/** Sincroniza UN lote concreto — usado tanto por el job periódico como por
 * el disparo manual ("Sincronizar ahora" en la UI, sincronizarTrackingLote
 * en importaciones.controller.ts). No revisa `config.habilitado`: ese flag
 * solo apaga el CICLO PERIÓDICO, nunca una acción puntual que el usuario
 * pidió explícitamente. */
export async function sincronizarUnLote(loteId: string): Promise<void> {
  if (trackingSimuladoBloqueado()) throw new TrackingSimuladoNoPermitidoError();
  const lote = await prisma.loteImportacion.findUnique({ where: { id: loteId } });
  if (!lote) return;

  await sincronizarBuqueDelLote(lote);
  await sincronizarContenedoresDelLote(lote);
  const loteActualizado = await prisma.loteImportacion.findUnique({ where: { id: loteId } });
  if (loteActualizado) await verificarAusenciaDeActualizacion(loteActualizado);
}

export async function ejecutarCicloSincronizacionEmbarques(): Promise<void> {
  const config = leerConfigTrackingMaritimo();
  if (!config.habilitado) return;
  if (trackingSimuladoBloqueado()) {
    console.warn(
      "[tracking-maritimo] Ciclo omitido: el proveedor activo es simulado (mock) y TRACKING_MARITIMO_PERMITIR_SIMULADO no está habilitado.",
    );
    return;
  }

  const lotes = await prisma.loteImportacion.findMany({
    where: {
      estado: { in: ESTADOS_LOTE_EN_CAMINO },
      OR: [
        { buqueImo: { not: null } },
        { buqueMmsi: { not: null } },
        { contenedores: { some: {} } },
      ],
    },
    take: LIMITE_LOTES_POR_CORRIDA,
    orderBy: { ultimaSincronizacionTracking: "asc" },
  });

  for (const lote of lotes) {
    await sincronizarUnLote(lote.id);
  }
}

let tareaProgramada: ScheduledTask | null = null;

export function iniciarSchedulerTrackingEmbarques(): ScheduledTask | null {
  const config = leerConfigTrackingMaritimo();
  if (!config.habilitado) {
    console.log(
      "[tracking-maritimo] Scheduler deshabilitado (TRACKING_MARITIMO_SYNC_ENABLED distinto de 'true').",
    );
    return null;
  }
  if (tareaProgramada) return tareaProgramada;

  tareaProgramada = schedule(
    config.cronSincronizacion,
    () => {
      ejecutarRegistrado("tracking-maritimo", () => ejecutarCicloSincronizacionEmbarques()).catch(
        (error) => {
          console.error(
            "[tracking-maritimo] Error inesperado en el ciclo de sincronización:",
            error,
          );
        },
      );
    },
    { noOverlap: true, name: "tracking-maritimo-embarques" },
  );
  registrarScheduler("tracking-maritimo", config.cronSincronizacion, tareaProgramada);
  console.log(
    `[tracking-maritimo] Scheduler iniciado (expresión cron: "${config.cronSincronizacion}").`,
  );
  return tareaProgramada;
}

export function detenerSchedulerTrackingEmbarques(): void {
  if (tareaProgramada) {
    tareaProgramada.stop();
    tareaProgramada = null;
  }
  quitarScheduler("tracking-maritimo");
}
