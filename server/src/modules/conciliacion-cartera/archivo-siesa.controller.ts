import { Response } from "express";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";
import { resolverCiaSiesa } from "../../lib/siesa-tenant";
import { ErrorPlano } from "../siesa-planos/motor";
import {
  generarArchivoRecibos,
  planificarRecibos,
  RECIBO_RICOL,
  type Transferencia,
} from "../siesa-planos/recibo-caja";
import { facturasAbiertasPorRowid } from "../siesa-planos/siesa-planos.datos";
import { actor, aNumero } from "./conciliacion-cartera.datos";

const dia = (fecha: Date) => fecha.toISOString().slice(0, 10);

/**
 * POST /aplicaciones/archivo-siesa — archivo plano con un recibo de caja por cada
 * transferencia que está completa y lista para Siesa. No cambia ningún estado:
 * al descargarlo, la pantalla llama a /aplicaciones/marcar-enviadas con `aplicacionIds`.
 */
export const generarArchivoSiesa = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const db = req.tenantPrisma!;
    const cia = await resolverCiaSiesa(tenantId);
    if (cia !== RECIBO_RICOL.cia) {
      return res.status(409).json({
        message: "El archivo de recibos de caja solo está configurado para Ricol.",
      });
    }

    const listas = await db.carteraConciliacionAplicacion.findMany({
      where: { tenantId, estado: "LISTA_PARA_SIESA" },
      include: {
        factura: { select: { siesaRowId: true } },
        movimiento: {
          select: {
            fecha: true,
            descripcion: true,
            valorAbs: true,
            extracto: { select: { banco: true } },
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });
    if (listas.length === 0) {
      return res.status(409).json({ message: "No hay pagos listos para Siesa." });
    }

    const porMovimiento = new Map<string, Transferencia>();
    for (const a of listas) {
      const t = porMovimiento.get(a.movimientoId) ?? {
        movimientoId: a.movimientoId,
        fecha: dia(a.movimiento.fecha),
        descripcion: a.movimiento.descripcion,
        banco: a.movimiento.extracto.banco,
        valor: aNumero(a.movimiento.valorAbs),
        aplicaciones: [],
      };
      t.aplicaciones.push({
        facturaRowId: a.factura.siesaRowId,
        valor: aNumero(a.valorAplicado),
      });
      porMovimiento.set(a.movimientoId, t);
    }

    const facturas = await facturasAbiertasPorRowid(
      cia,
      listas.map((a) => a.factura.siesaRowId),
    );
    const { recibos, omitidas } = planificarRecibos([...porMovimiento.values()], facturas);

    const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
    const incluidos = new Set(recibos.map((r) => r.movimientoId));
    const aplicacionIds = listas.filter((a) => incluidos.has(a.movimientoId)).map((a) => a.id);
    const total = recibos.reduce((s, r) => s + Math.round(r.valor * 100), 0) / 100;
    const contenido = recibos.length ? generarArchivoRecibos(recibos, hoy).contenido : "";

    if (recibos.length) {
      const quien = actor(req);
      await db.auditoria.create({
        data: {
          tenantId,
          usuarioId: quien.id,
          accion: "SIESA_PLANO_RECIBOS_GENERADO",
          detalle: `${quien.nombre} generó el archivo de ${recibos.length} recibo(s) de caja por ${total.toLocaleString("es-CO")}.`,
        },
      });
    }

    return res.json({
      nombreArchivo: `RECIBOS-CAJA_${hoy.replace(/-/g, "")}.txt`,
      contenido,
      total,
      aplicacionIds,
      recibos: recibos.map((r) => ({
        movimientoId: r.movimientoId,
        fecha: r.fecha,
        cliente: r.cliente,
        valor: r.valor,
        facturas: r.facturas.map((f) => ({
          numero: `${f.tipoDocto}-${f.consecutivo}`,
          valor: f.valor,
        })),
      })),
      omitidas,
    });
  } catch (error) {
    if (error instanceof ErrorPlano) return res.status(422).json({ message: error.message });
    console.error("Error al generar el archivo de recibos para Siesa:", error);
    return res.status(503).json({ message: "No fue posible consultar Siesa. Intenta de nuevo." });
  }
};
