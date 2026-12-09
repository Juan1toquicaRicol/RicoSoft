import type { Response } from "express";
import { z } from "zod";
import { prisma } from "../../config/prisma";
import { PERMISOS_SISTEMA } from "../../lib/permissions";
import type { AuthenticatedRequest } from "../../middleware/auth.middleware";
import {
  aplicarDocumentacionOrden,
  fijarCorreoSeguimiento,
  obtenerContextoDocumentacion,
  obtenerOpcionesCorreoSeguimiento,
} from "./importaciones-documentacion-correo";
import { refrescarDatosOrden } from "./importaciones-refresco-orden";

export const correoSeguimientoSchema = z.object({
  correo: z.string().trim().email("El correo no es válido.").max(320).nullable(),
});

export const documentacionCorreoSchema = z.object({
  correoResponsable: z.string().trim().email("El correo no es válido.").max(320),
});

/** GET /importaciones/:id/documentacion-correo — datos para confirmar el correo. */
export const obtenerContextoDocumentacionCorreo = async (
  req: AuthenticatedRequest,
  res: Response,
) => {
  const { tenantId, isSuperadmin, permisos } = req.user!;
  // Asunto/remitente solo con el permiso de ver correos de la Bandeja.
  const verCorreos =
    Boolean(isSuperadmin) || permisos.includes(PERMISOS_SISTEMA.IMPORTACIONES_CORREOS_VER);
  const contexto = await obtenerContextoDocumentacion(tenantId, req.params.id, { verCorreos });
  if (!contexto) return res.status(404).json({ message: "Orden no encontrada." });
  return res.json(contexto);
};

/** POST /importaciones/:id/documentacion-correo — busca y aplica datos de tracking. */
export const aplicarDocumentacionCorreo = async (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, id: usuarioId, isSuperadmin, permisos, nombre } = req.user!;
  const verCorreos =
    Boolean(isSuperadmin) || permisos.includes(PERMISOS_SISTEMA.IMPORTACIONES_CORREOS_VER);
  // Guardar documentos en la orden exige el mismo permiso que subirlos a mano.
  const puedeAdjuntar =
    Boolean(isSuperadmin) || permisos.includes(PERMISOS_SISTEMA.IMPORTACIONES_CREAR);
  const { correoResponsable } = req.body as z.infer<typeof documentacionCorreoSchema>;
  try {
    const resultado = await aplicarDocumentacionOrden(
      tenantId,
      req.params.id,
      usuarioId,
      correoResponsable,
      {
        adjuntar: puedeAdjuntar
          ? {
              actorNombre: nombre,
              transito:
                Boolean(isSuperadmin) ||
                permisos.includes(PERMISOS_SISTEMA.IMPORTACIONES_GESTIONAR_TRANSITO),
              pagos:
                Boolean(isSuperadmin) || permisos.includes(PERMISOS_SISTEMA.IMPORTACIONES_LIQUIDAR),
            }
          : null,
      },
    );
    if (!resultado.ok) return res.status(resultado.status).json({ message: resultado.message });
    const { ok: _ok, ...datos } = resultado;
    // Asunto/remitente de los correos de Gmail solo con el permiso de ver correos.
    const mensajes = datos.busquedaGeneral.mensajes.map((m) =>
      verCorreos ? m : { ...m, asunto: "", remitente: "" },
    );
    const candidatosEmbarque = datos.candidatosEmbarque.map((c) =>
      verCorreos ? c : { ...c, asunto: "", remitente: "" },
    );
    const documentos = {
      ...datos.documentos,
      omitidos: datos.documentos.omitidos.map((o) =>
        verCorreos ? o : { ...o, asunto: "", remitente: "" },
      ),
    };
    return res.json({
      ...datos,
      documentos,
      candidatosEmbarque,
      busquedaGeneral: { ...datos.busquedaGeneral, mensajes },
    });
  } catch (error) {
    console.error("Error al buscar documentación en correos de la orden:", error);
    return res.status(500).json({ message: "No se pudo buscar la documentación de la orden." });
  }
};

/**
 * POST /importaciones/:id/refrescar-datos — completa lo que harían los jobs para ESTA orden:
 * lectura con IA de los documentos pendientes y sincronización del tracking marítimo.
 * Cada parte exige su propio permiso (IA: crear; tracking: gestionar tránsito) y, si falta,
 * se informa como "sin_permiso" en vez de fallar.
 */
export const refrescarDatosOrdenCorreo = async (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, isSuperadmin, permisos } = req.user!;
  const orden = await prisma.ordenCompraIntl.findFirst({
    where: { id: req.params.id, tenantId, eliminado: false },
    select: { id: true, estado: true },
  });
  if (!orden) return res.status(404).json({ message: "Orden no encontrada." });
  if (orden.estado === "Anulada") return res.status(409).json({ message: "La orden está anulada." });
  try {
    const actualizaciones = await refrescarDatosOrden(tenantId, orden.id, {
      puedeIa: Boolean(isSuperadmin) || permisos.includes(PERMISOS_SISTEMA.IMPORTACIONES_CREAR),
      puedeTracking:
        Boolean(isSuperadmin) || permisos.includes(PERMISOS_SISTEMA.IMPORTACIONES_GESTIONAR_TRANSITO),
    });
    return res.json(actualizaciones);
  } catch (error) {
    console.error("Error al refrescar los datos de la orden:", error);
    return res.status(500).json({ message: "No se pudieron refrescar los datos de la orden." });
  }
};

/** GET /importaciones/:id/correo-seguimiento — correo elegido y opciones disponibles. */
export const obtenerCorreoSeguimiento = async (req: AuthenticatedRequest, res: Response) => {
  const { tenantId } = req.user!;
  const opciones = await obtenerOpcionesCorreoSeguimiento(tenantId, req.params.id);
  if (!opciones) return res.status(404).json({ message: "Orden no encontrada." });
  return res.json(opciones);
};

/** PUT /importaciones/:id/correo-seguimiento — elige (o quita con null) el correo. */
export const guardarCorreoSeguimiento = async (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, id: usuarioId } = req.user!;
  const { correo } = req.body as z.infer<typeof correoSeguimientoSchema>;
  try {
    const resultado = await fijarCorreoSeguimiento(tenantId, req.params.id, usuarioId, correo);
    if (!resultado.ok) return res.status(resultado.status).json({ message: resultado.message });
    const opciones = await obtenerOpcionesCorreoSeguimiento(tenantId, req.params.id);
    return res.json(opciones);
  } catch (error) {
    console.error("Error al guardar el correo de seguimiento de la orden:", error);
    return res.status(500).json({ message: "No se pudo guardar el correo de seguimiento." });
  }
};
