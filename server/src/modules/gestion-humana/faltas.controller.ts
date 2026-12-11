import { Response } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";
import { MENSAJE_COLABORADOR_LIQUIDADO } from "./empleados.controller";
import { textoObligatorio, textoOpcional } from "./validacion";

const GRAVEDADES_VALIDAS = ["Leve", "Grave", "Muy Grave"];

export const listarFaltas = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { empresaId } = req.query;
    const where: Prisma.FaltaStrikeWhereInput = { tenantId };
    if (typeof empresaId === "string" && empresaId) where.empresaId = empresaId;

    const faltas = await prisma.faltaStrike.findMany({
      where,
      include: { empleado: { select: { nombres: true, apellidos: true } } },
      orderBy: { fecha: "desc" },
      take: 1000, // límite de seguridad temporal; falta paginación real (ver auditoría)
    });
    return res.json(
      faltas.map((f) => ({
        ...f,
        nombreEmpleado: `${f.empleado.nombres} ${f.empleado.apellidos}`,
      })),
    );
  } catch (error) {
    console.error("Error al listar faltas:", error);
    return res.status(500).json({ message: "Error al obtener las faltas disciplinarias." });
  }
};

export const crearFalta = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { empleadoId, gravedad, motivo, descargos } = req.body;

    if (!empleadoId || !motivo) {
      return res.status(400).json({ message: "Colaborador y motivo son obligatorios." });
    }
    if (!GRAVEDADES_VALIDAS.includes(gravedad)) {
      return res.status(400).json({ message: "Gravedad no válida." });
    }
    const motivoLimpio = textoObligatorio(motivo, 4000);
    const descargosLimpio = textoOpcional(descargos, 4000);
    if (!motivoLimpio || descargosLimpio === undefined) {
      return res.status(400).json({ message: "El motivo o los descargos no son válidos." });
    }

    // Un colaborador eliminado no existe para esta operación (404) y uno liquidado
    // conserva su historial pero no recibe faltas nuevos (409).
    const empleado = await prisma.empleado.findFirst({
      where: { id: empleadoId, tenantId, eliminado: false },
    });
    if (!empleado) return res.status(404).json({ message: "Colaborador no encontrado." });
    if (empleado.estado === "Liquidado") {
      return res.status(409).json({ message: MENSAJE_COLABORADOR_LIQUIDADO });
    }

    const falta = await prisma.$transaction(async (tx) => {
      const creada = await tx.faltaStrike.create({
        data: {
          tenantId,
          empresaId: empleado.empresaId,
          empleadoId,
          gravedad,
          motivo: motivoLimpio,
          descargos: descargosLimpio,
          registradoPor: req.user!.nombre,
        },
      });
      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: req.user!.id,
          accion: "FALTA_REGISTRADA",
          detalle: `${req.user!.nombre} registró una falta (${gravedad}) a "${empleado.nombres} ${empleado.apellidos}"`,
          entidadTipo: "FaltaStrike",
          entidadId: creada.id,
        },
      });
      return creada;
    });

    return res.status(201).json({
      ...falta,
      nombreEmpleado: `${empleado.nombres} ${empleado.apellidos}`,
    });
  } catch (error) {
    console.error("Error al crear falta:", error);
    return res.status(500).json({ message: "Error al registrar la falta." });
  }
};
