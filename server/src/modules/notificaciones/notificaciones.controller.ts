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
 * Toda mutación por id es UN SOLO updateMany/deleteMany por
 * { id, usuarioId, tenantId }: no existe ventana entre "verificar" y
 * "mutar" y no se puede tocar la notificación de otra persona (IDOR).
 * count = 0 -> 404 (mismo mensaje para inexistente/ajena).
 *
 * Archivar saca la notificación de la campana y del contador sin borrarla;
 * eliminar la borra de verdad (solo la propia).
 */

/** Conteo/lista de la campana: lo archivado no cuenta ni se muestra. */
export const listarNotificaciones = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const usuarioId = req.user!.id;
    const tenantId = req.user!.tenantId;
    const archivadas = req.query.archivadas === "true";
    const limite = Math.min(
      50,
      Math.max(1, Number.parseInt(String(req.query.limite ?? "20"), 10) || 20),
    );

    const [data, noLeidas] = await Promise.all([
      prisma.notificacion.findMany({
        where: { usuarioId, tenantId, archivada: archivadas },
        orderBy: { createdAt: "desc" },
        take: limite,
      }),
      prisma.notificacion.count({ where: { usuarioId, tenantId, leida: false, archivada: false } }),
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

/** Solo el conteo de no leídas (sin archivadas), para refrescar el badge. */
export const contarNoLeidas = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const noLeidas = await prisma.notificacion.count({
      where: {
        usuarioId: req.user!.id,
        tenantId: req.user!.tenantId,
        leida: false,
        archivada: false,
      },
    });
    return res.json({ noLeidas });
  } catch (error) {
    console.error("Error al contar notificaciones no leídas:", error);
    return res.status(500).json({ message: "Error al obtener el contador de notificaciones." });
  }
};

function actualizarPropia(datos: { leida?: boolean; archivada?: boolean }, mensajeError: string) {
  return async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { count } = await prisma.notificacion.updateMany({
        where: { id: req.params.id, usuarioId: req.user!.id, tenantId: req.user!.tenantId },
        data: datos,
      });
      if (count === 0) {
        return res.status(404).json({ message: "Notificación no encontrada." });
      }
      return res.status(204).send();
    } catch (error) {
      console.error(mensajeError, error);
      return res.status(500).json({ message: "Error al actualizar la notificación." });
    }
  };
}

export const marcarLeida = actualizarPropia(
  { leida: true },
  "Error al marcar notificación como leída:",
);
export const marcarNoLeida = actualizarPropia(
  { leida: false },
  "Error al marcar notificación como no leída:",
);
export const archivarNotificacion = actualizarPropia(
  // Archivar también la marca leída: una archivada nunca debe quedar "pendiente".
  { archivada: true, leida: true },
  "Error al archivar notificación:",
);
export const desarchivarNotificacion = actualizarPropia(
  { archivada: false },
  "Error al desarchivar notificación:",
);

export const eliminarNotificacion = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { count } = await prisma.notificacion.deleteMany({
      where: { id: req.params.id, usuarioId: req.user!.id, tenantId: req.user!.tenantId },
    });
    if (count === 0) {
      return res.status(404).json({ message: "Notificación no encontrada." });
    }
    return res.status(204).send();
  } catch (error) {
    console.error("Error al eliminar notificación:", error);
    return res.status(500).json({ message: "Error al eliminar la notificación." });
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
