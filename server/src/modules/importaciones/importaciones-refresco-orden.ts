import { prisma } from "../../config/prisma";
import {
  crearExtractorIa,
  leerConfigExtractorIa,
} from "../../integrations/document-extraction/ia-config";
import type { ExtractorIa } from "../../integrations/document-extraction/extractor-ia-schema";
import { completarOrdenTrasCorreos, type PasosTrasCorreos } from "./importaciones-pasos-correo";

/**
 * Refresco de datos de UNA orden al pulsar "Consultar estado": además de leer los
 * correos, completa lo que los jobs periódicos habrían hecho más tarde.
 *  - Documentos, IA y aduana: ver `completarOrdenTrasCorreos`.
 *  - Tracking marítimo: sincroniza los embarques en camino de la orden (mismo motor y
 *    permiso que "Sincronizar ahora"; nunca crea ni borra embarques).
 * Cada parte falla por separado: un error aquí nunca invalida la respuesta principal.
 */

export type EstadoParteRefresco =
  "ok" | "apagada" | "sin_permiso" | "sin_embarques" | "bloqueada" | "error";

export interface ResultadoRefrescoOrden {
  ia: { estado: EstadoParteRefresco; procesados: number; ok: number; errores: number };
  tracking: {
    estado: EstadoParteRefresco;
    sincronizados: number;
    errores: number;
    /** Embarques cuya fecha estimada de llegada cambió con la sincronización. */
    cambiosEta: number;
  };
}

export interface OpcionesRefrescoOrden {
  /** IMPORTACIONES_CREAR (mismo permiso que adjuntar documentos). */
  puedeIa: boolean;
  /** IMPORTACIONES_GESTIONAR_TRANSITO (mismo permiso que sincronizar tracking). */
  puedeTracking: boolean;
  /** Inyectables para pruebas. */
  extractor?: ExtractorIa | null;
  sincronizarLote?: (loteId: string) => Promise<void>;
  trackingBloqueado?: (error: unknown) => boolean;
}

export async function refrescarDatosOrden(
  tenantId: string,
  ordenId: string,
  opciones: OpcionesRefrescoOrden,
): Promise<ResultadoRefrescoOrden> {
  const resultado: ResultadoRefrescoOrden = {
    ia: { estado: "apagada", procesados: 0, ok: 0, errores: 0 },
    tracking: { estado: "sin_embarques", sincronizados: 0, errores: 0, cambiosEta: 0 },
  };

  // --- Documentos, IA y aduana: la misma secuencia que la tarea automática ---
  let ia: PasosTrasCorreos["ia"] = null;
  if (opciones.puedeIa) {
    try {
      const config = leerConfigExtractorIa();
      const extractor =
        opciones.extractor === undefined ? crearExtractorIa(config) : opciones.extractor;
      if (extractor) {
        ia = {
          extractor,
          maxIntentos: config.maxIntentos,
          presupuesto: { restantes: config.maxDocumentosPorCiclo },
        };
      }
    } catch (error) {
      resultado.ia.estado = "error";
      console.error(
        "[importaciones-refresco] IA:",
        ordenId,
        error instanceof Error ? error.name : "error",
      );
    }
  } else {
    resultado.ia.estado = "sin_permiso";
  }
  const pasos = await completarOrdenTrasCorreos(tenantId, ordenId, {
    ia,
    documentos: opciones.puedeIa,
    transito: opciones.puedeTracking,
  });
  if (pasos.ia) {
    const { procesados, ok, errores } = pasos.ia;
    resultado.ia = { estado: "ok", procesados, ok, errores };
  } else if (pasos.fallidos.includes("ia")) {
    resultado.ia.estado = "error";
  }

  // --- Tracking marítimo ---
  if (!opciones.puedeTracking) {
    resultado.tracking.estado = "sin_permiso";
    return resultado;
  }
  try {
    const job = await import("./embarques-tracking.job");
    const sincronizar = opciones.sincronizarLote ?? job.sincronizarUnLote;
    const esBloqueo =
      opciones.trackingBloqueado ??
      ((e: unknown) => e instanceof job.TrackingSimuladoNoPermitidoError);

    const lotes = await prisma.loteImportacion.findMany({
      where: {
        tenantId,
        ordenCompraId: ordenId,
        estado: { in: job.ESTADOS_LOTE_EN_CAMINO },
        OR: [
          { buqueImo: { not: null } },
          { buqueMmsi: { not: null } },
          { contenedores: { some: {} } },
        ],
      },
      select: { id: true, fechaLlegadaEstimada: true },
      take: 20,
    });
    if (lotes.length > 0) resultado.tracking.estado = "ok";

    for (const lote of lotes) {
      try {
        await sincronizar(lote.id);
        resultado.tracking.sincronizados += 1;
        const despues = await prisma.loteImportacion.findFirst({
          where: { id: lote.id, tenantId },
          select: { fechaLlegadaEstimada: true },
        });
        if (
          despues &&
          despues.fechaLlegadaEstimada?.getTime() !== lote.fechaLlegadaEstimada?.getTime()
        ) {
          resultado.tracking.cambiosEta += 1;
        }
      } catch (error) {
        if (esBloqueo(error)) {
          resultado.tracking.estado = "bloqueada";
          break;
        }
        resultado.tracking.errores += 1;
        console.error(
          "[importaciones-refresco] Tracking:",
          lote.id,
          error instanceof Error ? error.name : "error",
        );
      }
    }
  } catch (error) {
    resultado.tracking.estado = "error";
    console.error(
      "[importaciones-refresco] Tracking:",
      ordenId,
      error instanceof Error ? error.name : "error",
    );
  }
  return resultado;
}
