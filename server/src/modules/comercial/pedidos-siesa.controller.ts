import { Response } from "express";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";
import { sincronizarPedidosSiesaSchema } from "./comercial.schemas";
import { SiesaCiaNoConfiguradaError } from "./cotizaciones-siesa.service";
import { sincronizarPedidosSiesa } from "./pedidos-siesa.service";

/**
 * POST /comercial/pedidos/siesa/sincronizar — ingesta de Pedidos (PDV) desde
 * Siesa. Body: { desde?, limite?, guardar? }. Sin `guardar` (default) solo
 * SIMULA; con guardar=true crea los pedidos que aún no existen. Se registra con
 * asyncHandler + requirePermission(PEDIDOS_COMERCIALES_GESTIONAR).
 *
 * El tenant y la compañía Siesa salen SIEMPRE de la sesión (cualquier
 * ciaId/tenantId enviado en el body se ignora). Los fallos de Siesa se
 * propagan al manejador global (502 uniforme con mensaje fijo).
 */
export const sincronizarPedidosSiesaController = async (
  req: AuthenticatedRequest,
  res: Response,
) => {
  const parseo = sincronizarPedidosSiesaSchema.safeParse(req.body ?? {});
  if (!parseo.success) {
    return res.status(400).json({ message: parseo.error.errors[0]?.message ?? "Datos inválidos." });
  }

  try {
    const resultado = await sincronizarPedidosSiesa(req.user!.tenantId, parseo.data, {
      id: req.user!.id,
      nombre: req.user!.nombre,
    });
    return res.json(resultado);
  } catch (error) {
    if (error instanceof SiesaCiaNoConfiguradaError) {
      return res.status(400).json({ message: error.message });
    }
    throw error;
  }
};
