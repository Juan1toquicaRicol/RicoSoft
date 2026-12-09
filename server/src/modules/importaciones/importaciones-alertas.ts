import { prisma } from "../../config/prisma";
import { getTenantPrisma } from "../../lib/tenant-prisma";
import { resolverDestinatarios } from "../../lib/motor-destinatarios";
import { crearNotificacion } from "../../lib/notificaciones";
import {
  obtenerProveedorCorreoSaliente,
  type CorreoSaliente,
  type ProveedorCorreoSaliente,
} from "../../lib/correo-saliente";

/**
 * Alertas automáticas de importaciones (solo lectura sobre los lotes: no cambia
 * estados ni fechas). Reglas acordadas con Ricol:
 *   - ETA_VENCIDA: el lote sigue "en camino" y la fecha oficial de llegada
 *     (fechaLlegadaEstimada) venció hace UMBRAL_DIAS o más.
 *   - ETA_CORRIDA: el tracking marítimo estima la llegada UMBRAL_DIAS o más
 *     días distinta (antes o después) de la fecha oficial.
 * Destinatarios: ReglaDestinatarios del tenant para EVENTO_ALERTA_IMPORTACION
 * (motor de destinatarios), por correo y notificación en la app.
 */

export const EVENTO_ALERTA_IMPORTACION = "IMPORTACION_ALERTA_ETA";
export const UMBRAL_DIAS = 3;
export const ESTADOS_EN_CAMINO = ["En tránsito", "En puerto", "En inspección"];
const DIA_MS = 24 * 60 * 60 * 1000;

export type TipoAlerta = "ETA_VENCIDA" | "ETA_CORRIDA";

export interface LoteParaAlerta {
  id: string;
  blAwb: string;
  estado: string;
  fechaLlegadaEstimada: Date | null;
  fechaLlegadaReal: Date | null;
  etaTrackingActual: Date | null;
}

export interface AlertaLote {
  tipo: TipoAlerta;
  /** Fecha que identifica el "ciclo" de la alerta: si cambia, se vuelve a avisar. */
  claveCiclo: string;
  titulo: string;
  mensaje: string;
}

const dia = (d: Date) => d.toISOString().slice(0, 10);
const inicioDia = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

/** Evaluación pura (sin base de datos): qué alertas corresponden a un lote hoy. */
export function evaluarAlertasLote(lote: LoteParaAlerta, hoy: Date): AlertaLote[] {
  if (!ESTADOS_EN_CAMINO.includes(lote.estado) || lote.fechaLlegadaReal) return [];
  const oficial = lote.fechaLlegadaEstimada;
  if (!oficial) return [];
  const alertas: AlertaLote[] = [];

  const diasVencida = Math.round((inicioDia(hoy) - inicioDia(oficial)) / DIA_MS);
  if (diasVencida >= UMBRAL_DIAS) {
    alertas.push({
      tipo: "ETA_VENCIDA",
      claveCiclo: dia(oficial),
      titulo: `Importación retrasada: BL ${lote.blAwb}`,
      mensaje: `El embarque con BL ${lote.blAwb} debió llegar el ${dia(oficial)} y lleva ${diasVencida} día(s) de retraso (estado: ${lote.estado}).`,
    });
  }

  if (lote.etaTrackingActual) {
    const variacion = Math.round((inicioDia(lote.etaTrackingActual) - inicioDia(oficial)) / DIA_MS);
    if (Math.abs(variacion) >= UMBRAL_DIAS) {
      alertas.push({
        tipo: "ETA_CORRIDA",
        claveCiclo: dia(lote.etaTrackingActual),
        titulo: `ETA ${variacion > 0 ? "retrasada" : "adelantada"}: BL ${lote.blAwb}`,
        mensaje: `El tracking estima la llegada del BL ${lote.blAwb} el ${dia(lote.etaTrackingActual)}, ${Math.abs(variacion)} día(s) ${variacion > 0 ? "después" : "antes"} de la fecha informada (${dia(oficial)}).`,
      });
    }
  }
  return alertas;
}

/** Proveedor de correo simulado: guarda en memoria y no envía nada. Para pruebas y simulacros. */
export class ProveedorCorreoSimulado implements ProveedorCorreoSaliente {
  readonly enviados: CorreoSaliente[] = [];
  async enviar(correo: CorreoSaliente): Promise<void> {
    this.enviados.push(correo);
  }
}

export interface OpcionesCicloAlertas {
  hoy?: Date;
  /** Solo calcula y devuelve lo que se enviaría: no escribe notificaciones ni envía correos. */
  soloSimular?: boolean;
  /** Por defecto, el proveedor global registrado al arrancar (puede ser null = solo app). */
  proveedorCorreo?: ProveedorCorreoSaliente | null;
}

export interface ResultadoCicloAlertas {
  lotesEvaluados: number;
  alertas: Array<{
    tenantId: string;
    loteId: string;
    tipo: TipoAlerta;
    destinatarios: string[];
    nuevaParaUsuarios: string[];
  }>;
  notificaciones: number;
  correos: number;
  fallosCorreo: number;
}

export async function ejecutarCicloAlertasImportaciones(
  opciones: OpcionesCicloAlertas = {},
): Promise<ResultadoCicloAlertas> {
  const hoy = opciones.hoy ?? new Date();
  const proveedor =
    opciones.proveedorCorreo !== undefined
      ? opciones.proveedorCorreo
      : obtenerProveedorCorreoSaliente();
  const resultado: ResultadoCicloAlertas = {
    lotesEvaluados: 0,
    alertas: [],
    notificaciones: 0,
    correos: 0,
    fallosCorreo: 0,
  };

  const lotes = await prisma.loteImportacion.findMany({
    where: { estado: { in: ESTADOS_EN_CAMINO }, fechaLlegadaReal: null },
    select: {
      id: true,
      tenantId: true,
      ordenCompraId: true,
      blAwb: true,
      estado: true,
      fechaLlegadaEstimada: true,
      fechaLlegadaReal: true,
      etaTrackingActual: true,
    },
  });
  resultado.lotesEvaluados = lotes.length;

  const destinatariosPorTenant = new Map<string, string[]>();
  for (const lote of lotes) {
    try {
      const alertas = evaluarAlertasLote(lote, hoy);
      if (alertas.length === 0) continue;

      let destinatarios = destinatariosPorTenant.get(lote.tenantId);
      if (!destinatarios) {
        destinatarios = [
          ...(await resolverDestinatarios(
            getTenantPrisma(lote.tenantId),
            lote.tenantId,
            EVENTO_ALERTA_IMPORTACION,
          )),
        ];
        destinatariosPorTenant.set(lote.tenantId, destinatarios);
      }
      if (destinatarios.length === 0) continue;

      for (const alerta of alertas) {
        const entidadId = `${lote.id}:${alerta.tipo}:${alerta.claveCiclo}`;
        const nuevaParaUsuarios: string[] = [];
        for (const usuarioId of destinatarios) {
          const yaAvisado = await prisma.notificacion.findFirst({
            where: {
              tenantId: lote.tenantId,
              usuarioId,
              tipo: EVENTO_ALERTA_IMPORTACION,
              entidadTipo: "LoteImportacion",
              entidadId,
            },
            select: { id: true },
          });
          if (yaAvisado) continue;
          nuevaParaUsuarios.push(usuarioId);
          if (opciones.soloSimular) continue;

          // Correo primero: si falla no se crea la notificación y el siguiente ciclo reintenta ambos.
          if (proveedor) {
            const usuario = await prisma.user.findFirst({
              where: { id: usuarioId, tenantId: lote.tenantId },
              select: { email: true },
            });
            if (usuario?.email) {
              try {
                await proveedor.enviar({
                  para: usuario.email,
                  asunto: alerta.titulo,
                  texto: alerta.mensaje,
                });
                resultado.correos++;
              } catch (error) {
                resultado.fallosCorreo++;
                console.error(
                  `[importaciones-alertas] No se pudo enviar el correo (lote ${lote.id}, usuario ${usuarioId}):`,
                  error instanceof Error ? error.message : error,
                );
                continue;
              }
            }
          }
          await crearNotificacion({
            tenantId: lote.tenantId,
            usuarioId,
            tipo: EVENTO_ALERTA_IMPORTACION,
            titulo: alerta.titulo,
            mensaje: alerta.mensaje,
            enlace: `/importaciones/${lote.ordenCompraId}`,
            entidadTipo: "LoteImportacion",
            entidadId,
          });
          resultado.notificaciones++;
        }
        resultado.alertas.push({
          tenantId: lote.tenantId,
          loteId: lote.id,
          tipo: alerta.tipo,
          destinatarios,
          nuevaParaUsuarios,
        });
      }
    } catch (error) {
      console.error(`[importaciones-alertas] Error procesando el lote ${lote.id}:`, error);
    }
  }
  return resultado;
}
