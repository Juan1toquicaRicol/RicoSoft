import { Response } from "express";
import { prisma } from "../../config/prisma";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";
import { categoriaDeNotificacion } from "../../lib/notificaciones-catalogo";

/**
 * Notificaciones del usuario autenticado (nunca de otro: el id sale del JWT,
 * no del body ni de la URL) EN EL TENANT ACTIVO de la sesión.
 *
 * Aislamiento por tenant: un usuario puede tener Membresia en varios
 * tenants (ej. Ricol y Flexipack). El JWT lleva el tenantId elegido en el
 * login (ver AccessTokenPayload en auth.middleware.ts / loadSessionUser en
 * lib/permissions.ts), y req.user.tenantId refleja ese tenant activo. Sin
 * filtrar también por tenantId aquí, una notificación creada en el Tenant B
 * se filtraba solo por usuarioId y aparecía mientras el usuario operaba en
 * el Tenant A — fuga de información entre tenants. Regresión cubierta por
 * notificaciones.tenant-isolation.integration.test.ts.
 *
 * Devuelve las más recientes primero junto con el conteo de no leídas, para
 * pintar la campana sin una segunda petición.
 */
export const listarNotificaciones = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const usuarioId = req.user!.id;
    const tenantId = req.user!.tenantId;
    const limite = Math.min(
      50,
      Math.max(1, Number.parseInt(String(req.query.limite ?? "20"), 10) || 20),
    );

    const [data, noLeidas] = await Promise.all([
      prisma.notificacion.findMany({
        where: { usuarioId, tenantId },
        orderBy: { createdAt: "desc" },
        take: limite,
      }),
      prisma.notificacion.count({ where: { usuarioId, tenantId, leida: false } }),
    ]);

    return res.json({
      data: data.map((n) => ({ ...n, categoria: categoriaDeNotificacion(n.tipo) })),
      noLeidas,
    });
  } catch (error) {
    console.error("Error al listar notificaciones:", error);
    return res.status(500).json({ message: "Error al obtener las notificaciones." });
  }
};

/** Solo el conteo de no leídas, para refrescar el badge de la campana con
 * una petición liviana (sin traer las 20 notificaciones completas).
 * Aislado por tenantId igual que listarNotificaciones — ver comentario ahí. */
export const contarNoLeidas = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const noLeidas = await prisma.notificacion.count({
      where: { usuarioId: req.user!.id, tenantId: req.user!.tenantId, leida: false },
    });
    return res.json({ noLeidas });
  } catch (error) {
    console.error("Error al contar notificaciones no leídas:", error);
    return res.status(500).json({ message: "Error al obtener el contador de notificaciones." });
  }
};

export const marcarLeida = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const usuarioId = req.user!.id;
    const tenantId = req.user!.tenantId;

    // ATÓMICO: la propiedad se comprueba en el MISMO UPDATE (id + usuarioId +
    // tenantId), sin lectura previa ni update por { id } — no existe ventana
    // entre "verificar" y "mutar" y no es posible marcar la notificación de otra
    // persona (IDOR) ni una propia de otro tenant. count = 0 -> 404 (mismo
    // mensaje para inexistente/ajena, sin revelar que existe).
    const { count } = await prisma.notificacion.updateMany({
      where: { id, usuarioId, tenantId },
      data: { leida: true },
    });
    if (count === 0) {
      return res.status(404).json({ message: "Notificación no encontrada." });
    }
    return res.status(204).send();
  } catch (error) {
    console.error("Error al marcar notificación como leída:", error);
    return res.status(500).json({ message: "Error al actualizar la notificación." });
  }
};

export const marcarTodasLeidas = async (req: AuthenticatedRequest, res: Response) => {
  try {
    await prisma.notificacion.updateMany({
      where: { usuarioId: req.user!.id, tenantId: req.user!.tenantId, leida: false },
      data: { leida: true },
    });
    return res.status(204).send();
  } catch (error) {
    console.error("Error al marcar notificaciones como leídas:", error);
    return res.status(500).json({ message: "Error al actualizar las notificaciones." });
  }
};
