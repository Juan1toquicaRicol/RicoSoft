import { prisma } from "../../config/prisma";
import {
  crearExtractorIa,
  leerConfigExtractorIa,
} from "../../integrations/document-extraction/ia-config";
import type { ExtractorIa } from "../../integrations/document-extraction/extractor-ia-schema";
import { enriquecerDocumentosConIa } from "./importaciones-ia-enriquecimiento";
import { registrarHitoTransitoDesdeIa } from "./importaciones-hito-transito-ia";

/**
 * Refresco de datos de UNA orden al pulsar "Consultar estado": además de leer los
 * correos, completa lo que los jobs periódicos habrían hecho más tarde.
 *  - IA: lee los PDF de correo de la orden que aún no tienen lectura (si está habilitada).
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

  // --- IA ---
  if (!opciones.puedeIa) {
    resultado.ia.estado = "sin_permiso";
  } else {
    try {
      const config = leerConfigExtractorIa();
      const extractor =
        opciones.extractor === undefined ? crearExtractorIa(config) : opciones.extractor;
      if (extractor) {
        const r = await enriquecerDocumentosConIa(tenantId, ordenId, {
          extractor,
          maxIntentos: config.maxIntentos,
          presupuesto: { restantes: config.maxDocumentosPorCiclo },
        });
        resultado.ia = { estado: "ok", procesados: r.procesados, ok: r.ok, errores: r.errores };
      }
    } catch (error) {
      resultado.ia.estado = "error";
      console.error(
        "[importaciones-refresco] IA:",
        ordenId,
        error instanceof Error ? error.name : "error",
      );
    }
  }

  // --- Hito "En tránsito hacia Ricol" desde lecturas de IA ya guardadas ---
  if (opciones.puedeIa) {
    try {
      await registrarHitoTransitoDesdeIa(tenantId, ordenId);
    } catch (error) {
      console.error(
        "[importaciones-refresco] Hito de tránsito:",
        ordenId,
        error instanceof Error ? error.name : "error",
      );
    }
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
