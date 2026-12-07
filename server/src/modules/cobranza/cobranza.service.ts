import { prisma } from "../../config/prisma";
import { construirSnapshotsCartera, diaDeCorte } from "../../lib/cobranza";
import { resolverCiaSiesa } from "../../lib/siesa-tenant";
import { leerSaldosAbiertosSiesa } from "../integraciones-siesa/siesa-financiero.service";

/**
 * Toma la foto de cartera del tenant (solo lectura de Siesa). Idempotente por
 * (tenant, día, cliente): si se re-ejecuta el mismo día reemplaza esa foto en
 * una sola transacción, así nunca queda una foto a medias ni duplicada.
 * Devuelve null si el tenant no tiene compañía Siesa configurada.
 */
export async function tomarSnapshotCarteraTenant(
  tenantId: string,
  ahora: Date = new Date(),
): Promise<{ fecha: Date; clientes: number } | null> {
  const ciaId = await resolverCiaSiesa(tenantId);
  if (ciaId == null) return null;

  const saldos = await leerSaldosAbiertosSiesa(ciaId);
  const filas = construirSnapshotsCartera(saldos, ahora);
  const fecha = diaDeCorte(ahora);

  await prisma.$transaction(async (tx) => {
    await tx.carteraSnapshot.deleteMany({ where: { tenantId, fecha } });
    if (filas.length > 0) {
      await tx.carteraSnapshot.createMany({
        data: filas.map((f) => ({ tenantId, fecha, ...f })),
      });
    }
  });
  return { fecha, clientes: filas.length };
}

/** Un ciclo para todos los tenants con Siesa; un tenant que falla no frena a los demás. */
export async function ejecutarCicloSnapshotCartera(): Promise<{
  tenants: number;
  conError: number;
}> {
  const tenants = await prisma.tenant.findMany({
    where: { siesaCiaId: { not: null }, activo: true },
    select: { id: true },
  });
  let conError = 0;
  for (const t of tenants) {
    try {
      await tomarSnapshotCarteraTenant(t.id);
    } catch (error) {
      conError += 1;
      console.error(`[cobranza-snapshot] Error en el tenant ${t.id}:`, error);
    }
  }
  if (tenants.length > 0 && conError === tenants.length) {
    throw new Error("El snapshot de cartera falló en todos los tenants.");
  }
  return { tenants: tenants.length, conError };
}
