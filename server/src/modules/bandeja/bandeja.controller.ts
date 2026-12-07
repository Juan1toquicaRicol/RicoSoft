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
  carpeta: z.enum(["pendientes", "en_proceso", "resueltas", "archivadas"]).default("pendientes"),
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

/** Estado personal del usuario sobre un ítem: oculto (eliminado) o archivado. */
const ocultoPara = (usuarioId: string, campo: "eliminado" | "archivado") => ({
  estadosUsuario: { some: { usuarioId, [campo]: true } },
});
const noOcultoPara = (usuarioId: string): Prisma.InboxItemWhereInput => ({
  NOT: [ocultoPara(usuarioId, "eliminado"), ocultoPara(usuarioId, "archivado")],
});

export const listarBandeja = async (req: AuthenticatedRequest, res: Response) => {
  const parsed = consultaSchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ message: "Parámetros de consulta inválidos." });
  }
  const { carpeta, categoria, limite } = parsed.data;
  const base = visiblePara(req);

  const usuarioId = req.user!.id;
  const desde = new Date(Date.now() - DIAS_RESUELTOS_VISIBLES * 24 * 60 * 60 * 1000);
  // Archivadas: lo que YO archivé (sin lo que eliminé). Las demás carpetas
  // excluyen lo que archivé o eliminé.
  const filtroCarpeta: Prisma.InboxItemWhereInput =
    carpeta === "archivadas"
      ? { AND: [ocultoPara(usuarioId, "archivado"), { NOT: [ocultoPara(usuarioId, "eliminado")] }] }
      : {
          AND: [
            noOcultoPara(usuarioId),
            carpeta === "resueltas"
              ? { status: "RESUELTO", resolvedAt: { gte: desde } }
              : { status: carpeta === "en_proceso" ? "EN_PROCESO" : "PENDIENTE" },
          ],
        };

  const [filas, pendientes, enProceso] = await Promise.all([
    req.tenantPrisma!.inboxItem.findMany({
      where: { AND: [base, filtroCarpeta, categoria ? { categoria } : {}] },
      orderBy: [{ createdAt: "desc" }],
      take: limite,
      include: { estadosUsuario: { where: { usuarioId }, select: { leido: true } } },
    }),
    req.tenantPrisma!.inboxItem.count({
      where: { AND: [base, noOcultoPara(usuarioId), { status: "PENDIENTE" }] },
    }),
    req.tenantPrisma!.inboxItem.count({
      where: { AND: [base, noOcultoPara(usuarioId), { status: "EN_PROCESO" }] },
    }),
  ]);
  const data = filas.map(({ estadosUsuario, ...item }) => ({
    ...item,
    leido: estadosUsuario[0]?.leido ?? false,
  }));

  return res.json({ data, conteos: { pendientes, enProceso } });
};

export const contarPendientes = async (req: AuthenticatedRequest, res: Response) => {
  const pendientes = await req.tenantPrisma!.inboxItem.count({
    where: {
      AND: [visiblePara(req), noOcultoPara(req.user!.id), { status: { not: "RESUELTO" } }],
    },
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

/**
 * Estado PERSONAL (leído/archivado/eliminado). Nunca toca el InboxItem
 * compartido: cada usuario guarda su propia vista en InboxItemUsuario. El ítem
 * debe ser visible para el usuario en su tenant (mismo filtro que la lista);
 * si no, 404 sin revelar que existe.
 */
function cambiarEstadoPersonal(cambio: {
  leido?: boolean;
  archivado?: boolean;
  eliminado?: boolean;
}) {
  return async (req: AuthenticatedRequest, res: Response) => {
    const { id } = req.params;
    const usuarioId = req.user!.id;
    const tenantId = req.user!.tenantId;
    const visible = await req.tenantPrisma!.inboxItem.findFirst({
      where: { AND: [{ id }, visiblePara(req)] },
      select: { id: true },
    });
    if (!visible) {
      return res.status(404).json({ message: "Ítem de bandeja no encontrado." });
    }
    // Sin upsert: la extensión de tenant pre-chequea con findFirst, que no
    // acepta la clave única compuesta; se hace find + update/create explícito.
    const db = req.tenantPrisma!.inboxItemUsuario;
    const guardar = async () => {
      const existente = await db.findFirst({
        where: { usuarioId, itemId: id },
        select: { id: true },
      });
      if (existente) {
        await db.update({ where: { id: existente.id }, data: cambio });
      } else {
        await db.create({ data: { tenantId, usuarioId, itemId: id, ...cambio } });
      }
    };
    try {
      await guardar();
    } catch (error) {
      // Carrera con otra petición del mismo usuario: la fila ya existe (P2002).
      if ((error as { code?: string }).code !== "P2002") throw error;
      await guardar();
    }
    return res.status(204).send();
  };
}

export const marcarItemLeido = cambiarEstadoPersonal({ leido: true });
export const marcarItemNoLeido = cambiarEstadoPersonal({ leido: false });
// Archivar también lo marca leído: un ítem archivado no debe quedar "pendiente de ver".
export const archivarItem = cambiarEstadoPersonal({ archivado: true, leido: true });
export const desarchivarItem = cambiarEstadoPersonal({ archivado: false });
/** "Eliminar" = ocultar para mí; el trabajo y los demás usuarios no se afectan. */
export const eliminarItem = cambiarEstadoPersonal({ eliminado: true, leido: true });
