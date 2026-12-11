import { Response } from "express";
import { prisma } from "../../config/prisma";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";
import { analizarPersona, type Marca } from "./biometrico-asistencia";
import { construirReporteAsistencia, type PersonaReporte } from "./biometrico-reporte-excel";
import { usuariosDelBiometrico } from "./biometrico-usuarios.service";

export const MAX_DIAS_REPORTE = 62;
const DIA_MS = 86_400_000;

function leerDia(valor: unknown): Date | null {
  if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
  const fecha = new Date(`${valor}T00:00:00Z`);
  if (Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== valor) return null;
  return fecha;
}

/** Marcaciones del tenant agrupadas y analizadas por persona, en orden alfabético. */
export async function reunirPersonas(
  tenantId: string,
  desde: Date,
  hasta: Date,
): Promise<PersonaReporte[]> {
  const [marcaciones, asociaciones, usuarios] = await Promise.all([
    prisma.marcacionBiometrica.findMany({
      // Un día antes y uno después: los turnos de noche cruzan la medianoche.
      where: {
        tenantId,
        fecha: {
          gte: new Date(desde.getTime() - DIA_MS),
          lte: new Date(hasta.getTime() + DIA_MS),
        },
      },
      select: { externalUserId: true, horaMarcacion: true, checkType: true },
      orderBy: { horaMarcacion: "asc" },
    }),
    prisma.empleadoBiometrico.findMany({
      where: { tenantId, activo: true, empleado: { tenantId, eliminado: false } },
      select: {
        externalUserId: true,
        empleado: { select: { nombres: true, apellidos: true, cargo: true, area: true } },
      },
    }),
    usuariosDelBiometrico(tenantId),
  ]);

  const porUsuario = new Map<string, Marca[]>();
  for (const m of marcaciones) {
    const lista = porUsuario.get(m.externalUserId) ?? [];
    lista.push({ hora: m.horaMarcacion, checkType: m.checkType });
    porUsuario.set(m.externalUserId, lista);
  }
  const empleados = new Map(asociaciones.map((a) => [a.externalUserId, a.empleado]));

  const textoDesde = desde.toISOString().slice(0, 10);
  const textoHasta = hasta.toISOString().slice(0, 10);
  const personas: PersonaReporte[] = [];
  for (const [externalUserId, marcas] of porUsuario) {
    const jornadas = analizarPersona(marcas, textoDesde, textoHasta);
    const enRango = marcas.filter((m) => {
      const dia = m.hora.toISOString().slice(0, 10);
      return dia >= textoDesde && dia <= textoHasta;
    });
    if (jornadas.length === 0 && enRango.length === 0) continue;
    const empleado = empleados.get(externalUserId);
    personas.push({
      externalUserId,
      nombre: empleado
        ? `${empleado.nombres} ${empleado.apellidos}`
        : (usuarios.mapa.get(externalUserId)?.nombre ?? `Usuario ${externalUserId}`),
      cargo: empleado?.cargo ?? "",
      area: empleado?.area ?? "",
      jornadas,
      marcas: enRango,
    });
  }
  return personas.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/**
 * Excel de asistencia (resumen, día por día y marcaciones). Solo lectura sobre
 * las marcaciones del tenant autenticado.
 */
export async function descargarReporteAsistencia(req: AuthenticatedRequest, res: Response) {
  try {
    const tenantId = req.user!.tenantId;
    const desde = leerDia(req.query.fechaDesde);
    const hasta = leerDia(req.query.fechaHasta);
    if (!desde || !hasta) {
      return res.status(400).json({ message: "Elige las fechas Desde y Hasta." });
    }
    if (hasta < desde) {
      return res.status(400).json({ message: "La fecha Hasta no puede ser anterior a Desde." });
    }
    if ((hasta.getTime() - desde.getTime()) / DIA_MS + 1 > MAX_DIAS_REPORTE) {
      return res
        .status(400)
        .json({ message: `El reporte admite máximo ${MAX_DIAS_REPORTE} días por descarga.` });
    }

    const textoDesde = desde.toISOString().slice(0, 10);
    const textoHasta = hasta.toISOString().slice(0, 10);
    const personas = await reunirPersonas(tenantId, desde, hasta);
    if (personas.length === 0) {
      return res.status(404).json({ message: "No hay marcaciones en esas fechas." });
    }
    const archivo = construirReporteAsistencia(personas, textoDesde, textoHasta);

    await prisma.auditoria.create({
      data: {
        tenantId,
        usuarioId: req.user!.id,
        accion: "BIOMETRICO_REPORTE_EXPORTADO",
        detalle: `${req.user!.nombre} exportó el reporte de asistencia del ${textoDesde} al ${textoHasta} (${personas.length} personas).`,
      },
    });

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="asistencia_${textoDesde}_a_${textoHasta}.xlsx"`,
    );
    res.setHeader("Cache-Control", "no-store");
    return res.send(archivo);
  } catch (error) {
    console.error("Error al generar el reporte de asistencia:", error);
    return res.status(500).json({ message: "No fue posible generar el reporte de asistencia." });
  }
}
