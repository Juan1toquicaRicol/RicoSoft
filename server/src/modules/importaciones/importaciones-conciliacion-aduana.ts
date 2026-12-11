import { prisma } from "../../config/prisma";
import { ETIQUETA_HITO } from "../../domain/importaciones/hitos-lote";
import { ORIGEN_HITO_IA } from "./importaciones-hito-transito-ia";
import { retirarHito } from "./importaciones-hitos";

/**
 * Mantiene coherente lo que el sistema registró solo, a partir del levante:
 *  - con fecha de levante, el expediente está "Levantado" (no "En trámite");
 *  - un "En tránsito hacia Ricol" leído por IA con fecha anterior al levante es imposible y se
 *    retira. Los hitos registrados por una persona nunca se tocan.
 * Idempotente: sobre datos coherentes no escribe nada.
 */
export async function conciliarAduana(tenantId: string, ordenId: string): Promise<number> {
  const lotes = await prisma.loteImportacion.findMany({
    where: { tenantId, ordenCompraId: ordenId, expediente: { fechaLevante: { not: null } } },
    select: {
      id: true,
      blAwb: true,
      expediente: { select: { id: true, estado: true, fechaLevante: true } },
      hitos: { select: { id: true, tipo: true, fecha: true, origen: true } },
    },
  });

  let cambios = 0;
  for (const lote of lotes) {
    const expediente = lote.expediente;
    const levante = expediente?.fechaLevante;
    if (!expediente || !levante) continue;
    const dia = (f: Date) => f.toISOString().slice(0, 10);
    const historial = (accion: string, detalle: string) =>
      prisma.importacionHistorial.create({
        data: {
          ordenCompraId: ordenId,
          actor: "Sistema",
          accion,
          detalle: `Lote ${lote.blAwb}: ${detalle}`,
          origen: "Sistema",
          etapa: "Aduana",
        },
      });

    if (expediente.estado === "En trámite") {
      await prisma.$transaction([
        prisma.expedienteAduanero.updateMany({
          where: { id: expediente.id, tenantId, estado: "En trámite" },
          data: { estado: "Levantado" },
        }),
        historial("Expediente aduanero marcado como Levantado", `levante del ${dia(levante)}.`),
      ]);
      cambios += 1;
    }

    const imposibles = lote.hitos.filter(
      (h) => h.tipo === "TRANSITO_HACIA_PLANTA" && h.origen === ORIGEN_HITO_IA && h.fecha < levante,
    );
    for (const h of imposibles) {
      const retirado = await prisma.$transaction((tx) =>
        retirarHito(tx, {
          tenantId,
          lote: { id: lote.id, ordenCompraId: ordenId, blAwb: lote.blAwb },
          hito: { id: h.id, tipo: "TRANSITO_HACIA_PLANTA" },
          soloOrigen: ORIGEN_HITO_IA,
          historial: {
            actor: "Sistema",
            accion: `Hito retirado: ${ETIQUETA_HITO.TRANSITO_HACIA_PLANTA}`,
            detalle: `Lote ${lote.blAwb}: tenía fecha ${dia(h.fecha)}, anterior al levante del ${dia(levante)}.`,
            origen: "Sistema",
            etapa: "Aduana",
          },
        }),
      );
      if (retirado) cambios += 1;
    }
  }
  return cambios;
}
