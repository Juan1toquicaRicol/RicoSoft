/**
 * Informe SOLO LECTURA: de los hitos "En tránsito hacia Ricol" creados por IA, cuántos siguen
 * igual, cuántos se corrigieron y cuántos se eliminaron (señal de falso positivo).
 * Uso: npx tsx scripts/informe-hitos-ia.ts [tenantId]
 */
import "dotenv/config";
import { prisma } from "../src/config/prisma";
import { ACCION_HITO_TRANSITO_IA } from "../src/modules/importaciones/importaciones-hito-transito-ia";
import {
  fechaDeDetalleAuditoria,
  resumirHitosIa,
  type EntradaHitoIa,
} from "../src/modules/importaciones/importaciones-hito-ia-informe";

(async () => {
  const tenantId = process.argv[2];
  const eventos = await prisma.auditoria.findMany({
    where: { accion: ACCION_HITO_TRANSITO_IA, ...(tenantId ? { tenantId } : {}) },
    select: { tenantId: true, entidadId: true, detalle: true },
  });
  const entradas: EntradaHitoIa[] = [];
  for (const ev of eventos) {
    if (!ev.entidadId) continue;
    const hito = await prisma.loteImportacionHito.findFirst({
      where: { tenantId: ev.tenantId, loteId: ev.entidadId, tipo: "TRANSITO_HACIA_PLANTA" },
      select: { origen: true, fecha: true },
    });
    entradas.push({ fechaAuditada: fechaDeDetalleAuditoria(ev.detalle), hito });
  }
  console.log(JSON.stringify(resumirHitosIa(entradas), null, 2));
  await prisma.$disconnect();
})();
