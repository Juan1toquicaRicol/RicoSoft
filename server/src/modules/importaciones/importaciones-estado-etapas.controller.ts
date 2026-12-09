import type { Response } from "express";
import type { AuthenticatedRequest } from "../../middleware/auth.middleware";
import {
  consultarEstadoEtapasLote,
  consultarEstadoEtapasOrden,
} from "./importaciones-estado-etapas";

/** GET /importaciones/lotes/:id/estado-etapas — consulta en vivo, solo lectura. */
export const obtenerEstadoEtapasLote = async (req: AuthenticatedRequest, res: Response) => {
  const { tenantId } = req.user!;
  const respuesta = await consultarEstadoEtapasLote(tenantId, req.params.id);
  if (!respuesta) return res.status(404).json({ message: "Embarque no encontrado." });
  return res.json(respuesta);
};

/** GET /importaciones/:id/estado-etapas — todos los embarques de la orden. */
export const obtenerEstadoEtapasOrden = async (req: AuthenticatedRequest, res: Response) => {
  const { tenantId } = req.user!;
  const respuesta = await consultarEstadoEtapasOrden(tenantId, req.params.id);
  if (!respuesta) return res.status(404).json({ message: "Orden no encontrada." });
  return res.json(respuesta);
};
