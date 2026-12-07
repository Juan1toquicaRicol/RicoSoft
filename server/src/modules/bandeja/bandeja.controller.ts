import type { Prisma } from "@prisma/client";
import { Response } from "express";
import { z } from "zod";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";

/**
 * Bandeja de entrada = TRABAJO PENDIENTE del usuario (InboxItem), distinto de
 * la campana (Notificacion, avisos). Un ítem es visible solo si, en el tenant
 * activo de la sesión, está asignado al usuario o a un permiso que posee.
 * El tenant y el usuario salen del JWT, nunca del cliente.
 */

const DIAS_RESUELTOS_VISIBLES = 30;
const LIMITE_MAXIMO = 100;

const consultaSchema = z.object({
  carpeta: z.enum(["pendientes", "en_proceso", "resueltas"]).default("pendientes"),
  categoria: z
    .enum(["ACCION", "APROBACION", "REVISION", "INCIDENCIA", "ALERTA", "SEGUIMIENTO"])
    .optional(),
  limite: z.coerce.number().int().min(1).max(LIMITE_MAXIMO).default(50),
});

/** Condición de visibilidad: asignado a mí o a un permiso que tengo. */
function visiblePara(req: AuthenticatedRequest): Prisma.InboxItemWhereInput {
  const user = req.user!;
  const permisos = user.permisos ?? [];
  return {
    tenantId: user.tenantId,
    OR: [
      { asignadoUsuarioId: user.id },
      ...(permisos.length > 0 ? [{ asignadoPermiso: { in: permisos } }] : []),
    ],
  };
}

export const listarBandeja = async (req: AuthenticatedRequest, res: Response) => {
  const parsed = consultaSchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ message: "Parámetros de consulta inválidos." });
  }
  const { carpeta, categoria, limite } = parsed.data;
  const base = visiblePara(req);

  const desde = new Date(Date.now() - DIAS_RESUELTOS_VISIBLES * 24 * 60 * 60 * 1000);
  const filtroCarpeta: Prisma.InboxItemWhereInput =
    carpeta === "resueltas"
      ? { status: "RESUELTO", resolvedAt: { gte: desde } }
      : { status: carpeta === "en_proceso" ? "EN_PROCESO" : "PENDIENTE" };

  const [data, pendientes, enProceso] = await Promise.all([
    req.tenantPrisma!.inboxItem.findMany({
      where: { AND: [base, filtroCarpeta, categoria ? { categoria } : {}] },
      orderBy: [{ createdAt: "desc" }],
      take: limite,
    }),
    req.tenantPrisma!.inboxItem.count({ where: { AND: [base, { status: "PENDIENTE" }] } }),
    req.tenantPrisma!.inboxItem.count({ where: { AND: [base, { status: "EN_PROCESO" }] } }),
  ]);

  return res.json({ data, conteos: { pendientes, enProceso } });
};

export const contarPendientes = async (req: AuthenticatedRequest, res: Response) => {
  const pendientes = await req.tenantPrisma!.inboxItem.count({
    where: { AND: [visiblePara(req), { status: { not: "RESUELTO" } }] },
  });
  return res.json({ pendientes });
};

/**
 * "Tomar" un ítem (PENDIENTE -> EN_PROCESO). No existe resolución manual: el
 * ítem se resuelve solo cuando la entidad origen cambia de estado
 * (lib/inbox.ts). Atómico: la visibilidad se comprueba en el mismo UPDATE;
 * count = 0 -> 404 (mismo mensaje para inexistente, ajeno o ya resuelto).
 */
export const tomarItem = async (req: AuthenticatedRequest, res: Response) => {
  const { count } = await req.tenantPrisma!.inboxItem.updateMany({
    where: { AND: [{ id: req.params.id }, visiblePara(req), { status: "PENDIENTE" }] },
    data: { status: "EN_PROCESO" },
  });
  if (count === 0) {
    return res.status(404).json({ message: "Ítem de bandeja no encontrado." });
  }
  return res.status(204).send();
};
