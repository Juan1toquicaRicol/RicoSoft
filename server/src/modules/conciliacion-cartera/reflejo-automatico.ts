import type { TenantPrisma } from "../../lib/tenant-prisma";
import { reflejoConfirmado } from "../../domain/creditos/conciliacion-saldo";
import { aNumero } from "./conciliacion-cartera.datos";

export const CONFIRMADO_POR_SINCRONIZACION = "Sincronización automática";

type Tx = Pick<TenantPrisma, "carteraConciliacionAplicacion" | "auditoria">;

/**
 * Pasa a REFLEJADA los pagos enviados que SIESA ya registró, para que dejen de
 * descontar (si no, el pago se restaría dos veces). Se llama dentro de la
 * transacción de la sincronización, con la copia ya actualizada. Devuelve cuántos.
 */
export async function confirmarReflejados(
  tx: Tx,
  tenantId: string,
  usuarioId: string,
): Promise<number> {
  const enviadas = await tx.carteraConciliacionAplicacion.findMany({
    where: { tenantId, estado: "MARCADA_EN_SIESA" },
    select: {
      id: true,
      facturaId: true,
      estado: true,
      valorAplicado: true,
      saldoSiesaAlMarcar: true,
      factura: { select: { saldoSiesa: true, estadoSiesa: true } },
    },
  });

  // Por factura: el saldo de SIESA no permite atribuir la baja a un solo pago.
  const porFactura = new Map<string, typeof enviadas>();
  for (const a of enviadas) {
    porFactura.set(a.facturaId, [...(porFactura.get(a.facturaId) ?? []), a]);
  }

  let confirmadas = 0;
  for (const grupo of porFactura.values()) {
    const { factura } = grupo[0];
    const confirmado = reflejoConfirmado({
      estadoSiesa: factura.estadoSiesa,
      saldoSiesaActual: aNumero(factura.saldoSiesa),
      aplicaciones: grupo.map((a) => ({
        estado: a.estado,
        valorAplicado: aNumero(a.valorAplicado),
        saldoSiesaAlMarcar: a.saldoSiesaAlMarcar == null ? null : aNumero(a.saldoSiesaAlMarcar),
      })),
    });
    if (!confirmado) continue;

    for (const a of grupo) {
      const { count } = await tx.carteraConciliacionAplicacion.updateMany({
        where: { id: a.id, tenantId, estado: "MARCADA_EN_SIESA" },
        data: {
          estado: "REFLEJADA",
          reflejoVerificadoPorNombre: CONFIRMADO_POR_SINCRONIZACION,
          reflejoVerificadoEn: new Date(),
        },
      });
      if (count === 0) continue;
      confirmadas += 1;
      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId,
          accion: "CONCILIACION_REFLEJO_AUTOMATICO",
          detalle: `La sincronización confirmó que SIESA ya registró un pago de ${aNumero(a.valorAplicado).toLocaleString("es-CO")}.`,
          entidadTipo: "CarteraConciliacionAplicacion",
          entidadId: a.id,
          datosAnteriores: JSON.stringify({ estado: "MARCADA_EN_SIESA" }),
          datosNuevos: JSON.stringify({ estado: "REFLEJADA" }),
        },
      });
    }
  }
  return confirmadas;
}
