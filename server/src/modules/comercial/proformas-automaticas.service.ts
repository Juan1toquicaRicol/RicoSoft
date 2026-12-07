import { prisma } from "../../config/prisma";
import { resolverCiaSiesa } from "../../lib/siesa-tenant";
import { decidirProformaAutomatica } from "./proformas-automaticas";
import {
  crearProformaDesdePedidoServicio,
  type ActorProforma,
} from "./proformas-desde-pedido.service";
import {
  LIMITE_MAXIMO_PEDIDOS,
  leerRowIdsPdvPorCondicionSiesa,
  sincronizarPedidosSiesa,
} from "./pedidos-siesa.service";

/** Actor del proceso: no es un usuario real (creadoPorId/usuarioId quedan en null). */
export const ACTOR_PROFORMA_AUTOMATICA: ActorProforma = {
  id: null,
  nombre: "Sistema (proforma automática)",
};

const VENTANA_DIAS_DEFECTO = 2;

export interface ResultadoCicloProformasAutomaticas {
  creadas: number;
  omitidas: number;
  errores: number;
}

function ventanaDias(): number {
  const n = Number(process.env.PROFORMAS_AUTO_VENTANA_DIAS);
  return Number.isInteger(n) && n >= 1 && n <= 30 ? n : VENTANA_DIAS_DEFECTO;
}

/**
 * Un tenant: ingesta los PDV recientes del CRM y crea la proforma de los que tienen la condición
 * de pago disparadora del tenant (ConfiguracionComercial.proformaAutoCondicionPago) y aún no
 * tienen proforma. La compañía Siesa sale del tenant; nunca de un valor externo.
 */
export async function ejecutarProformasAutomaticasDelTenant(
  tenantId: string,
  ahora: Date = new Date(),
): Promise<ResultadoCicloProformasAutomaticas> {
  const resultado = { creadas: 0, omitidas: 0, errores: 0 };
  const config = await prisma.configuracionComercial.findFirst({
    where: { tenantId },
    select: { proformaAutoCondicionPago: true },
  });
  const condicion = config?.proformaAutoCondicionPago?.trim() || null;
  if (!condicion) return resultado;
  const ciaId = await resolverCiaSiesa(tenantId);
  if (!ciaId) return resultado;

  const desde = new Date(ahora);
  desde.setDate(desde.getDate() - ventanaDias());

  // El pedido debe existir localmente antes de generar su proforma.
  await sincronizarPedidosSiesa(
    tenantId,
    { desde, limite: LIMITE_MAXIMO_PEDIDOS, guardar: true },
    ACTOR_PROFORMA_AUTOMATICA,
  );

  const rowIds = await leerRowIdsPdvPorCondicionSiesa(ciaId, condicion, desde);
  if (rowIds.length === 0) return resultado;

  const pedidos = await prisma.pedidoComercial.findMany({
    where: { tenantId, erpRowId: { in: rowIds } },
    select: { id: true, estado: true, proformaId: true },
  });
  for (const pedido of pedidos) {
    // Todos los rowIds ya vienen filtrados por la condición en Siesa.
    const decision = decidirProformaAutomatica(
      { condicionPagoCodigo: condicion, estado: pedido.estado, proformaId: pedido.proformaId },
      condicion,
    );
    if (!decision.generar) {
      resultado.omitidas += 1;
      continue;
    }
    try {
      const r = await crearProformaDesdePedidoServicio(
        tenantId,
        pedido.id,
        ACTOR_PROFORMA_AUTOMATICA,
      );
      if (r.ok) resultado.creadas += 1;
      else if (r.codigo === "YA_TIENE_PROFORMA") resultado.omitidas += 1;
      else {
        resultado.errores += 1;
        console.warn(`[proformas-auto] Pedido ${pedido.id}: ${r.codigo}`);
      }
    } catch (error) {
      resultado.errores += 1;
      console.error(`[proformas-auto] Error con el pedido ${pedido.id}:`, error);
    }
  }
  return resultado;
}

export async function ejecutarCicloProformasAutomaticas(): Promise<
  ResultadoCicloProformasAutomaticas & { tenantsConError: number }
> {
  const tenants = await prisma.tenant.findMany({
    where: { siesaCiaId: { not: null } },
    select: { id: true },
  });
  const total = { creadas: 0, omitidas: 0, errores: 0 };
  let tenantsConError = 0;
  for (const t of tenants) {
    try {
      const r = await ejecutarProformasAutomaticasDelTenant(t.id);
      total.creadas += r.creadas;
      total.omitidas += r.omitidas;
      total.errores += r.errores;
    } catch (error) {
      tenantsConError += 1;
      console.error(`[proformas-auto] Error en el tenant ${t.id}:`, error);
    }
  }
  if (total.creadas || total.errores) {
    console.log(`[proformas-auto] creadas=${total.creadas} errores=${total.errores}`);
  }
  return { ...total, tenantsConError };
}
