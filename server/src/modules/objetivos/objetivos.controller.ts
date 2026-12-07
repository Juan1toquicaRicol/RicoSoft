import { Response } from "express";
import { Prisma, Objetivo } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";
import { TenantPrisma } from "../../lib/tenant-prisma";
import {
  leerVentasRangoSiesa,
  leerKilosRangoSiesa,
  leerVentasPorVendedorRangoSiesa,
  leerKilosPorVendedorRangoSiesa,
  leerCatalogoVendedoresSiesa,
  leerProductosVendidosRangoSiesa,
} from "../integraciones-siesa/siesa-ventas.service";
import { conClasificacionSiesa } from "../integraciones-siesa/siesa-clasificacion-items.service";
import { resumirProductosVendidos } from "../../lib/objetivos-productos";
import {
  calcularCumplimiento,
  calcularRangoComparativoAnual,
  calcularComparativoAnual,
  calcularRitmo,
} from "../../lib/objetivos-calculo";

const NIVELES_VALIDOS = ["EMPRESA", "VENDEDOR"];
const TIPOS_PERIODO_VALIDOS = ["MENSUAL", "TRIMESTRAL", "ANUAL", "PERSONALIZADO"];
const ESTADOS_VALIDOS = ["BORRADOR", "ACTIVO", "CANCELADO"];

async function resolverCiaSiesa(tenantId: string) {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { siesaCiaId: true },
  });
  return tenant?.siesaCiaId ?? null;
}

function serializar(o: Objetivo) {
  return {
    ...o,
    metaValor: o.metaValor != null ? Number(o.metaValor) : null,
    metaVolumenKg: o.metaVolumenKg != null ? Number(o.metaVolumenKg) : null,
    metaInventario: o.metaInventario != null ? Number(o.metaInventario) : null,
    /// "CERRADO" se deriva en lectura, nunca se persiste — ver comentario
    /// del campo `estado` en schema.prisma. fechaFin es INCLUSIVE (día
    /// completo): comparar contra fechaFin+1 día, no contra fechaFin
    /// directo, porque fechaFin se guarda como medianoche UTC de ese día —
    /// comparar sin el +1 marcaría CERRADO desde la medianoche que ABRE el
    /// último día, no la que lo cierra.
    estadoDerivado:
      o.estado === "ACTIVO" && new Date(o.fechaFin).getTime() + 24 * 60 * 60 * 1000 <= Date.now()
        ? "CERRADO"
        : o.estado,
  };
}

export const listarObjetivos = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { nivel, anio, estado, vendedorSiesaRowId } = req.query;
    const where: Prisma.ObjetivoWhereInput = { tenantId, eliminado: false };
    if (typeof nivel === "string" && NIVELES_VALIDOS.includes(nivel)) where.nivel = nivel;
    if (typeof anio === "string" && anio) {
      const anioNum = Number(anio);
      if (!Number.isInteger(anioNum)) {
        return res.status(400).json({ message: "El año no es válido." });
      }
      where.anio = anioNum;
    }
    if (typeof estado === "string" && ESTADOS_VALIDOS.includes(estado)) where.estado = estado;
    if (typeof vendedorSiesaRowId === "string" && vendedorSiesaRowId) {
      const vendedorNum = Number(vendedorSiesaRowId);
      if (!Number.isInteger(vendedorNum)) {
        return res.status(400).json({ message: "El vendedor no es válido." });
      }
      where.vendedorSiesaRowId = vendedorNum;
    }

    const objetivos = await req.tenantPrisma!.objetivo.findMany({
      where,
      orderBy: { fechaInicio: "desc" },
      take: 500,
    });
    return res.json(objetivos.map(serializar));
  } catch (error) {
    console.error("Error al listar objetivos:", error);
    return res.status(500).json({ message: "Error al obtener objetivos." });
  }
};

export const obtenerObjetivo = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    const objetivo = await req.tenantPrisma!.objetivo.findFirst({
      where: { id, tenantId, eliminado: false },
    });
    if (!objetivo) return res.status(404).json({ message: "Objetivo no encontrado." });
    return res.json(serializar(objetivo));
  } catch (error) {
    console.error("Error al obtener objetivo:", error);
    return res.status(500).json({ message: "Error al obtener el objetivo." });
  }
};

/**
 * Resumen ejecutivo de un objetivo: meta vs. real, % cumplimiento,
 * faltante, comparativo contra el mismo rango del año anterior, y ritmo +
 * proyección lineal. Las 4 lecturas a Siesa (rango actual valor/kilos,
 * rango anterior valor/kilos) van en paralelo — mismo patrón que
 * gerencial.controller.ts.
 */
export const obtenerResumenObjetivo = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    const objetivo = await req.tenantPrisma!.objetivo.findFirst({
      where: { id, tenantId, eliminado: false },
    });
    if (!objetivo) return res.status(404).json({ message: "Objetivo no encontrado." });

    const siesaCiaId = await resolverCiaSiesa(tenantId);
    if (!siesaCiaId) {
      return res.json({
        disponible: false,
        motivo: "Este tenant no tiene una compañía de Siesa (siesaCiaId) configurada.",
      });
    }

    const vendedorSiesaRowId = objetivo.nivel === "VENDEDOR" ? objetivo.vendedorSiesaRowId : null;
    const hoy = new Date();
    const { rangoActual, rangoAnterior } = calcularRangoComparativoAnual(
      objetivo.fechaInicio,
      objetivo.fechaFin,
      hoy,
    );

    const [ventaActual, kilosActual, ventaAnterior, kilosAnterior] = await Promise.all([
      leerVentasRangoSiesa(siesaCiaId, rangoActual.desde, rangoActual.hasta, vendedorSiesaRowId),
      leerKilosRangoSiesa(siesaCiaId, rangoActual.desde, rangoActual.hasta, vendedorSiesaRowId),
      leerVentasRangoSiesa(
        siesaCiaId,
        rangoAnterior.desde,
        rangoAnterior.hasta,
        vendedorSiesaRowId,
      ),
      leerKilosRangoSiesa(siesaCiaId, rangoAnterior.desde, rangoAnterior.hasta, vendedorSiesaRowId),
    ]);

    const metaValor = objetivo.metaValor != null ? Number(objetivo.metaValor) : null;
    const metaVolumenKg = objetivo.metaVolumenKg != null ? Number(objetivo.metaVolumenKg) : null;

    const cumplimiento = calcularCumplimiento(
      metaValor,
      ventaActual.neto,
      metaVolumenKg,
      kilosActual.kilos,
    );
    const comparativo = calcularComparativoAnual(ventaActual.neto, ventaAnterior.neto);
    const comparativoVolumen = calcularComparativoAnual(kilosActual.kilos, kilosAnterior.kilos);
    const ritmo =
      metaValor != null && metaValor > 0
        ? calcularRitmo(objetivo.fechaInicio, objetivo.fechaFin, hoy, ventaActual.neto, metaValor)
        : null;

    return res.json({
      disponible: true,
      objetivo: serializar(objetivo),
      cumplimiento,
      comparativo,
      comparativoVolumen,
      ritmo,
    });
  } catch (error) {
    console.error("Error al calcular resumen del objetivo:", error);
    return res.status(500).json({ message: "Error al calcular el resumen del objetivo." });
  }
};

const LIMITE_PRODUCTOS_DEFECTO = 20;
const LIMITE_PRODUCTOS_MAXIMO = 100;
/** Quien ya ve costos y márgenes en Analítica puede verlos aquí; el resto ve solo ventas. */
const PERMISO_VER_COSTOS = "analitica.ver";

/**
 * Productos más vendidos dentro del rango del objetivo (mismo rango que el resumen: desde el
 * inicio hasta hoy o el fin, lo que ocurra primero), con cantidad, venta neta, participación,
 * costo, utilidad y margen reales de Siesa (solo lectura). En un objetivo VENDEDOR solo cuenta lo
 * facturado por ese vendedor. Costo/utilidad/margen se devuelven únicamente si el usuario tiene
 * analitica.ver (la misma regla que protege los márgenes en Analítica); sin él salen en null.
 * Objetivo de otro tenant -> 404. La compañía Siesa sale del tenant autenticado.
 */
export const obtenerProductosVendidosObjetivo = async (
  req: AuthenticatedRequest,
  res: Response,
) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    const solicitado = Number(req.query.limite);
    const limite = Number.isInteger(solicitado)
      ? Math.min(Math.max(solicitado, 1), LIMITE_PRODUCTOS_MAXIMO)
      : LIMITE_PRODUCTOS_DEFECTO;

    const objetivo = await req.tenantPrisma!.objetivo.findFirst({
      where: { id, tenantId, eliminado: false },
    });
    if (!objetivo) return res.status(404).json({ message: "Objetivo no encontrado." });

    const siesaCiaId = await resolverCiaSiesa(tenantId);
    if (!siesaCiaId) {
      return res.json({
        disponible: false,
        motivo: "Este tenant no tiene una compañía de Siesa (siesaCiaId) configurada.",
      });
    }

    const { rangoActual } = calcularRangoComparativoAnual(
      objetivo.fechaInicio,
      objetivo.fechaFin,
      new Date(),
    );
    const vendedorSiesaRowId = objetivo.nivel === "VENDEDOR" ? objetivo.vendedorSiesaRowId : null;
    const incluirCostos = req.user!.isSuperadmin || req.user!.permisos.includes(PERMISO_VER_COSTOS);

    const filas = await leerProductosVendidosRangoSiesa(
      siesaCiaId,
      rangoActual.desde,
      rangoActual.hasta,
      vendedorSiesaRowId,
    );
    const { productos, totales } = resumirProductosVendidos(filas, limite, incluirCostos);
    return res.json({
      disponible: true,
      incluyeCostos: incluirCostos,
      desde: rangoActual.desde,
      hasta: rangoActual.hasta,
      productos: await conClasificacionSiesa(siesaCiaId, productos),
      totales,
    });
  } catch (error) {
    console.error("Error al leer los productos más vendidos del objetivo:", error);
    return res.json({
      disponible: false,
      motivo: "No fue posible conectar con Siesa en este momento. Intenta de nuevo más tarde.",
    });
  }
};

/**
 * Desglose por vendedor de un objetivo EMPRESA — calculado en vivo desde
 * Siesa dentro del RANGO EXACTO del objetivo (leerVentasPorVendedorRangoSiesa
 * / leerKilosPorVendedorRangoSiesa, agregación directa de todo el rango, sin
 * desglose diario ni reducción a "mes actual" — un objetivo trimestral o
 * anual necesita la venta de TODO su rango, no solo del mes en curso). NO
 * requiere que existan objetivos VENDEDOR individuales. Si además hay metas
 * VENDEDOR activas que se solapan con el rango, se unen en memoria para
 * mostrar meta/cumplimiento individual junto al aporte real.
 */
export const obtenerVendedoresObjetivo = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    const objetivo = await req.tenantPrisma!.objetivo.findFirst({
      where: { id, tenantId, eliminado: false },
    });
    if (!objetivo) return res.status(404).json({ message: "Objetivo no encontrado." });
    if (objetivo.nivel !== "EMPRESA") {
      return res
        .status(400)
        .json({ message: "El desglose por vendedor solo aplica a objetivos de nivel EMPRESA." });
    }

    const siesaCiaId = await resolverCiaSiesa(tenantId);
    if (!siesaCiaId) {
      return res.json({
        disponible: false,
        motivo: "Este tenant no tiene una compañía de Siesa (siesaCiaId) configurada.",
      });
    }

    const hoy = new Date();
    // Rango EXACTO del objetivo: si ya cerró, se usa fechaFin+1 día como
    // límite exclusivo; si sigue en curso, se corta en "hoy" (no se cuenta
    // venta futura que aún no existe).
    const hasta =
      objetivo.fechaFin < hoy ? new Date(objetivo.fechaFin.getTime() + 24 * 60 * 60 * 1000) : hoy;

    const [ventasPorVendedor, kilosPorVendedor, metasVendedor] = await Promise.all([
      leerVentasPorVendedorRangoSiesa(siesaCiaId, objetivo.fechaInicio, hasta),
      leerKilosPorVendedorRangoSiesa(siesaCiaId, objetivo.fechaInicio, hasta),
      req.tenantPrisma!.objetivo.findMany({
        where: {
          tenantId,
          eliminado: false,
          nivel: "VENDEDOR",
          estado: { not: "CANCELADO" },
          fechaInicio: { lte: objetivo.fechaFin },
          fechaFin: { gte: objetivo.fechaInicio },
        },
      }),
    ]);

    const kilosPorVendedorId = new Map(kilosPorVendedor.map((k) => [k.vendedorRowId, k.kilos]));
    const metaPorVendedorId = new Map(metasVendedor.map((m) => [m.vendedorSiesaRowId, m]));
    const totalNeto = ventasPorVendedor.reduce((acc, v) => acc + v.neto, 0);

    // Una meta individual solo es comparable con la venta del rango del objetivo EMPRESA cuando
    // cubre EXACTAMENTE el mismo rango (ver nota más abajo); si no, se muestra la meta sin %.
    const mismoRangoQue = (meta: (typeof metasVendedor)[number] | null | undefined) =>
      !!meta &&
      meta.fechaInicio.getTime() === objetivo.fechaInicio.getTime() &&
      meta.fechaFin.getTime() === objetivo.fechaFin.getTime();
    const porcentaje = (real: number, meta: number | null) =>
      meta != null && meta > 0 ? Math.round((real / meta) * 1000) / 10 : null;
    const construirFila = (
      vendedorRowId: number | null,
      vendedorNombre: string,
      venta: number,
      kilos: number,
      documentos: number,
    ) => {
      const meta = vendedorRowId != null ? metaPorVendedorId.get(vendedorRowId) : null;
      const metaValor = meta?.metaValor != null ? Number(meta.metaValor) : null;
      const metaVolumenKg = meta?.metaVolumenKg != null ? Number(meta.metaVolumenKg) : null;
      // v.neto es la venta del vendedor DENTRO DEL RANGO DEL OBJETIVO EMPRESA. Si la meta
      // individual cubre un rango distinto (traslape parcial, permitido por diseño — ver
      // existeTraslape), comparar contra ella mezclaría períodos incompatibles y daría un % sin
      // sentido: solo se calcula el cumplimiento cuando ambos rangos coinciden exactamente.
      const comparable = mismoRangoQue(meta);
      return {
        vendedorRowId,
        vendedorNombre,
        venta,
        pctParticipacion: totalNeto > 0 ? Math.round((venta / totalNeto) * 1000) / 10 : null,
        kilos,
        documentos,
        objetivoIndividualId: meta?.id ?? null,
        metaIndividual: metaValor,
        cumplimientoIndividualPct: comparable ? porcentaje(venta, metaValor) : null,
        metaVolumenIndividualKg: metaVolumenKg,
        cumplimientoVolumenPct: comparable ? porcentaje(kilos, metaVolumenKg) : null,
      };
    };

    const filas = ventasPorVendedor.map((v) =>
      construirFila(
        v.vendedorRowId,
        v.vendedorNombre ?? "Sin vendedor",
        v.neto,
        kilosPorVendedorId.get(v.vendedorRowId) ?? 0,
        v.documentos,
      ),
    );
    // Un vendedor con meta individual de este mismo rango pero SIN ventas todavía también debe
    // aparecer (con 0 de cumplimiento), si no, su meta quedaría invisible.
    const conVentas = new Set(ventasPorVendedor.map((v) => v.vendedorRowId));
    for (const meta of metasVendedor) {
      if (
        meta.vendedorSiesaRowId != null &&
        !conVentas.has(meta.vendedorSiesaRowId) &&
        mismoRangoQue(meta)
      ) {
        filas.push(
          construirFila(meta.vendedorSiesaRowId, meta.vendedorSiesaNombre ?? "Sin nombre", 0, 0, 0),
        );
      }
    }
    filas.sort((a, b) => b.venta - a.venta);

    return res.json({ disponible: true, vendedores: filas });
  } catch (error) {
    console.error("Error al calcular desglose por vendedor:", error);
    return res.status(500).json({ message: "Error al calcular el desglose por vendedor." });
  }
};

export const listarCatalogoVendedores = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const siesaCiaId = await resolverCiaSiesa(tenantId);
    if (!siesaCiaId) {
      return res.json({
        disponible: false,
        motivo: "Este tenant no tiene una compañía de Siesa (siesaCiaId) configurada.",
      });
    }
    const vendedores = await leerCatalogoVendedoresSiesa(siesaCiaId, 12);
    return res.json({ disponible: true, vendedores });
  } catch (error) {
    console.error("Error al listar catálogo de vendedores:", error);
    return res.status(500).json({ message: "Error al obtener el catálogo de vendedores." });
  }
};

interface ObjetivoPayload {
  nivel?: string;
  tipoPeriodo?: string;
  fechaInicio?: string;
  fechaFin?: string;
  metaValor?: number | string | null;
  metaVolumenKg?: number | string | null;
  vendedorSiesaRowId?: number | string | null;
  metaInventario?: number | string | null;
  tipoMetaInventario?: string | null;
  estado?: string;
}

/** Tope razonable de una meta (las columnas son DECIMAL de 18 dígitos). */
const META_MAXIMA = 999_999_999_999_999;

/** true si una meta numérica opcional ("" / null / undefined = sin meta) es inválida. */
function metaNumericaInvalida(valor: unknown): boolean {
  if (valor == null || valor === "") return false;
  const n = Number(valor);
  return !Number.isFinite(n) || n < 0 || n > META_MAXIMA;
}

function validarMetaInventario(
  metaInventario: unknown,
  tipoMetaInventario: unknown,
): string | null {
  if (metaNumericaInvalida(metaInventario)) {
    return "La meta de inventario debe ser un número no negativo y dentro del rango permitido.";
  }
  if (typeof tipoMetaInventario === "string" && tipoMetaInventario.length > 20) {
    return "El tipo de meta de inventario es demasiado largo (máx. 20 caracteres).";
  }
  return null;
}

function validarPayloadObjetivo(body: ObjetivoPayload): string | null {
  const {
    nivel,
    tipoPeriodo,
    fechaInicio,
    fechaFin,
    metaValor,
    metaVolumenKg,
    vendedorSiesaRowId,
  } = body;

  if (!nivel || !NIVELES_VALIDOS.includes(nivel)) return "Nivel de objetivo no válido.";
  if (!tipoPeriodo || !TIPOS_PERIODO_VALIDOS.includes(tipoPeriodo))
    return "Tipo de período no válido.";
  if (!fechaInicio || !fechaFin) return "Fecha de inicio y fecha de fin son obligatorias.";
  if (Number.isNaN(new Date(fechaInicio).getTime()) || Number.isNaN(new Date(fechaFin).getTime()))
    return "Las fechas del objetivo no son válidas.";
  if (new Date(fechaFin) < new Date(fechaInicio))
    return "La fecha de fin no puede ser anterior a la de inicio.";

  // == null (no !valor): un vendedorSiesaRowId de 0 es un id válido de
  // Siesa, no "sin vendedor" — !0 sería true y rechazaría un vendedor real.
  if (nivel === "VENDEDOR" && vendedorSiesaRowId == null) {
    return "Un objetivo de nivel VENDEDOR requiere un vendedor asignado.";
  }
  if (nivel === "EMPRESA" && vendedorSiesaRowId != null) {
    return "Un objetivo de nivel EMPRESA no debe tener un vendedor asignado.";
  }

  const tieneMetaValor = metaValor != null && metaValor !== "";
  const tieneMetaVolumen = metaVolumenKg != null && metaVolumenKg !== "";
  if (!tieneMetaValor && !tieneMetaVolumen) {
    return "La meta debe incluir al menos un valor monetario o un volumen en kilos.";
  }
  if (tieneMetaValor && metaNumericaInvalida(metaValor)) {
    return "La meta de valor debe ser un número no negativo y dentro del rango permitido.";
  }
  if (tieneMetaVolumen && metaNumericaInvalida(metaVolumenKg)) {
    return "La meta de volumen debe ser un número no negativo y dentro del rango permitido.";
  }

  const errorInventario = validarMetaInventario(body.metaInventario, body.tipoMetaInventario);
  if (errorInventario) return errorInventario;
  if (body.estado !== undefined && !["BORRADOR", "ACTIVO"].includes(body.estado)) {
    return "Estado no válido para la creación de un objetivo.";
  }

  return null;
}

/** Traslape de rangos para el mismo (tenantId, nivel, vendedorSiesaRowId). */
async function existeTraslape(
  tenantPrisma: TenantPrisma,
  tenantId: string,
  nivel: string,
  vendedorSiesaRowId: number | null,
  fechaInicio: Date,
  fechaFin: Date,
  excluirId?: string,
): Promise<boolean> {
  const traslape = await tenantPrisma.objetivo.findFirst({
    where: {
      tenantId,
      eliminado: false,
      nivel,
      vendedorSiesaRowId: nivel === "VENDEDOR" ? vendedorSiesaRowId : null,
      estado: { not: "CANCELADO" },
      fechaInicio: { lte: fechaFin },
      fechaFin: { gte: fechaInicio },
      ...(excluirId ? { id: { not: excluirId } } : {}),
    },
  });
  return !!traslape;
}

export const crearObjetivo = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const error = validarPayloadObjetivo(req.body);
    if (error) return res.status(400).json({ message: error });

    const {
      nivel,
      vendedorSiesaRowId,
      vendedorSiesaNombre,
      tipoPeriodo,
      fechaInicio,
      fechaFin,
      metaValor,
      metaVolumenKg,
      metaInventario,
      tipoMetaInventario,
      descripcion,
      estado,
    } = req.body;

    const fInicio = new Date(fechaInicio);
    const fFin = new Date(fechaFin);
    const vendedorId = nivel === "VENDEDOR" ? Number(vendedorSiesaRowId) : null;

    if (await existeTraslape(req.tenantPrisma!, tenantId, nivel, vendedorId, fInicio, fFin)) {
      return res.status(409).json({
        message:
          "Ya existe un objetivo activo para este nivel/vendedor que se traslapa con ese rango de fechas.",
      });
    }

    const objetivo = await req.tenantPrisma!.$transaction(async (tx) => {
      const creado = await tx.objetivo.create({
        data: {
          tenantId,
          nivel,
          vendedorSiesaRowId: vendedorId,
          vendedorSiesaNombre: nivel === "VENDEDOR" ? vendedorSiesaNombre || null : null,
          tipoPeriodo,
          fechaInicio: fInicio,
          fechaFin: fFin,
          anio: fInicio.getUTCFullYear(),
          metaValor: metaValor != null && metaValor !== "" ? Number(metaValor) : null,
          metaVolumenKg:
            metaVolumenKg != null && metaVolumenKg !== "" ? Number(metaVolumenKg) : null,
          metaInventario:
            metaInventario != null && metaInventario !== "" ? Number(metaInventario) : null,
          tipoMetaInventario: tipoMetaInventario || null,
          descripcion: descripcion || null,
          estado: ESTADOS_VALIDOS.includes(estado) ? estado : "ACTIVO",
          creadoPorId: req.user!.id,
          creadoPorNombre: req.user!.nombre,
          asignadoPorId: req.user!.id,
          asignadoPorNombre: req.user!.nombre,
        },
      });

      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: req.user!.id,
          usuarioAfectado: nivel === "VENDEDOR" ? vendedorSiesaNombre || null : null,
          accion: "OBJETIVO_CREADO",
          entidadTipo: "Objetivo",
          entidadId: creado.id,
          detalle: `${req.user!.nombre} creó el objetivo ${nivel === "EMPRESA" ? "de empresa" : `de ${vendedorSiesaNombre || "vendedor"}`} (${tipoPeriodo}, ${fechaInicio} a ${fechaFin})`,
        },
      });
      return creado;
    });

    return res.status(201).json(serializar(objetivo));
  } catch (error) {
    console.error("Error al crear objetivo:", error);
    return res.status(500).json({ message: "Error al crear el objetivo." });
  }
};

export const actualizarObjetivo = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;

    const existente = await req.tenantPrisma!.objetivo.findFirst({
      where: { id, tenantId, eliminado: false },
    });
    if (!existente) return res.status(404).json({ message: "Objetivo no encontrado." });

    const {
      fechaInicio,
      fechaFin,
      metaValor,
      metaVolumenKg,
      metaInventario,
      tipoMetaInventario,
      descripcion,
      estado,
    } = req.body;

    const fInicio = fechaInicio ? new Date(fechaInicio) : existente.fechaInicio;
    const fFin = fechaFin ? new Date(fechaFin) : existente.fechaFin;
    if (Number.isNaN(fInicio.getTime()) || Number.isNaN(fFin.getTime())) {
      return res.status(400).json({ message: "Las fechas del objetivo no son válidas." });
    }
    if (fFin < fInicio) {
      return res
        .status(400)
        .json({ message: "La fecha de fin no puede ser anterior a la de inicio." });
    }
    if (estado && !ESTADOS_VALIDOS.includes(estado)) {
      return res.status(400).json({ message: "Estado no válido." });
    }
    // Validación numérica del PATCH (antes aceptaba negativos/NaN y podía dejar
    // el objetivo sin ninguna meta).
    if (metaNumericaInvalida(metaValor)) {
      return res.status(400).json({
        message: "La meta de valor debe ser un número no negativo y dentro del rango permitido.",
      });
    }
    if (metaNumericaInvalida(metaVolumenKg)) {
      return res.status(400).json({
        message: "La meta de volumen debe ser un número no negativo y dentro del rango permitido.",
      });
    }
    const errorInventario = validarMetaInventario(metaInventario, tipoMetaInventario);
    if (errorInventario) return res.status(400).json({ message: errorInventario });
    const valorFinal =
      metaValor === undefined ? existente.metaValor : metaValor === "" ? null : metaValor;
    const volumenFinal =
      metaVolumenKg === undefined
        ? existente.metaVolumenKg
        : metaVolumenKg === ""
          ? null
          : metaVolumenKg;
    if (valorFinal == null && volumenFinal == null) {
      return res.status(400).json({
        message: "La meta debe incluir al menos un valor monetario o un volumen en kilos.",
      });
    }

    // Reactivar un CANCELADO vuelve a ocupar su rango: también hay que validar el
    // traslape aunque el PATCH no cambie las fechas (si no, quedarían dos
    // objetivos activos del mismo nivel/vendedor sobre las mismas fechas).
    const reactiva = existente.estado === "CANCELADO" && !!estado && estado !== "CANCELADO";
    if (fechaInicio || fechaFin || reactiva) {
      if (
        await existeTraslape(
          req.tenantPrisma!,
          tenantId,
          existente.nivel,
          existente.vendedorSiesaRowId,
          fInicio,
          fFin,
          id,
        )
      ) {
        return res.status(409).json({
          message: reactiva
            ? "No se puede reactivar: el rango del objetivo se traslapa con otro objetivo activo del mismo nivel/vendedor."
            : "El nuevo rango de fechas se traslapa con otro objetivo activo del mismo nivel/vendedor.",
        });
      }
    }

    const datosAnteriores: Record<string, unknown> = {};
    const datosNuevos: Record<string, unknown> = {};
    // Se construye como un registro dinámico (los campos se arman uno por
    // uno, solo si cambiaron) y se pasa como Prisma.ObjetivoUpdateInput al
    // llamar a `update` más abajo — el nombre del campo (`campo`) es
    // conocido en cada call site pero genérico aquí, así que no puede
    // tipar contra ObjetivoUpdateInput directamente sin perder esa
    // flexibilidad.
    const data: Record<string, unknown> = {};

    function registrarCambio(campo: string, valorAnterior: unknown, valorNuevo: unknown) {
      if (valorNuevo === undefined) return;
      if (String(valorAnterior ?? "") === String(valorNuevo ?? "")) return;
      datosAnteriores[campo] = valorAnterior;
      datosNuevos[campo] = valorNuevo;
      data[campo] = valorNuevo;
    }

    if (fechaInicio) registrarCambio("fechaInicio", existente.fechaInicio, fInicio);
    if (fechaFin) registrarCambio("fechaFin", existente.fechaFin, fFin);
    if (fechaInicio) data.anio = fInicio.getUTCFullYear();
    if (metaValor !== undefined) {
      registrarCambio(
        "metaValor",
        existente.metaValor,
        metaValor === "" ? null : Number(metaValor),
      );
    }
    if (metaVolumenKg !== undefined) {
      registrarCambio(
        "metaVolumenKg",
        existente.metaVolumenKg,
        metaVolumenKg === "" ? null : Number(metaVolumenKg),
      );
    }
    if (metaInventario !== undefined) {
      registrarCambio(
        "metaInventario",
        existente.metaInventario,
        metaInventario === "" ? null : Number(metaInventario),
      );
    }
    if (tipoMetaInventario !== undefined) {
      registrarCambio(
        "tipoMetaInventario",
        existente.tipoMetaInventario,
        tipoMetaInventario || null,
      );
    }
    if (descripcion !== undefined)
      registrarCambio("descripcion", existente.descripcion, descripcion || null);
    if (estado !== undefined) registrarCambio("estado", existente.estado, estado);

    if (Object.keys(data).length === 0) {
      return res.json(serializar(existente));
    }

    const objetivo = await req.tenantPrisma!.$transaction(async (tx) => {
      const editado = await tx.objetivo.update({
        where: { id },
        data: data as Prisma.ObjetivoUpdateInput,
      });
      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: req.user!.id,
          usuarioAfectado: existente.nivel === "VENDEDOR" ? existente.vendedorSiesaNombre : null,
          accion: "OBJETIVO_EDITADO",
          entidadTipo: "Objetivo",
          entidadId: editado.id,
          detalle: `${req.user!.nombre} editó el objetivo (${Object.keys(data).join(", ")})`,
          datosAnteriores: JSON.stringify(datosAnteriores),
          datosNuevos: JSON.stringify(datosNuevos),
        },
      });
      return editado;
    });

    return res.json(serializar(objetivo));
  } catch (error) {
    console.error("Error al actualizar objetivo:", error);
    return res.status(500).json({ message: "Error al actualizar el objetivo." });
  }
};

export const eliminarObjetivo = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;

    const objetivo = await req.tenantPrisma!.objetivo.findFirst({
      where: { id, tenantId, eliminado: false },
    });
    if (!objetivo) return res.status(404).json({ message: "Objetivo no encontrado." });

    await req.tenantPrisma!.$transaction(async (tx) => {
      await tx.objetivo.update({ where: { id }, data: { eliminado: true } });
      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: req.user!.id,
          usuarioAfectado: objetivo.nivel === "VENDEDOR" ? objetivo.vendedorSiesaNombre : null,
          accion: "OBJETIVO_ELIMINADO",
          entidadTipo: "Objetivo",
          entidadId: objetivo.id,
          detalle: `${req.user!.nombre} eliminó el objetivo ${objetivo.nivel === "EMPRESA" ? "de empresa" : `de ${objetivo.vendedorSiesaNombre || "vendedor"}`}`,
        },
      });
    });

    return res.status(204).send();
  } catch (error) {
    console.error("Error al eliminar objetivo:", error);
    return res.status(500).json({ message: "Error al eliminar el objetivo." });
  }
};
