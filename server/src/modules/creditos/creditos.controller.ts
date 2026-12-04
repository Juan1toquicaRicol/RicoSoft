import { Response } from "express";
import { prisma } from "../../config/prisma";
import { CreditoCliente, Prisma } from "@prisma/client";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";
import {
  leerSaldosAbiertosSiesa,
  leerDetalleFacturaCliente,
} from "../integraciones-siesa/siesa-financiero.service";
import { leerIndicadorCreditoSiesa } from "../integraciones-siesa/siesa-credito.service";
import {
  leerClienteSiesa,
  leerPedidosPendientesCliente,
} from "../integraciones-siesa/siesa-clientes.service";
import {
  clasificarMonto,
  calcularResumenCartera,
  DIAS_ALERTA_POR_VENCER,
} from "../../domain/creditos/clasificacion";
import { construirDocumentosCartera } from "../../domain/creditos/documentos-cartera";
import type { SaldoAbiertoSiesa } from "../integraciones-siesa/siesa-financiero.service";

const ESTADOS_VALIDOS = ["Al día", "Por vencer", "Vencido", "Paz y Salvo"];
const ESTADOS_FILTRO_VALIDOS = [...ESTADOS_VALIDOS, "Todos"];

/**
 * Deriva el estado del crédito a partir del saldo y la fecha de vencimiento
 * — usado SOLO al escribir (crear/pago), para fijar el valor inicial que
 * queda guardado en BD. La lectura (listarCreditos/serializar) NUNCA confía
 * en este valor guardado: siempre lo recalcula en el momento, para que un
 * crédito no quede con una etiqueta obsoleta si nadie vuelve a tocarlo (ver
 * domain/creditos/clasificacion.ts).
 */
function calcularEstado(saldo: number, vence: Date): string {
  return clasificarMonto(saldo, vence, null).estado;
}

/** Serializa un crédito con su clasificación financiera SIEMPRE recalculada
 * en el momento de la lectura (vencido/porVencer/alDia/diasMora/estado) —
 * nunca se confía en el `estado` guardado salvo cuando es "Paz y Salvo"
 * (cierre formal explícito, ver clasificarMonto). */
function serializar(c: CreditoCliente) {
  const clasificacion = clasificarMonto(Number(c.saldo), c.vence, c.estado);
  return {
    ...c,
    cupo: Number(c.cupo),
    saldo: Number(c.saldo),
    estado: clasificacion.estado,
    vencido: clasificacion.vencido,
    porVencer: clasificacion.porVencer,
    alDia: clasificacion.alDia,
    diasMora: clasificacion.diasMora,
  };
}

export const listarCreditos = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const creditos = await prisma.creditoCliente.findMany({
      where: { tenantId, eliminado: false },
      orderBy: { vence: "asc" },
      take: 1000, // límite de seguridad temporal; falta paginación real (ver auditoría)
    });

    let serializados = creditos.map(serializar);

    // El filtro de estado se aplica sobre el estado RECALCULADO (nunca el
    // guardado), por la misma razón de staleness explicada arriba.
    const estadoFiltro = typeof req.query.estado === "string" ? req.query.estado : "Todos";
    if (ESTADOS_FILTRO_VALIDOS.includes(estadoFiltro) && estadoFiltro !== "Todos") {
      serializados = serializados.filter((c) => c.estado === estadoFiltro);
    }

    return res.json(serializados);
  } catch (error) {
    console.error("Error al listar créditos:", error);
    return res.status(500).json({ message: "Error al obtener los créditos." });
  }
};

/**
 * Resumen financiero (KPIs) del crédito manual: por recaudar, vencido, por
 * vencer, al día y clientes en mora — calculado en backend a partir de las
 * MISMAS filas y la misma función de clasificación que usa listarCreditos,
 * nunca una suma aproximada distinta en el frontend. Incluye también
 * cupoTotal/utilizacionPct (KPIs existentes, conservados — "cupo" es un
 * concepto propio del crédito manual, sin equivalente en Siesa, así que no
 * se elimina, solo deja de ser el KPI principal).
 */
export const obtenerResumenCreditos = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    // Agregaciones nativas en BD. Reglas idénticas a clasificarMonto: se excluye
    // "Paz y Salvo" y saldo <= 0; vencido = vence < ahora; por vencer = hasta
    // DIAS_ALERTA_POR_VENCER días; al día = más allá de esa ventana.
    const ahora = new Date();
    const limitePorVencer = new Date(
      ahora.getTime() + DIAS_ALERTA_POR_VENCER * 24 * 60 * 60 * 1000,
    );
    const pendientes = {
      tenantId,
      eliminado: false,
      estado: { not: "Paz y Salvo" },
      saldo: { gt: 0 },
    };
    const sumaSaldo = (vence?: Prisma.DateTimeFilter) =>
      prisma.creditoCliente.aggregate({
        where: { ...pendientes, ...(vence ? { vence } : {}) },
        _sum: { saldo: true },
      });

    const [porRecaudarAgg, vencidoAgg, porVencerAgg, alDiaAgg, clientesMora, cupoAgg] =
      await Promise.all([
        sumaSaldo(),
        sumaSaldo({ lt: ahora }),
        sumaSaldo({ gte: ahora, lte: limitePorVencer }),
        sumaSaldo({ gt: limitePorVencer }),
        prisma.creditoCliente.groupBy({
          by: ["cliente"],
          where: { ...pendientes, vence: { lt: ahora } },
        }),
        prisma.creditoCliente.aggregate({
          where: { tenantId, eliminado: false },
          _sum: { cupo: true },
        }),
      ]);

    const resumen = {
      porRecaudar: Number(porRecaudarAgg._sum.saldo ?? 0),
      vencido: Number(vencidoAgg._sum.saldo ?? 0),
      porVencer: Number(porVencerAgg._sum.saldo ?? 0),
      alDia: Number(alDiaAgg._sum.saldo ?? 0),
      clientesEnMora: clientesMora.length,
    };
    const cupoTotal = Number(cupoAgg._sum.cupo ?? 0);
    const utilizacionPct = cupoTotal > 0 ? Math.round((resumen.porRecaudar / cupoTotal) * 100) : 0;

    return res.json({ ...resumen, cupoTotal, utilizacionPct });
  } catch (error) {
    console.error("Error al calcular el resumen de créditos:", error);
    return res.status(500).json({ message: "Error al calcular el resumen de créditos." });
  }
};

/**
 * Cartera real por cliente, leída en vivo de Siesa (t353_co_saldo_abierto) —
 * a diferencia de CreditoCliente (cupo/saldo llevados a mano en RicoSoft,
 * hoy vacío en todos los tenants), esto es la cartera de verdad: la suma de
 * los saldos abiertos que cada tercero le debe a la compañía. Es de SOLO
 * LECTURA — nunca se escribe en Siesa, y no existe un endpoint de "registrar
 * pago" aquí porque el pago real se registra en Siesa, no en RicoSoft.
 * Paginado y con búsqueda server-side: un tenant real puede tener miles de
 * saldos abiertos (~2000 filas para RICOL), nunca se manda todo al frontend.
 */
const RESUMEN_VACIO = { porRecaudar: 0, vencido: 0, porVencer: 0, alDia: 0, clientesEnMora: 0 };
const ESTADOS_SIESA_VALIDOS = ["Al día", "Por vencer", "Vencido"];

export const listarCarteraSiesa = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { siesaCiaId: true },
    });
    if (!tenant?.siesaCiaId) {
      return res.json({
        disponible: false,
        motivo: "Este tenant no tiene una compañía de Siesa (siesaCiaId) configurada.",
        items: [],
        page: 1,
        pageSize: 25,
        total: 0,
        totalPages: 1,
        resumen: RESUMEN_VACIO,
      });
    }

    const search =
      typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    const estadoFiltro = typeof req.query.estado === "string" ? req.query.estado : "Todos";
    const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
    const pageSize = Math.min(
      100,
      Math.max(1, Number.parseInt(String(req.query.pageSize ?? "25"), 10) || 25),
    );

    const saldos = (await leerSaldosAbiertosSiesa(tenant.siesaCiaId)).filter((s) => s.saldo > 0);

    // Resumen (KPIs): calculado sobre CADA documento abierto individual, no
    // sobre un saldo ya consolidado por cliente — así una obligación
    // vencida y otra vigente del mismo cliente se clasifican cada una por
    // su propia fecha, en vez de que la más urgente "contamine" el total.
    // Refleja SIEMPRE la cartera completa (ignora el filtro de búsqueda),
    // igual que un encabezado ejecutivo.
    const resumen = calcularResumenCartera(
      saldos.map((s) => ({
        clave: s.terceroNit || s.terceroNombre || String(s.terceroRowId ?? "SIN_ID"),
        saldo: s.saldo,
        vence: s.vence,
      })),
    );

    // Consolidación por cliente para la tabla: un mismo cliente puede tener
    // varias facturas/documentos abiertos en t353 — cada uno se clasifica
    // primero por su propia fecha (clasificarMonto), y LUEGO se suman los
    // buckets ya clasificados. El saldo total sigue siendo la suma simple,
    // pero vencido/porVencer/alDia nunca se derivan de una sola fecha
    // "representativa" del conjunto.
    interface ClienteAgregado {
      cliente: string;
      nit: string | null;
      /** Tercero Siesa (f200_rowid): permite abrir el detalle de cartera del cliente. */
      clienteRowId: number | null;
      saldo: number;
      vencido: number;
      porVencer: number;
      alDia: number;
      proximoVencimiento: Date;
      diasMora: number;
      /** Saldos abiertos del cliente, para el detalle documento por documento. */
      saldos: SaldoAbiertoSiesa[];
    }
    const porCliente = new Map<string, ClienteAgregado>();
    for (const s of saldos) {
      const clave = s.terceroNit || s.terceroNombre || String(s.terceroRowId ?? "SIN_ID");
      const c = clasificarMonto(s.saldo, s.vence, null);
      const actual = porCliente.get(clave);
      if (!actual) {
        porCliente.set(clave, {
          cliente: s.terceroNombre || "Sin nombre",
          nit: s.terceroNit,
          clienteRowId: s.terceroRowId ?? null,
          saldo: s.saldo,
          vencido: c.vencido,
          porVencer: c.porVencer,
          alDia: c.alDia,
          proximoVencimiento: s.vence,
          diasMora: c.diasMora,
          saldos: [s],
        });
      } else {
        actual.saldos.push(s);
        actual.saldo += s.saldo;
        actual.vencido += c.vencido;
        actual.porVencer += c.porVencer;
        actual.alDia += c.alDia;
        if (s.vence < actual.proximoVencimiento) actual.proximoVencimiento = s.vence;
        if (c.diasMora > actual.diasMora) actual.diasMora = c.diasMora;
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
    if (ESTADOS_SIESA_VALIDOS.includes(estadoFiltro)) {
      clientes = clientes.filter((c) => c.estado === estadoFiltro);
    }
    clientes.sort((a, b) => b.vencido - a.vencido || b.saldo - a.saldo);

    const total = clientes.length;
    const pagina = clientes.slice((page - 1) * pageSize, page * pageSize);
    // `documentos`: detalle factura por factura del "Desglose de cartera".
    // Solo para los clientes de la página (nunca la cartera completa) y
    // armado con los saldos ya leídos arriba: no hay consulta extra a Siesa.
    const items = pagina.map((c) => ({
      cliente: c.cliente,
      nit: c.nit,
      clienteRowId: c.clienteRowId,
      saldo: c.saldo,
      vencido: c.vencido,
      porVencer: c.porVencer,
      alDia: c.alDia,
      diasMora: c.diasMora,
      vence: c.proximoVencimiento,
      estado: c.estado,
      documentos: construirDocumentosCartera(c.saldos),
    }));

    return res.json({
      disponible: true,
      items,
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      resumen,
    });
  } catch (error) {
    console.error("Error al leer la cartera de Siesa:", error);
    return res.json({
      disponible: false,
      motivo: "No fue posible conectar con Siesa en este momento. Intenta de nuevo más tarde.",
      items: [],
      page: 1,
      pageSize: 25,
      total: 0,
      totalPages: 1,
      resumen: RESUMEN_VACIO,
    });
  }
};

export const crearCredito = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { cliente, cupo, saldo, vence, estado } = req.body;

    if (!cliente || !vence) {
      return res.status(400).json({ message: "Cliente y fecha de vencimiento son obligatorios." });
    }
    const cupoNum = Number(cupo);
    const saldoNum = Number(saldo);
    if (!Number.isFinite(cupoNum) || cupoNum < 0 || !Number.isFinite(saldoNum) || saldoNum < 0) {
      return res.status(400).json({ message: "Cupo y saldo deben ser números no negativos." });
    }
    if (saldoNum > cupoNum) {
      return res.status(400).json({ message: "El saldo no puede ser mayor al cupo otorgado." });
    }

    const credito = await prisma.creditoCliente.create({
      data: {
        tenantId,
        cliente,
        cupo: cupoNum,
        saldo: saldoNum,
        vence: new Date(vence),
        estado: ESTADOS_VALIDOS.includes(estado)
          ? estado
          : calcularEstado(saldoNum, new Date(vence)),
      },
    });

    await prisma.auditoria.create({
      data: {
        tenantId,
        usuarioId: req.user!.id,
        accion: "CREDITO_CREADO",
        detalle: `${req.user!.nombre} registró un crédito para "${cliente}"`,
      },
    });

    return res.status(201).json(serializar(credito));
  } catch (error) {
    console.error("Error al crear crédito:", error);
    return res.status(500).json({ message: "Error al registrar el crédito." });
  }
};

export const actualizarCredito = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    const { saldo, estado } = req.body;

    const existente = await prisma.creditoCliente.findFirst({
      where: { id, tenantId, eliminado: false },
    });
    if (!existente) return res.status(404).json({ message: "Crédito no encontrado." });

    if (estado && !ESTADOS_VALIDOS.includes(estado)) {
      return res.status(400).json({ message: "Estado no válido." });
    }
    if (saldo !== undefined && (!Number.isFinite(Number(saldo)) || Number(saldo) < 0)) {
      return res.status(400).json({ message: "El saldo debe ser un número no negativo." });
    }

    const credito = await prisma.creditoCliente.update({
      where: { id },
      data: {
        ...(saldo !== undefined ? { saldo: Number(saldo) } : {}),
        ...(estado ? { estado } : {}),
      },
    });

    await prisma.auditoria.create({
      data: {
        tenantId,
        usuarioId: req.user!.id,
        accion: "CREDITO_EDITADO",
        detalle: `${req.user!.nombre} actualizó el crédito de "${credito.cliente}"`,
      },
    });

    return res.json(serializar(credito));
  } catch (error) {
    console.error("Error al actualizar crédito:", error);
    return res.status(500).json({ message: "Error al actualizar el crédito." });
  }
};

/**
 * Registra un abono al saldo pendiente del cliente (uso típico: Comercial
 * cobrando cartera). El saldo nunca queda negativo y el estado se recalcula
 * automáticamente según el saldo restante y la fecha de vencimiento.
 */
export const registrarPagoCredito = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    const { monto } = req.body;

    const montoNum = Number(monto);
    if (!Number.isFinite(montoNum) || montoNum <= 0) {
      return res
        .status(400)
        .json({ message: "El monto del pago debe ser un número mayor a cero." });
    }

    const credito = await prisma.creditoCliente.findFirst({
      where: { id, tenantId, eliminado: false },
    });
    if (!credito) return res.status(404).json({ message: "Crédito no encontrado." });

    const saldoActual = Number(credito.saldo);
    if (montoNum > saldoActual) {
      return res
        .status(400)
        .json({ message: "El monto del pago no puede ser mayor al saldo pendiente." });
    }

    // Decremento atómico condicionado al saldo REAL en BD en el momento del
    // UPDATE (no al valor leído arriba, que puede estar obsoleto): dos abonos
    // concurrentes sobre el mismo crédito, de otro modo, leerían el mismo
    // saldoActual y el segundo pisaría (lost update) el descuento del
    // primero. `updateMany` con `saldo: { gte: montoNum }` en el WHERE hace
    // que SQL Server evalúe esa condición contra el valor vigente de la fila
    // en el instante de la escritura — si el otro abono ya se aplicó y dejó
    // el saldo por debajo de este monto, count queda en 0 en vez de
    // sobre-restar.
    const resultado = await prisma.$transaction(async (tx) => {
      const { count } = await tx.creditoCliente.updateMany({
        where: { id, tenantId, eliminado: false, saldo: { gte: montoNum } },
        data: { saldo: { decrement: montoNum } },
      });
      if (count === 0) return null;

      const actual = await tx.creditoCliente.findUniqueOrThrow({ where: { id } });
      const nuevoSaldo = Number(actual.saldo);
      return tx.creditoCliente.update({
        where: { id },
        data: { estado: calcularEstado(nuevoSaldo, actual.vence) },
      });
    });

    if (!resultado) {
      return res.status(409).json({
        message:
          "El saldo cambió mientras se procesaba este pago (probablemente otro abono concurrente). Verifica el saldo actual e inténtalo de nuevo.",
      });
    }
    const actualizado = resultado;
    const nuevoSaldo = Number(actualizado.saldo);

    await prisma.auditoria.create({
      data: {
        tenantId,
        usuarioId: req.user!.id,
        accion: "CREDITO_PAGO_REGISTRADO",
        detalle: `${req.user!.nombre} registró un pago de ${montoNum.toLocaleString("es-CO")} para "${credito.cliente}" (saldo restante: ${nuevoSaldo.toLocaleString("es-CO")})`,
      },
    });

    return res.json(serializar(actualizado));
  } catch (error) {
    console.error("Error al registrar pago de crédito:", error);
    return res.status(500).json({ message: "Error al registrar el pago." });
  }
};

/**
 * Cierra formalmente el crédito como pagado en su totalidad ("paz y salvo"):
 * saldo en cero y un estado final distinto de los de flujo normal, para que
 * quede visible que el cliente recibió esa constancia.
 */
export const marcarPazYSalvoCredito = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;

    const credito = await prisma.creditoCliente.findFirst({
      where: { id, tenantId, eliminado: false },
    });
    if (!credito) return res.status(404).json({ message: "Crédito no encontrado." });

    const actualizado = await prisma.creditoCliente.update({
      where: { id },
      data: { saldo: 0, estado: "Paz y Salvo" },
    });

    await prisma.auditoria.create({
      data: {
        tenantId,
        usuarioId: req.user!.id,
        accion: "CREDITO_PAZ_Y_SALVO",
        detalle: `${req.user!.nombre} marcó paz y salvo para "${credito.cliente}"`,
      },
    });

    return res.json(serializar(actualizado));
  } catch (error) {
    console.error("Error al marcar paz y salvo:", error);
    return res.status(500).json({ message: "Error al marcar paz y salvo." });
  }
};

/**
 * Elimina (soft-delete) un crédito de cliente. No se borra de la base de
 * datos: se marca `eliminado` para conservar la trazabilidad y deja de
 * aparecer en el listado.
 */
export const eliminarCredito = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;

    const credito = await prisma.creditoCliente.findFirst({
      where: { id, tenantId, eliminado: false },
    });
    if (!credito) return res.status(404).json({ message: "Crédito no encontrado." });

    await prisma.creditoCliente.update({ where: { id }, data: { eliminado: true } });

    await prisma.auditoria.create({
      data: {
        tenantId,
        usuarioId: req.user!.id,
        accion: "CREDITO_ELIMINADO",
        detalle: `${req.user!.nombre} eliminó el crédito de "${credito.cliente}"`,
      },
    });

    return res.status(204).send();
  } catch (error) {
    console.error("Error al eliminar crédito:", error);
    return res.status(500).json({ message: "Error al eliminar el crédito." });
  }
};

/**
 * Cartera real de UN cliente (ficha 360, pestaña Cartera) — mismo servicio
 * que ya usa listarCarteraSiesa (leerSaldosAbiertosSiesa), solo que acotado
 * a un tercero puntual vía el filtro opcional agregado ahí. No es un
 * endpoint paralelo: es la misma fuente, con un WHERE adicional.
 */
export const obtenerCarteraCliente = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const clienteRowId = Number.parseInt(String(req.params.clienteRowId), 10);
    if (!Number.isInteger(clienteRowId)) {
      return res.status(400).json({ message: "clienteRowId inválido." });
    }

    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { siesaCiaId: true },
    });
    if (!tenant?.siesaCiaId) {
      return res.json({
        disponible: false,
        motivo: "Este tenant no tiene una compañía de Siesa (siesaCiaId) configurada.",
        items: [],
        resumen: RESUMEN_VACIO,
      });
    }

    const saldos = (await leerSaldosAbiertosSiesa(tenant.siesaCiaId, clienteRowId)).filter(
      (s) => s.saldo > 0,
    );
    const resumen = calcularResumenCartera(
      saldos.map((s) => ({
        clave: String(s.terceroRowId ?? clienteRowId),
        saldo: s.saldo,
        vence: s.vence,
      })),
    );

    // Mismos campos de antes (saldo, vence, diasMora, estado) + identificación
    // del documento (tipo, prefijo, consecutivo, cuota, fecha), ordenados
    // del vencimiento más antiguo al más reciente.
    const items = construirDocumentosCartera(saldos);

    return res.json({ disponible: true, items, resumen });
  } catch (error) {
    console.error("Error al leer la cartera del cliente desde Siesa:", error);
    return res.json({
      disponible: false,
      motivo: "No fue posible conectar con Siesa en este momento. Intenta de nuevo más tarde.",
      items: [],
      resumen: RESUMEN_VACIO,
    });
  }
};

/**
 * Estado de cuenta/cupo de UN cliente (Siesa, solo lectura): lo mismo que el análisis de
 * cliente del CRM. Cupo total = t201.f201_cupo_credito; cartera = saldos abiertos (t353);
 * pedidos = PDV aún no facturados (leerPedidosPendientesCliente); cupo disponible = cupo
 * total − cartera − pedidos. Verificado contra el CRM con RIMOPLASTICAS (200.000.000 −
 * 151.358.456 − 136.582.250 = −87.940.706) y JPLAST. Puede ser negativo si excede el cupo.
 * NO VERIFICADO: remisiones sin facturar, POS y cheques (en los casos probados eran $0).
 * Incluye los documentos abiertos para el estado de cuenta descargable. La compañía Siesa
 * sale del tenant autenticado; el cliente solo se resuelve dentro de ella.
 */
export const obtenerCupoCliente = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const clienteRowId = Number.parseInt(String(req.params.clienteRowId), 10);
    if (!Number.isInteger(clienteRowId)) {
      return res.status(400).json({ message: "clienteRowId inválido." });
    }
    const tenant = await prisma.tenant.findUnique({
      where: { id: req.user!.tenantId },
      select: { siesaCiaId: true },
    });
    if (!tenant?.siesaCiaId) {
      return res.json({
        disponible: false,
        motivo: "Este tenant no tiene una compañía de Siesa (siesaCiaId) configurada.",
      });
    }
    const cliente = await leerClienteSiesa(tenant.siesaCiaId, clienteRowId);
    if (!cliente) {
      return res.json({ disponible: false, motivo: "El cliente no existe en Siesa." });
    }
    const [saldosLeidos, pedidos] = await Promise.all([
      leerSaldosAbiertosSiesa(tenant.siesaCiaId, clienteRowId),
      leerPedidosPendientesCliente(tenant.siesaCiaId, clienteRowId),
    ]);
    const saldosCliente = saldosLeidos.filter(
      (s) => s.terceroRowId === clienteRowId && s.saldo > 0,
    );
    const carteraTotal = saldosCliente.reduce((acc, s) => acc + s.saldo, 0);
    const carteraVencida = saldosCliente.reduce(
      (acc, s) => acc + clasificarMonto(s.saldo, s.vence, null).vencido,
      0,
    );
    return res.json({
      disponible: true,
      nombre: cliente.razonSocial,
      nit: cliente.nit,
      cupoCredito: cliente.cupoCredito,
      carteraTotal,
      carteraVencida,
      carteraDocumentos: saldosCliente.length,
      pedidosPendientes: pedidos,
      cupoDisponible: cliente.cupoCredito - carteraTotal - pedidos.valor,
      bloqueadoCupo: cliente.bloqueadoCupo,
      bloqueadoMora: cliente.bloqueadoMora,
      bloqueadoEstado: cliente.bloqueadoEstado,
      documentos: construirDocumentosCartera(saldosCliente),
    });
  } catch (error) {
    console.error("Error leyendo el estado de cuenta del cliente en Siesa:", error);
    return res.status(500).json({ message: "No se pudo leer el estado de cuenta del cliente." });
  }
};

/**
 * Detalle (líneas) de una factura abierta de UN cliente: GET
 * /creditos/clientes/:clienteRowId/documentos/detalle?tipo=FVE&prefijo=&consecutivo=32413.
 * La compañía Siesa sale del tenant autenticado y la factura debe ser del cliente indicado.
 */
export const obtenerDetalleDocumentoCliente = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const clienteRowId = Number.parseInt(String(req.params.clienteRowId), 10);
    const consecutivo = Number.parseInt(String(req.query.consecutivo ?? ""), 10);
    const tipo = typeof req.query.tipo === "string" ? req.query.tipo.trim() : "";
    const prefijo = typeof req.query.prefijo === "string" ? req.query.prefijo.trim() : "";
    if (!Number.isInteger(clienteRowId) || !Number.isInteger(consecutivo) || !tipo) {
      return res
        .status(400)
        .json({ message: "Cliente, tipo y consecutivo del documento son obligatorios." });
    }
    if (tipo.length > 10 || prefijo.length > 10) {
      return res.status(400).json({ message: "Tipo o prefijo de documento inválido." });
    }
    const tenant = await prisma.tenant.findUnique({
      where: { id: req.user!.tenantId },
      select: { siesaCiaId: true },
    });
    if (!tenant?.siesaCiaId) {
      return res.json({
        disponible: false,
        motivo: "Este tenant no tiene una compañía de Siesa (siesaCiaId) configurada.",
      });
    }
    const detalle = await leerDetalleFacturaCliente(tenant.siesaCiaId, clienteRowId, {
      tipoDocto: tipo,
      prefijo,
      consecutivo,
    });
    if (!detalle) {
      return res.json({
        disponible: false,
        motivo: "Este documento no es una factura de venta; no tiene detalle de líneas.",
      });
    }
    return res.json({ disponible: true, ...detalle });
  } catch (error) {
    console.error("Error leyendo el detalle de la factura en Siesa:", error);
    return res.status(500).json({ message: "No se pudo leer el detalle de la factura." });
  }
};

/**
 * Indicador de crédito de UN cliente (ficha 360, pestaña Crédito) —
 * t9896_pdv_clientes_analisis, un SNAPSHOT (no la cartera viva, esa es
 * t353/obtenerCarteraCliente). Se lee de Siesa y se persiste como cache en
 * IndicadorCreditoCliente con `actualizadoEn`, que la UI debe mostrar
 * siempre junto al dato — nunca se presenta como si fuera tiempo real.
 * Confirmado contra la instancia real: t9896 puede estar completamente vacía
 * (sin filas) si Siesa/PDV nunca la pobló — en ese caso se devuelve
 * `disponible: false` explícito, nunca se inventa un indicador en ceros.
 */
export const obtenerIndicadorCreditoCliente = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const clienteRowId = Number.parseInt(String(req.params.clienteRowId), 10);
    if (!Number.isInteger(clienteRowId)) {
      return res.status(400).json({ message: "clienteRowId inválido." });
    }

    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { siesaCiaId: true },
    });
    if (!tenant?.siesaCiaId) {
      return res.json({
        disponible: false,
        motivo: "Este tenant no tiene una compañía de Siesa (siesaCiaId) configurada.",
      });
    }

    const indicador = await leerIndicadorCreditoSiesa(tenant.siesaCiaId, clienteRowId);
    if (!indicador) {
      return res.json({
        disponible: false,
        motivo: "Siesa no tiene análisis crediticio (t9896) registrado para este cliente todavía.",
      });
    }

    const guardado = await req.tenantPrisma!.indicadorCreditoCliente.upsert({
      where: { tenantId_clienteRowId: { tenantId, clienteRowId } },
      create: {
        tenantId,
        clienteRowId,
        cupoCredito: indicador.cupoCredito,
        disponible: indicador.disponible,
        carteraCorriente: indicador.carteraCorriente,
        carteraVencida: indicador.carteraVencida,
        diasPromedioVencido: indicador.diasPromedioVencido,
        diasPromedioPago: indicador.diasPromedioPago,
        bloquearCupo: indicador.bloquearCupo,
        bloquearMora: indicador.bloquearMora,
        bloquear: indicador.bloquear,
      },
      update: {
        cupoCredito: indicador.cupoCredito,
        disponible: indicador.disponible,
        carteraCorriente: indicador.carteraCorriente,
        carteraVencida: indicador.carteraVencida,
        diasPromedioVencido: indicador.diasPromedioVencido,
        diasPromedioPago: indicador.diasPromedioPago,
        bloquearCupo: indicador.bloquearCupo,
        bloquearMora: indicador.bloquearMora,
        bloquear: indicador.bloquear,
        actualizadoEn: new Date(),
      },
    });

    return res.json({
      disponible: true,
      cupoCredito: Number(guardado.cupoCredito),
      disponibleCredito: Number(guardado.disponible),
      carteraCorriente: Number(guardado.carteraCorriente),
      carteraVencida: Number(guardado.carteraVencida),
      diasPromedioVencido: guardado.diasPromedioVencido,
      diasPromedioPago: guardado.diasPromedioPago,
      bloquearCupo: guardado.bloquearCupo,
      bloquearMora: guardado.bloquearMora,
      bloquear: guardado.bloquear,
      origenDato: guardado.origenDato,
      actualizadoEn: guardado.actualizadoEn,
    });
  } catch (error) {
    console.error("Error al obtener el indicador de crédito del cliente:", error);
    return res.status(500).json({ message: "Error al obtener el indicador de crédito." });
  }
};
