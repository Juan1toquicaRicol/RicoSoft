import { Response } from "express";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";
import { resolverCiaSiesa } from "../../lib/siesa-tenant";
import { clasificarMonto } from "../../domain/creditos/clasificacion";
import { descuentoSuperaSaldo, observarReflejo } from "../../domain/creditos/conciliacion-saldo";
import { aNumero, cargarFacturasAbiertas } from "./conciliacion-cartera.datos";

/**
 * GET /conciliacion-cartera/clientes — la copia de trabajo AGRUPADA POR CLIENTE,
 * con la misma distribución que Créditos > Cartera Siesa (KPIs, filtro por
 * estado, búsqueda, cliente con desglose y documentos). Cada documento añade lo
 * propio de la conciliación: saldo por conciliar, lo aplicado sin verificar y la
 * observación del reflejo en SIESA.
 *
 * El estado (Al día / Por vencer / Vencido) y la mora se calculan con la MISMA
 * regla que la cartera en vivo (clasificarMonto) sobre el saldo OFICIAL de SIESA.
 * Todo se lee de la copia propia: no consulta a SIESA.
 */

const MOTIVO_SIN_CIA = "Este tenant no tiene una compañía de Siesa (siesaCiaId) configurada.";
const ESTADOS_VALIDOS = ["Al día", "Por vencer", "Vencido"];
const VENTANA_EN_CURSO_MS = 15 * 60 * 1000;

const RESUMEN_VACIO = {
  porRecaudar: 0,
  vencido: 0,
  porVencer: 0,
  alDia: 0,
  clientesEnMora: 0,
  clientes: 0,
  facturas: 0,
  descuentoPorReflejar: 0,
  saldoPorConciliar: 0,
  aplicacionesPorVerificar: 0,
  aplicacionesListas: 0,
};

export const listarClientes = async (req: AuthenticatedRequest, res: Response) => {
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

    const search =
      typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    const estadoPedido = typeof req.query.estado === "string" ? req.query.estado : "Todos";
    const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
    const pageSize = Math.min(
      100,
      Math.max(1, Number.parseInt(String(req.query.pageSize ?? "25"), 10) || 25),
    );

    const ahora = new Date();
    const [facturas, ultima, enCurso] = await Promise.all([
      cargarFacturasAbiertas(db, tenantId),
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

    // Cada documento, clasificado por su propia fecha sobre el saldo OFICIAL.
    const documentos = facturas.map((f) => {
      const c = clasificarMonto(f.saldoSiesaNum, f.fechaVencimiento, null, ahora);
      return {
        f,
        c,
        reflejo: observarReflejo({
          estadoSiesa: f.estadoSiesa,
          saldoSiesaActual: f.saldoSiesaNum,
          aplicaciones: f.aplicaciones,
        }),
        pendientesReflejo: f.aplicaciones.filter((a) => a.estado === "MARCADA_EN_SIESA").length,
      };
    });

    // KPIs de TODA la copia abierta (no de la página ni del filtro), como la cartera en vivo.
    const resumen = {
      porRecaudar: 0,
      vencido: 0,
      porVencer: 0,
      alDia: 0,
      clientesEnMora: 0,
      clientes: 0,
      facturas: documentos.length,
      descuentoPorReflejar: 0,
      saldoPorConciliar: 0,
      aplicacionesPorVerificar: 0,
      aplicacionesListas: 0,
    };
    const clientesEnMora = new Set<number>();
    const todosClientes = new Set<number>();
    for (const { f, c, pendientesReflejo } of documentos) {
      resumen.porRecaudar += f.saldoSiesaNum;
      resumen.vencido += c.vencido;
      resumen.porVencer += c.porVencer;
      resumen.alDia += c.alDia;
      resumen.descuentoPorReflejar += f.descuentoPorReflejar;
      resumen.saldoPorConciliar += f.saldoPorConciliar;
      resumen.aplicacionesPorVerificar += pendientesReflejo;
      resumen.aplicacionesListas += f.aplicaciones.filter(
        (a) => a.estado === "LISTA_PARA_SIESA",
      ).length;
      todosClientes.add(f.terceroRowId);
      if (c.vencido > 0) clientesEnMora.add(f.terceroRowId);
    }
    resumen.clientes = todosClientes.size;
    resumen.clientesEnMora = clientesEnMora.size;
    const redondear = (n: number) => Math.round(n * 100) / 100;
    resumen.porRecaudar = redondear(resumen.porRecaudar);
    resumen.vencido = redondear(resumen.vencido);
    resumen.porVencer = redondear(resumen.porVencer);
    resumen.alDia = redondear(resumen.alDia);
    resumen.descuentoPorReflejar = redondear(resumen.descuentoPorReflejar);
    resumen.saldoPorConciliar = redondear(resumen.saldoPorConciliar);

    // Consolidación por cliente.
    interface ClienteAgregado {
      terceroRowId: number;
      cliente: string;
      nit: string | null;
      saldo: number;
      saldoPorConciliar: number;
      descuentoPorReflejar: number;
      vencido: number;
      porVencer: number;
      alDia: number;
      proximoVencimiento: Date;
      diasMora: number;
      aplicacionesPorVerificar: number;
      documentos: typeof documentos;
    }
    const porCliente = new Map<number, ClienteAgregado>();
    for (const d of documentos) {
      const { f, c } = d;
      const actual = porCliente.get(f.terceroRowId);
      if (!actual) {
        porCliente.set(f.terceroRowId, {
          terceroRowId: f.terceroRowId,
          cliente: f.terceroNombre || "Sin nombre",
          nit: f.terceroNit,
          saldo: f.saldoSiesaNum,
          saldoPorConciliar: f.saldoPorConciliar,
          descuentoPorReflejar: f.descuentoPorReflejar,
          vencido: c.vencido,
          porVencer: c.porVencer,
          alDia: c.alDia,
          proximoVencimiento: f.fechaVencimiento,
          diasMora: c.diasMora,
          aplicacionesPorVerificar: d.pendientesReflejo,
          documentos: [d],
        });
      } else {
        actual.saldo += f.saldoSiesaNum;
        actual.saldoPorConciliar += f.saldoPorConciliar;
        actual.descuentoPorReflejar += f.descuentoPorReflejar;
        actual.vencido += c.vencido;
        actual.porVencer += c.porVencer;
        actual.alDia += c.alDia;
        actual.aplicacionesPorVerificar += d.pendientesReflejo;
        if (f.fechaVencimiento < actual.proximoVencimiento) {
          actual.proximoVencimiento = f.fechaVencimiento;
        }
        if (c.diasMora > actual.diasMora) actual.diasMora = c.diasMora;
        actual.documentos.push(d);
      }
    }

    let clientes = [...porCliente.values()].map((c) => ({
      ...c,
      estado: c.vencido > 0 ? "Vencido" : c.porVencer > 0 ? "Por vencer" : "Al día",
    }));
    if (search) {
      clientes = clientes.filter(
        (c) =>
          c.cliente.toLowerCase().includes(search) || (c.nit || "").toLowerCase().includes(search),
      );
    }
    if (ESTADOS_VALIDOS.includes(estadoPedido)) {
      clientes = clientes.filter((c) => c.estado === estadoPedido);
    }
    clientes.sort((a, b) => b.vencido - a.vencido || b.saldo - a.saldo);

    const total = clientes.length;
    const items = clientes.slice((page - 1) * pageSize, page * pageSize).map((c) => ({
      terceroRowId: c.terceroRowId,
      cliente: c.cliente,
      nit: c.nit,
      saldo: redondear(c.saldo),
      saldoPorConciliar: redondear(c.saldoPorConciliar),
      descuentoPorReflejar: redondear(c.descuentoPorReflejar),
      vencido: redondear(c.vencido),
      porVencer: redondear(c.porVencer),
      alDia: redondear(c.alDia),
      diasMora: c.diasMora,
      vence: c.proximoVencimiento,
      estado: c.estado,
      aplicacionesPorVerificar: c.aplicacionesPorVerificar,
      documentos: c.documentos
        .sort(
          (a, b) =>
            a.f.fechaVencimiento.getTime() - b.f.fechaVencimiento.getTime() ||
            (a.f.consecutivo ?? 0) - (b.f.consecutivo ?? 0),
        )
        .map(({ f, c: cls, reflejo }) => ({
          id: f.id,
          tipoDocto: f.tipoDocto,
          prefijo: f.prefijo,
          consecutivo: f.consecutivo,
          nroCuota: f.nroCuota,
          fecha: f.fechaDocumento,
          vence: f.fechaVencimiento,
          monedaDocumento: f.monedaDocumento,
          saldo: f.saldoSiesaNum,
          saldoPorConciliar: f.saldoPorConciliar,
          descuentoPorReflejar: f.descuentoPorReflejar,
          descuentoSuperaSaldo: descuentoSuperaSaldo(f.saldoSiesaNum, f.aplicaciones),
          diasMora: cls.diasMora,
          estado: cls.estado,
          reflejo,
        })),
    }));

    return res.json({
      disponible: true,
      items,
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      resumen,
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
    console.error("Error al listar la copia de cartera por cliente:", error);
    return res.status(500).json({ message: "Error al consultar la copia de cartera." });
  }
};
