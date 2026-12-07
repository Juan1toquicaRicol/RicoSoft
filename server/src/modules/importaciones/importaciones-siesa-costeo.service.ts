import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { leerCostosImportacionSiesa } from "../integraciones-siesa/siesa-importaciones.service";
import { compararCosteo, resumirCostosSiesa } from "./importaciones-siesa-costeo";

/**
 * Costeo del embarque en RicoSoft frente al costo acumulado de su IMP en Siesa
 * (solo lectura). Todo se filtra por tenant; el costeo de RicoSoft se suma
 * sobre los detalles del propio lote. Lanza si Siesa no responde.
 */
export async function compararCosteoLoteConSiesa(
  tenantId: string,
  ciaId: number,
  loteId: string,
  docRowId: number,
) {
  const [conceptos, suma, provisional] = await Promise.all([
    leerCostosImportacionSiesa(ciaId, docRowId),
    prisma.costeoImportacionDetalle.aggregate({
      where: { tenantId, loteId },
      _count: { _all: true },
      _sum: {
        valorCifCop: true,
        arancelCop: true,
        fletesNacionalesCop: true,
        agenciamientoCop: true,
        otrosCostosCop: true,
      },
    }),
    prisma.costeoImportacionDetalle.findFirst({
      where: { tenantId, loteId, esProvisional: true },
      select: { id: true },
    }),
  ]);
  const n = (d: Prisma.Decimal | null) => (d ? Number(d) : 0);
  const ricosoft =
    suma._count._all > 0
      ? {
          valorCifCop: n(suma._sum.valorCifCop),
          arancelCop: n(suma._sum.arancelCop),
          fletesNacionalesCop: n(suma._sum.fletesNacionalesCop),
          agenciamientoCop: n(suma._sum.agenciamientoCop),
          otrosCostosCop: n(suma._sum.otrosCostosCop),
          esProvisional: provisional !== null,
        }
      : null;
  const resumen = resumirCostosSiesa(conceptos);
  return {
    cifUsdSiesa: resumen.cifUsd,
    conceptosSiesa: resumen.conceptos,
    comparacion: compararCosteo(resumen, ricosoft),
  };
}
