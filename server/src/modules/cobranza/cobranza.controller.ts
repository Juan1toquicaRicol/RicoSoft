import { Response } from "express";
import type { CobroGestion } from "@prisma/client";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";
import { agruparTendencia, diaDeCorte, promesaVencida } from "../../lib/cobranza";
import {
  clienteParamsSchema,
  crearGestionSchema,
  rangoDiasQuerySchema,
  resolverPromesaSchema,
} from "./cobranza.schemas";
import { tomarSnapshotCarteraTenant } from "./cobranza.service";

const DIA_MS = 86_400_000;

function serializar(g: CobroGestion, ahora: Date) {
  return {
    id: g.id,
    clienteRowId: g.clienteRowId,
    clienteNombre: g.clienteNombre,
    canal: g.canal,
    resultado: g.resultado,
    comentario: g.comentario,
    montoPrometido: g.montoPrometido == null ? null : Number(g.montoPrometido),
    fechaPromesa: g.fechaPromesa,
    promesaEstado: g.promesaEstado,
    promesaVencida: promesaVencida(g, ahora),
    promesaResueltaEn: g.promesaResueltaEn,
    promesaResueltaPor: g.promesaResueltaPor,
    proximaAccionFecha: g.proximaAccionFecha,
    usuario: g.usuario,
    createdAt: g.createdAt,
  };
}

const primerError = (e: { errors: { message: string }[] }) =>
  e.errors[0]?.message ?? "Datos inválidos.";

export const listarGestionesCliente = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const p = clienteParamsSchema.safeParse(req.params);
    if (!p.success) return res.status(400).json({ message: primerError(p.error) });
    const ahora = new Date();
    const gestiones = await req.tenantPrisma!.cobroGestion.findMany({
      where: { clienteRowId: p.data.clienteRowId },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return res.json({ gestiones: gestiones.map((g) => serializar(g, ahora)) });
  } catch (error) {
    console.error("Error al listar la gestión de cobro:", error);
    return res.status(500).json({ message: "Error al obtener la gestión de cobro." });
  }
};

export const crearGestion = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const p = clienteParamsSchema.safeParse(req.params);
    if (!p.success) return res.status(400).json({ message: primerError(p.error) });
    const b = crearGestionSchema.safeParse(req.body);
    if (!b.success) return res.status(400).json({ message: primerError(b.error) });
    const d = b.data;
    const esPromesa = d.resultado === "PromesaPago";

    // Gestión + auditoría atómicas: nunca el dato sin su rastro.
    const creada = await req.tenantPrisma!.$transaction(async (tx) => {
      const nueva = await tx.cobroGestion.create({
        data: {
          tenantId,
          clienteRowId: p.data.clienteRowId,
          clienteNombre: d.clienteNombre,
          canal: d.canal,
          resultado: d.resultado,
          comentario: d.comentario || null,
          montoPrometido: esPromesa ? d.montoPrometido! : null,
          fechaPromesa: esPromesa ? d.fechaPromesa! : null,
          promesaEstado: esPromesa ? "PENDIENTE" : null,
          proximaAccionFecha: d.proximaAccionFecha ?? null,
          usuarioId: req.user!.id,
          usuario: req.user!.nombre,
        },
      });
      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: req.user!.id,
          accion: "COBRO_GESTION_REGISTRADA",
          detalle: `${req.user!.nombre} registró "${d.canal}" (${d.resultado}) en la cobranza del cliente "${d.clienteNombre}".`,
        },
      });
      return nueva;
    });
    return res.status(201).json(serializar(creada, new Date()));
  } catch (error) {
    console.error("Error al registrar la gestión de cobro:", error);
    return res.status(500).json({ message: "Error al registrar la gestión de cobro." });
  }
};

export const resolverPromesa = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const b = resolverPromesaSchema.safeParse(req.body);
    if (!b.success) return res.status(400).json({ message: primerError(b.error) });

    // Lectura con tenantPrisma: un id de otro tenant simplemente no existe (sin IDOR).
    const gestion = await req.tenantPrisma!.cobroGestion.findFirst({
      where: { id: String(req.params.id) },
    });
    if (!gestion) return res.status(404).json({ message: "Gestión no encontrada." });
    if (gestion.promesaEstado !== "PENDIENTE") {
      return res.status(409).json({ message: "Esta gestión no tiene una promesa pendiente." });
    }

    const actualizada = await req.tenantPrisma!.$transaction(async (tx) => {
      // Reclamo condicional: dos clics simultáneos no resuelven dos veces.
      const r = await tx.cobroGestion.updateMany({
        where: { id: gestion.id, tenantId, promesaEstado: "PENDIENTE" },
        data: {
          promesaEstado: b.data.estado,
          promesaResueltaEn: new Date(),
          promesaResueltaPor: req.user!.nombre,
        },
      });
      if (r.count === 0) return null;
      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: req.user!.id,
          accion: "COBRO_PROMESA_RESUELTA",
          detalle: `${req.user!.nombre} marcó la promesa de pago de "${gestion.clienteNombre}" como ${b.data.estado}.`,
        },
      });
      return tx.cobroGestion.findFirst({ where: { id: gestion.id } });
    });
    if (!actualizada) return res.status(409).json({ message: "Esta promesa ya fue resuelta." });
    return res.json(serializar(actualizada, new Date()));
  } catch (error) {
    console.error("Error al resolver la promesa de pago:", error);
    return res.status(500).json({ message: "Error al resolver la promesa de pago." });
  }
};

/**
 * Agenda de cobro: promesas pendientes (marcando las vencidas) y clientes cuya
 * ÚLTIMA gestión pide una próxima acción ya vencida o de hoy.
 */
export const obtenerPendientes = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const ahora = new Date();
    const hoy = diaDeCorte(ahora);
    const promesas = await req.tenantPrisma!.cobroGestion.findMany({
      where: { promesaEstado: "PENDIENTE" },
      orderBy: { fechaPromesa: "asc" },
      take: 300,
    });
    const recientes = await req.tenantPrisma!.cobroGestion.findMany({
      where: { createdAt: { gte: new Date(ahora.getTime() - 120 * DIA_MS) } },
      orderBy: { createdAt: "desc" },
      take: 2000,
    });
    const ultimaPorCliente = new Map<number, CobroGestion>();
    for (const g of recientes)
      if (!ultimaPorCliente.has(g.clienteRowId)) ultimaPorCliente.set(g.clienteRowId, g);
    const acciones = [...ultimaPorCliente.values()]
      .filter((g) => g.proximaAccionFecha && g.proximaAccionFecha.getTime() <= hoy.getTime())
      .sort((a, b) => a.proximaAccionFecha!.getTime() - b.proximaAccionFecha!.getTime());

    return res.json({
      promesas: promesas.map((g) => serializar(g, ahora)),
      proximasAcciones: acciones.map((g) => serializar(g, ahora)),
    });
  } catch (error) {
    console.error("Error al obtener la agenda de cobro:", error);
    return res.status(500).json({ message: "Error al obtener la agenda de cobro." });
  }
};

async function leerSerie(req: AuthenticatedRequest, dias: number, clienteRowId?: number) {
  const desde = diaDeCorte(new Date(Date.now() - dias * DIA_MS));
  return req.tenantPrisma!.carteraSnapshot.findMany({
    where: { fecha: { gte: desde }, ...(clienteRowId ? { clienteRowId } : {}) },
    orderBy: { fecha: "asc" },
  });
}

export const obtenerTendencia = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const q = rangoDiasQuerySchema.safeParse(req.query);
    if (!q.success) return res.status(400).json({ message: primerError(q.error) });
    const filas = await leerSerie(req, q.data.dias);
    return res.json({
      puntos: agruparTendencia(
        filas.map((f) => ({
          fecha: f.fecha,
          saldoTotal: Number(f.saldoTotal),
          vencido: Number(f.vencido),
        })),
      ),
    });
  } catch (error) {
    console.error("Error al obtener la tendencia de cartera:", error);
    return res.status(500).json({ message: "Error al obtener la tendencia de cartera." });
  }
};

export const obtenerHistorialCliente = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const p = clienteParamsSchema.safeParse(req.params);
    if (!p.success) return res.status(400).json({ message: primerError(p.error) });
    const q = rangoDiasQuerySchema.safeParse(req.query);
    if (!q.success) return res.status(400).json({ message: primerError(q.error) });
    const filas = await leerSerie(req, q.data.dias, p.data.clienteRowId);
    return res.json({
      puntos: filas.map((f) => ({
        fecha: f.fecha.toISOString().slice(0, 10),
        saldoTotal: Number(f.saldoTotal),
        vencido: Number(f.vencido),
        dias0a30: Number(f.dias0a30),
        dias31a60: Number(f.dias31a60),
        dias61a90: Number(f.dias61a90),
        mas90: Number(f.mas90),
        documentos: f.documentos,
      })),
    });
  } catch (error) {
    console.error("Error al obtener el historial de cartera del cliente:", error);
    return res.status(500).json({ message: "Error al obtener el historial de cartera." });
  }
};

/** Dispara la foto de hoy a mano (el job la toma sola cada noche cuando está habilitado). */
export const tomarSnapshotManual = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const r = await tomarSnapshotCarteraTenant(req.user!.tenantId);
    if (!r)
      return res.status(400).json({ message: "El tenant no tiene compañía Siesa configurada." });
    return res.json({ fecha: r.fecha.toISOString().slice(0, 10), clientes: r.clientes });
  } catch (error) {
    console.error("Error al tomar el snapshot de cartera:", error);
    return res.status(502).json({ message: "No se pudo leer la cartera de Siesa." });
  }
};
