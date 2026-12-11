import { Response } from "express";
import { Prisma } from "@prisma/client";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";
import { resolverCiaSiesa } from "../../lib/siesa-tenant";
import { respuestaErrorSiesa } from "../../lib/siesa-errores";
import {
  leerEstadoFilasSiesa,
  leerFacturasVentaAbiertasSiesa,
} from "../integraciones-siesa/siesa-cartera-conciliacion.service";
import { clasificarMonto, DIAS_ALERTA_POR_VENCER } from "../../domain/creditos/clasificacion";
import {
  descuentoPorReflejar,
  saldoPorConciliar,
  type AplicacionParaSaldo,
} from "../../domain/creditos/conciliacion-saldo";
import {
  planificarSincronizacion,
  rowIdsAConsultar,
  type CopiaExistente,
} from "../../domain/creditos/conciliacion-sincronizacion";
import { confirmarReflejados } from "./reflejo-automatico";

/**
 * Conciliación bancaria de cartera — Fase 2: COPIA DE TRABAJO de la cartera de
 * clientes. Solo lectura sobre SIESA (nunca se escribe allá). La vista en vivo
 * (/creditos/cartera-siesa) no se toca.
 *
 * Aislamiento: el tenant sale SIEMPRE de la sesión (req.user.tenantId) y la
 * compañía de SIESA del tenant (resolverCiaSiesa), nunca del cliente. Todo
 * where/data lleva tenantId explícito además del scope automático de
 * req.tenantPrisma.
 */

const MOTIVO_SIN_CIA = "Este tenant no tiene una compañía de Siesa (siesaCiaId) configurada.";
const ESTADOS_FILTRO = [
  "ABIERTA",
  "CANCELADA",
  "SALDO_CERO",
  "FUERA_DEL_FILTRO",
  "NO_ENCONTRADA",
  "TODAS",
] as const;
type EstadoFiltro = (typeof ESTADOS_FILTRO)[number];

/** Una sincronización EN_CURSO más vieja que esto se considera abandonada. */
const VENTANA_EN_CURSO_MS = 15 * 60 * 1000;
const LOTE_ESCRITURA = 100;
const DIA_MS = 24 * 60 * 60 * 1000;

const RESUMEN_VACIO = {
  facturas: 0,
  clientes: 0,
  saldoTotal: 0,
  vencido: 0,
  porVencer: 0,
  alDia: 0,
};

const aNumero = (valor: Prisma.Decimal | number | null | undefined) => Number(valor ?? 0);

function trocear<T>(lista: T[], tamano: number): T[][] {
  const lotes: T[][] = [];
  for (let i = 0; i < lista.length; i += tamano) lotes.push(lista.slice(i, i + tamano));
  return lotes;
}

const nombreDeError = (error: unknown) =>
  (error instanceof Error ? error.message : "Error desconocido").slice(0, 500);

/**
 * GET /conciliacion-cartera/facturas — copia de trabajo paginada, con búsqueda
 * por cliente, NIT o número de documento, y KPIs de TODA la copia abierta
 * (no solo de la página).
 */
export const listarFacturas = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const db = req.tenantPrisma!;

    const ciaId = await resolverCiaSiesa(tenantId);
    if (ciaId === null) {
      return res.json({
        disponible: false,
        motivo: MOTIVO_SIN_CIA,
        items: [],
        page: 1,
        pageSize: 25,
        total: 0,
        totalPages: 1,
        resumen: RESUMEN_VACIO,
        ultimaSincronizacion: null,
        sincronizacionEnCurso: false,
      });
    }

    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const estadoPedido = typeof req.query.estado === "string" ? req.query.estado : "ABIERTA";
    const estado: EstadoFiltro = (ESTADOS_FILTRO as readonly string[]).includes(estadoPedido)
      ? (estadoPedido as EstadoFiltro)
      : "ABIERTA";
    const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
    const pageSize = Math.min(
      100,
      Math.max(1, Number.parseInt(String(req.query.pageSize ?? "25"), 10) || 25),
    );

    const where: Prisma.CarteraConciliacionFacturaWhereInput = { tenantId };
    if (estado !== "TODAS") where.estadoSiesa = estado;
    if (search) {
      const filtros: Prisma.CarteraConciliacionFacturaWhereInput[] = [
        { terceroNombre: { contains: search } },
        { terceroNit: { contains: search } },
      ];
      if (/^\d{1,9}$/.test(search)) filtros.push({ consecutivo: Number(search) });
      where.OR = filtros;
    }

    const ahora = new Date();
    const limitePorVencer = new Date(ahora.getTime() + DIAS_ALERTA_POR_VENCER * DIA_MS);
    const abiertas: Prisma.CarteraConciliacionFacturaWhereInput = {
      tenantId,
      estadoSiesa: "ABIERTA",
    };

    const [total, filas, totalAbiertas, vencido, porVencer, alDia, clientes, ultima, enCurso] =
      await Promise.all([
        db.carteraConciliacionFactura.count({ where }),
        db.carteraConciliacionFactura.findMany({
          where,
          orderBy: [{ fechaVencimiento: "asc" }, { terceroNombre: "asc" }, { consecutivo: "asc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        db.carteraConciliacionFactura.aggregate({
          where: abiertas,
          _sum: { saldoSiesa: true },
          _count: true,
        }),
        db.carteraConciliacionFactura.aggregate({
          where: { ...abiertas, fechaVencimiento: { lt: ahora } },
          _sum: { saldoSiesa: true },
        }),
        db.carteraConciliacionFactura.aggregate({
          where: { ...abiertas, fechaVencimiento: { gte: ahora, lte: limitePorVencer } },
          _sum: { saldoSiesa: true },
        }),
        db.carteraConciliacionFactura.aggregate({
          where: { ...abiertas, fechaVencimiento: { gt: limitePorVencer } },
          _sum: { saldoSiesa: true },
        }),
        db.carteraConciliacionFactura.groupBy({ by: ["terceroRowId"], where: abiertas }),
        db.carteraConciliacionSincronizacion.findFirst({
          where: { tenantId, estado: "OK" },
          orderBy: { iniciadaEn: "desc" },
        }),
        db.carteraConciliacionSincronizacion.findFirst({
          where: {
            tenantId,
            estado: "EN_CURSO",
            iniciadaEn: { gte: new Date(ahora.getTime() - VENTANA_EN_CURSO_MS) },
          },
          select: { id: true },
        }),
      ]);

    // Lo aplicado que todavía descuenta, por factura de la página.
    const aplicacionesPagina = filas.length
      ? await db.carteraConciliacionAplicacion.findMany({
          where: {
            tenantId,
            facturaId: { in: filas.map((f) => f.id) },
            estado: { in: ["LISTA_PARA_SIESA", "MARCADA_EN_SIESA"] },
          },
          select: { facturaId: true, estado: true, valorAplicado: true, saldoSiesaAlMarcar: true },
        })
      : [];
    const descuentosPorFactura = new Map<string, AplicacionParaSaldo[]>();
    for (const a of aplicacionesPagina) {
      const lista = descuentosPorFactura.get(a.facturaId) ?? [];
      lista.push({
        estado: a.estado,
        valorAplicado: aNumero(a.valorAplicado),
        saldoSiesaAlMarcar: a.saldoSiesaAlMarcar == null ? null : aNumero(a.saldoSiesaAlMarcar),
      });
      descuentosPorFactura.set(a.facturaId, lista);
    }

    const items = filas.map((f) => {
      const saldo = aNumero(f.saldoSiesa);
      const apps = descuentosPorFactura.get(f.id) ?? [];
      // Estado/mora solo tienen sentido en filas abiertas: con la MISMA regla
      // que la cartera en vivo (clasificarMonto).
      const c =
        f.estadoSiesa === "ABIERTA" ? clasificarMonto(saldo, f.fechaVencimiento, null) : null;
      return {
        id: f.id,
        siesaRowId: f.siesaRowId,
        terceroRowId: f.terceroRowId,
        terceroNit: f.terceroNit,
        terceroNombre: f.terceroNombre,
        tipoDocto: f.tipoDocto,
        prefijo: f.prefijo,
        consecutivo: f.consecutivo,
        nroCuota: f.nroCuota,
        fechaDocumento: f.fechaDocumento,
        fechaVencimiento: f.fechaVencimiento,
        monedaDocumento: f.monedaDocumento,
        saldoSiesa: saldo,
        descuentoPorReflejar: descuentoPorReflejar(apps),
        saldoPorConciliar: f.estadoSiesa === "ABIERTA" ? saldoPorConciliar(saldo, apps) : 0,
        estadoSiesa: f.estadoSiesa,
        canceladaEnSiesa: f.canceladaEnSiesa,
        sincronizadoEn: f.sincronizadoEn,
        estado: c?.estado ?? null,
        diasMora: c?.diasMora ?? 0,
      };
    });

    return res.json({
      disponible: true,
      items,
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      resumen: {
        facturas: totalAbiertas._count,
        clientes: clientes.length,
        saldoTotal: aNumero(totalAbiertas._sum.saldoSiesa),
        vencido: aNumero(vencido._sum.saldoSiesa),
        porVencer: aNumero(porVencer._sum.saldoSiesa),
        alDia: aNumero(alDia._sum.saldoSiesa),
      },
      ultimaSincronizacion: ultima
        ? {
            id: ultima.id,
            iniciadaEn: ultima.iniciadaEn,
            finalizadaEn: ultima.finalizadaEn,
            ejecutadoPorNombre: ultima.ejecutadoPorNombre,
            filasAbiertas: ultima.filasAbiertas,
            creadas: ultima.creadas,
            actualizadas: ultima.actualizadas,
            canceladas: ultima.canceladas,
            saldoCero: ultima.saldoCero,
            fueraDelFiltro: ultima.fueraDelFiltro,
            noEncontradas: ultima.noEncontradas,
            saldoTotal: aNumero(ultima.saldoTotal),
          }
        : null,
      sincronizacionEnCurso: enCurso !== null,
    });
  } catch (error) {
    console.error("Error al listar la copia de cartera de conciliación:", error);
    return res.status(500).json({ message: "Error al consultar la copia de cartera." });
  }
};

/**
 * POST /conciliacion-cartera/sincronizar — refresca la copia desde SIESA
 * (solo lectura) y confirma los pagos enviados que SIESA ya registró.
 * Una sola sincronización por tenant a la vez.
 */
export const sincronizarCartera = async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const db = req.tenantPrisma!;
  let sincronizacionId: string | null = null;

  const cerrarConError = async (mensaje: string) => {
    if (!sincronizacionId) return;
    try {
      await db.carteraConciliacionSincronizacion.updateMany({
        where: { id: sincronizacionId, tenantId },
        data: { estado: "ERROR", finalizadaEn: new Date(), error: mensaje.slice(0, 500) },
      });
    } catch (e) {
      console.error("No se pudo registrar el error de la sincronización de cartera:", e);
    }
  };

  try {
    const ciaId = await resolverCiaSiesa(tenantId);
    if (ciaId === null) return res.status(400).json({ message: MOTIVO_SIN_CIA });

    // Reclama la sincronización y verifica que nadie más la tenga: si dos
    // peticiones compiten, gana la de menor (iniciadaEn, id) y la otra se retira.
    const registro = await db.carteraConciliacionSincronizacion.create({
      data: {
        tenantId,
        estado: "EN_CURSO",
        ejecutadoPorId: req.user!.id,
        ejecutadoPorNombre: req.user!.nombre,
      },
    });
    sincronizacionId = registro.id;

    const competidora = await db.carteraConciliacionSincronizacion.findFirst({
      where: {
        tenantId,
        estado: "EN_CURSO",
        id: { not: registro.id },
        iniciadaEn: { gte: new Date(Date.now() - VENTANA_EN_CURSO_MS) },
        OR: [
          { iniciadaEn: { lt: registro.iniciadaEn } },
          { iniciadaEn: registro.iniciadaEn, id: { lt: registro.id } },
        ],
      },
      select: { id: true },
    });
    if (competidora) {
      await cerrarConError("Otra sincronización ya estaba en curso.");
      return res.status(409).json({
        message: "Ya hay una sincronización de cartera en curso. Inténtalo en un momento.",
      });
    }

    const [filasCopia, excluidosRows] = await Promise.all([
      db.carteraConciliacionFactura.findMany({ where: { tenantId } }),
      db.carteraConciliacionTerceroExcluido.findMany({
        where: { tenantId },
        select: { terceroRowId: true },
      }),
    ]);
    const existentes: CopiaExistente[] = filasCopia.map((f) => ({
      id: f.id,
      siesaRowId: f.siesaRowId,
      terceroRowId: f.terceroRowId,
      terceroNit: f.terceroNit,
      terceroNombre: f.terceroNombre,
      tipoDocto: f.tipoDocto,
      prefijo: f.prefijo,
      consecutivo: f.consecutivo,
      nroCuota: f.nroCuota,
      fechaDocumento: f.fechaDocumento,
      fechaVencimiento: f.fechaVencimiento,
      monedaDocumento: f.monedaDocumento,
      saldoSiesa: aNumero(f.saldoSiesa),
      estadoSiesa: f.estadoSiesa,
      canceladaEnSiesa: f.canceladaEnSiesa,
    }));
    const excluidos = new Set(excluidosRows.map((e) => e.terceroRowId));

    // SIESA: solo lectura.
    const abiertas = await leerFacturasVentaAbiertasSiesa(ciaId);
    const entrada = { existentes, abiertas, excluidos };
    const estadoConocidas = await leerEstadoFilasSiesa(ciaId, rowIdsAConsultar(entrada));
    const plan = planificarSincronizacion({ ...entrada, estadoConocidas });

    const ahora = new Date();
    const { resumen } = plan;
    const id = registro.id;

    let reflejadas = 0;
    await db.$transaction(
      async (tx) => {
        for (const lote of trocear(plan.crear, LOTE_ESCRITURA)) {
          await tx.carteraConciliacionFactura.createMany({
            data: lote.map((f) => ({
              tenantId,
              siesaRowId: f.siesaRowId,
              terceroRowId: f.terceroRowId,
              terceroNit: f.terceroNit,
              terceroNombre: f.terceroNombre,
              tipoDocto: f.tipoDocto,
              prefijo: f.prefijo,
              consecutivo: f.consecutivo,
              nroCuota: f.nroCuota,
              fechaDocumento: f.fechaDocumento,
              fechaVencimiento: f.fechaVencimiento,
              monedaDocumento: f.monedaDocumento,
              saldoSiesa: f.saldo,
              estadoSiesa: "ABIERTA",
              sincronizadoEn: ahora,
            })),
          });
        }

        for (const { id: filaId, cambios } of plan.actualizar) {
          await tx.carteraConciliacionFactura.updateMany({
            where: { id: filaId, tenantId },
            data: { ...cambios, sincronizadoEn: ahora },
          });
        }

        for (const lote of trocear(plan.confirmarSinCambios, 1000)) {
          await tx.carteraConciliacionFactura.updateMany({
            where: { tenantId, id: { in: lote } },
            data: { sincronizadoEn: ahora },
          });
        }

        reflejadas = await confirmarReflejados(tx, tenantId, req.user!.id);

        await tx.carteraConciliacionSincronizacion.updateMany({
          where: { id, tenantId },
          data: {
            estado: "OK",
            finalizadaEn: new Date(),
            filasAbiertas: resumen.filasAbiertas,
            creadas: resumen.creadas,
            actualizadas: resumen.actualizadas,
            sinCambios: resumen.sinCambios,
            canceladas: resumen.canceladas,
            saldoCero: resumen.saldoCero,
            fueraDelFiltro: resumen.fueraDelFiltro,
            noEncontradas: resumen.noEncontradas,
            saldoTotal: resumen.saldoTotal,
          },
        });

        await tx.auditoria.create({
          data: {
            tenantId,
            usuarioId: req.user!.id,
            accion: "CARTERA_SINCRONIZADA",
            detalle: `${req.user!.nombre} sincronizó la copia de cartera de clientes desde SIESA: ${resumen.filasAbiertas} facturas abiertas (${resumen.creadas} nuevas, ${resumen.actualizadas} actualizadas, ${resumen.canceladas} canceladas, ${resumen.saldoCero} con saldo cero, ${resumen.fueraDelFiltro} fuera del filtro, ${resumen.noEncontradas} no encontradas).`,
            entidadTipo: "CarteraConciliacionSincronizacion",
            entidadId: id,
            datosNuevos: JSON.stringify(resumen),
          },
        });
      },
      { timeout: 120_000, maxWait: 10_000 },
    );

    return res.json({ ok: true, sincronizacionId: id, resumen: { ...resumen, reflejadas } });
  } catch (error) {
    console.error("Error al sincronizar la copia de cartera de conciliación:", error);
    const respuestaSiesa = respuestaErrorSiesa(error);
    await cerrarConError(respuestaSiesa ? respuestaSiesa.message : nombreDeError(error));
    if (respuestaSiesa) {
      return res.status(respuestaSiesa.status).json({ message: respuestaSiesa.message });
    }
    return res.status(500).json({ message: "Error al sincronizar la copia de cartera." });
  }
};
