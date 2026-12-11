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
import { capturarCorreos, completarOrdenTrasCorreos } from "./importaciones-pasos-correo";
import {
  crearLectorCorreoIa,
  leerConfigExtractorIa,
} from "../../integrations/document-extraction/ia-config";
import { asociarDocumentoAlEmbarque } from "./importaciones-asociacion-ia";
import { confirmarSoporteIa } from "./importaciones-soporte-ia";
import { obtenerCorreoDeDocumento } from "./importaciones-correo-completo";
import { listarAvisosCorreo } from "./importaciones-avisos-correo";
import { consultarConIa, mensajeErrorConsultaIa } from "./importaciones-consulta-ia";
import { TIPOS_DOCUMENTO_LOTE } from "../../domain/importaciones/documentos-lote";

/** Con una persona esperando se leen solo los correos más recientes; la tarea automática sigue. */
const MAX_CORREOS_IA_DESDE_PANTALLA = 5;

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
    const correos = capturarCorreos();
    const resultado = await aplicarDocumentacionOrden(
      tenantId,
      req.params.id,
      usuarioId,
      correoResponsable,
      {
        buscarEnGmail: correos.buscarEnGmail,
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
    const lector = crearLectorCorreoIa(leerConfigExtractorIa());
    if (lector) {
      await completarOrdenTrasCorreos(tenantId, req.params.id, {
        avisos: {
          lector,
          presupuesto: { restantes: MAX_CORREOS_IA_DESDE_PANTALLA },
          ...correos.leidos(),
        },
      });
    }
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
  if (orden.estado === "Anulada")
    return res.status(409).json({ message: "La orden está anulada." });
  try {
    const actualizaciones = await refrescarDatosOrden(tenantId, orden.id, {
      puedeIa: Boolean(isSuperadmin) || permisos.includes(PERMISOS_SISTEMA.IMPORTACIONES_CREAR),
      puedeTracking:
        Boolean(isSuperadmin) ||
        permisos.includes(PERMISOS_SISTEMA.IMPORTACIONES_GESTIONAR_TRANSITO),
    });
    return res.json(actualizaciones);
  } catch (error) {
    console.error("Error al refrescar los datos de la orden:", error);
    return res.status(500).json({ message: "No se pudieron refrescar los datos de la orden." });
  }
};

/**
 * POST /importaciones/:id/documentos-correo/:docId/asociar-embarque — la persona confirma el
 * embarque propuesto por la IA. El embarque lo decide el servidor por el BL leído; el cliente
 * no elige lote. Requiere IMPORTACIONES_GESTIONAR_TRANSITO (en la ruta).
 */
export const asociarEmbarqueSchema = z.object({
  /** Clave del tipo de documento de embarque (TIPOS_DOCUMENTO_LOTE). Opcional: sin ella, se usa la clasificación. */
  tipo: z.enum(Object.keys(TIPOS_DOCUMENTO_LOTE) as [string, ...string[]]).optional(),
});

export const asociarDocumentoEmbarqueIa = async (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, id: usuarioId, nombre } = req.user!;
  const cuerpo = asociarEmbarqueSchema.safeParse(req.body ?? {});
  if (!cuerpo.success) {
    return res.status(400).json({
      message: `Tipo de documento inválido. Usa: ${Object.keys(TIPOS_DOCUMENTO_LOTE).join(", ")}.`,
    });
  }
  const orden = await prisma.ordenCompraIntl.findFirst({
    where: { id: req.params.id, tenantId, eliminado: false },
    select: { id: true, estado: true },
  });
  if (!orden) return res.status(404).json({ message: "Orden no encontrada." });
  if (orden.estado === "Anulada")
    return res.status(409).json({ message: "La orden está anulada." });
  try {
    const resultado = await asociarDocumentoAlEmbarque(tenantId, orden.id, req.params.docId, {
      modo: "manual",
      actorId: usuarioId,
      actorNombre: nombre,
      tipoElegido: cuerpo.data.tipo ? TIPOS_DOCUMENTO_LOTE[cuerpo.data.tipo] : undefined,
    });
    return res.json(resultado);
  } catch (error) {
    console.error("Error al asociar el documento con el embarque:", error);
    return res.status(500).json({ message: "No se pudo asociar el documento al embarque." });
  }
};

/**
 * POST /importaciones/:id/documentos-correo/:docId/confirmar-soporte — la persona confirma el tipo
 * que la IA propuso para un documento escaneado y se archiva. No recibe datos del cliente.
 * Requiere IMPORTACIONES_GESTIONAR_TRANSITO (en la ruta).
 */
export const confirmarSoporteDocumento = async (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, id: usuarioId, nombre } = req.user!;
  const orden = await prisma.ordenCompraIntl.findFirst({
    where: { id: req.params.id, tenantId, eliminado: false },
    select: { id: true, estado: true },
  });
  if (!orden) return res.status(404).json({ message: "Orden no encontrada." });
  if (orden.estado === "Anulada")
    return res.status(409).json({ message: "La orden está anulada." });
  try {
    const r = await confirmarSoporteIa(tenantId, orden.id, req.params.docId, {
      id: usuarioId,
      nombre,
    });
    if (r.estado !== "archivado") return res.status(409).json({ message: r.motivo });
    return res.json(r);
  } catch (error) {
    console.error("Error al confirmar el tipo de documento:", error);
    return res.status(500).json({ message: "No se pudo archivar el documento." });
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

export const consultaIaSchema = z.object({
  pregunta: z
    .string()
    .trim()
    .min(3, "Escribe una pregunta.")
    .max(1000, "La pregunta es demasiado larga (máximo 1000 caracteres)."),
  /** Turnos previos de la charla (solo texto del usuario y respuestas de la IA ya mostradas). */
  historial: z
    .array(z.object({ rol: z.enum(["usuario", "ia"]), texto: z.string().max(6000) }))
    .max(12)
    .default([]),
});

/**
 * POST /importaciones/:id/consulta-ia — pregunta en lenguaje natural sobre lo ocurrido con la
 * orden. Solo lectura. El contexto lo arma el servidor desde la orden del tenant autenticado; el
 * cliente solo envía la pregunta y la charla previa. Requiere IMPORTACIONES_VER (en la ruta).
 */
export const consultarIaImportacion = async (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, id: usuarioId } = req.user!;
  const cuerpo = consultaIaSchema.safeParse(req.body ?? {});
  if (!cuerpo.success) {
    return res.status(400).json({ message: cuerpo.error.errors[0]?.message ?? "Datos inválidos." });
  }
  try {
    const r = await consultarConIa(tenantId, req.params.id, cuerpo.data, { actorId: usuarioId });
    switch (r.estado) {
      case "sin_orden":
        return res.status(404).json({ message: "Orden no encontrada." });
      case "apagada":
        return res
          .status(503)
          .json({ message: "La consulta con IA no está habilitada en este servidor." });
      case "error":
        return res
          .status(502)
          .json({ message: mensajeErrorConsultaIa(r.codigo), codigo: r.codigo });
      default:
        return res.json({ respuesta: r.respuesta, modelo: r.modelo });
    }
  } catch (error) {
    console.error(
      "Error en la consulta con IA de la importación:",
      error instanceof Error ? error.name : "error",
    );
    return res.status(500).json({ message: "No se pudo procesar la consulta." });
  }
};

/**
 * GET /importaciones/:id/avisos-correo — novedades que la IA leyó en los correos de la orden.
 * Traen asunto y frases del correo: exige importaciones.correos_ver (ruta).
 */
export const obtenerAvisosCorreo = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const orden = await prisma.ordenCompraIntl.findFirst({
      where: { id: req.params.id, tenantId, eliminado: false },
      select: { id: true },
    });
    if (!orden) return res.status(404).json({ message: "Orden no encontrada." });
    res.setHeader("Cache-Control", "no-store");
    return res.json({ avisos: await listarAvisosCorreo(tenantId, orden.id) });
  } catch (error) {
    console.error("[importaciones] Error al listar los avisos de correo:", error);
    return res.status(500).json({ message: "Error al consultar los avisos del correo." });
  }
};

/**
 * GET /importaciones/:id/documentos-correo/:docId/correo — correo completo (solo texto) del que
 * llegó un documento, pedido a Gmail bajo demanda. Exige importaciones.correos_ver (ruta).
 */
export const obtenerCorreoDocumento = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { tenantId, id: usuarioId } = req.user!;
    const r = await obtenerCorreoDeDocumento(tenantId, req.params.id, req.params.docId, {
      usuarioId,
    });
    // El contenido de un correo no se guarda en cachés del navegador ni de intermediarios.
    res.setHeader("Cache-Control", "no-store");
    switch (r.estado) {
      case "ok":
        return res.json(r.correo);
      case "documento_no_encontrado":
        return res.status(404).json({ message: "Documento no encontrado." });
      case "sin_correo_origen":
        return res
          .status(404)
          .json({ message: "Este documento no tiene un correo de origen registrado." });
      case "buzon_no_aprobado":
        return res.status(409).json({
          message: "El buzón de esta orden no está aprobado para consultar correos.",
        });
      case "no_disponible":
        return res.status(404).json({ message: "El correo ya no está disponible en el buzón." });
      default:
        return res
          .status(502)
          .json({ message: "No se pudo consultar el buzón de correo en este momento." });
    }
  } catch (error) {
    console.error("[importaciones] Error al abrir el correo de un documento:", error);
    return res.status(500).json({ message: "Error al abrir el correo." });
  }
};
