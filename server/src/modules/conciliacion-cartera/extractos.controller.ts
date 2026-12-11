import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Response } from "express";
import { Prisma } from "@prisma/client";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";
import {
  moverArchivoDefinitivo,
  nombreArchivoUtf8,
  UPLOADS_DIR_EXTRACTOS,
} from "../../middleware/upload.middleware";
import { extraerItemsPdf } from "../../integrations/extractos-bancarios/pdf-items";
import { leerExtracto } from "../../integrations/extractos-bancarios/lector-generico";
import {
  calcularCuadre,
  cuadreDesdeAgregados,
  estadoRevisionAbono,
  valorPendienteAbono,
} from "../../domain/creditos/conciliacion-extracto";
import {
  normalizarTexto,
  sugerirCruces,
  type FacturaParaCruce,
  type SugerenciaCruce,
} from "../../domain/creditos/conciliacion-matching";
import { aCentavos } from "../../domain/creditos/conciliacion-saldo";
import { extractoCamposSchema } from "./conciliacion-cartera.schemas";
import {
  actor,
  aNumero,
  aplicadoPorMovimiento,
  cargarFacturasAbiertas,
  paraCruce,
  tercerosDeFacturas,
} from "./conciliacion-cartera.datos";

/**
 * Extractos bancarios en PDF — SOLO se procesan ABONOS. Un abono nunca se
 * convierte en aplicación sin confirmación humana, y un movimiento que el lector
 * no pudo clasificar con certeza queda fuera de las sugerencias y de las
 * aplicaciones hasta que una persona lo verifique explícitamente.
 *
 * Aislamiento: el tenant sale SIEMPRE de la sesión; todo where/data lleva
 * tenantId explícito.
 */

const CLASIFICACIONES_FILTRO = [
  "ABONO_CIERTO",
  "DEBITO",
  "NO_CLASIFICABLE",
  "SIN_DEBITOS",
  "TODAS",
] as const;
const REVISIONES_FILTRO = ["POR_REVISAR", "PARCIAL", "APLICADO"] as const;
const TOPE_MOVIMIENTOS_POR_CONSULTA = 3000;
const LOTE_ESCRITURA = 100;

const claveMovimiento = (fecha: Date, valorAbs: number, descripcion: string) =>
  `${fecha.toISOString().slice(0, 10)}|${aCentavos(valorAbs)}|${normalizarTexto(descripcion)}`;

function serializarExtracto(e: {
  id: string;
  banco: string;
  cuenta: string | null;
  archivoNombre: string;
  archivoTamano: number;
  paginas: number;
  periodoDesde: Date | null;
  periodoHasta: Date | null;
  lineasNoInterpretadas: number;
  cargadoPorNombre: string | null;
  createdAt: Date;
}) {
  return {
    id: e.id,
    banco: e.banco,
    cuenta: e.cuenta,
    archivoNombre: e.archivoNombre,
    archivoTamano: e.archivoTamano,
    paginas: e.paginas,
    periodoDesde: e.periodoDesde,
    periodoHasta: e.periodoHasta,
    lineasNoInterpretadas: e.lineasNoInterpretadas,
    cargadoPorNombre: e.cargadoPorNombre,
    createdAt: e.createdAt,
  };
}

/** POST /extractos (multipart: archivo, banco, cuenta?). */
export const subirExtracto = async (req: AuthenticatedRequest, res: Response) => {
  const archivo = (req as AuthenticatedRequest & { file?: Express.Multer.File }).file;
  const descartarTemporal = () => {
    if (!archivo) return;
    try {
      fs.unlinkSync(archivo.path);
    } catch {
      /* ya no existe */
    }
  };
  let rutaDefinitiva: string | null = null;

  try {
    const tenantId = req.user!.tenantId;
    const db = req.tenantPrisma!;

    if (!archivo) return res.status(400).json({ message: "Adjunta el extracto en PDF." });
    if (archivo.mimetype !== "application/pdf") {
      descartarTemporal();
      return res.status(400).json({ message: "El extracto debe ser un archivo PDF." });
    }
    const campos = extractoCamposSchema.safeParse(req.body ?? {});
    if (!campos.success) {
      descartarTemporal();
      return res
        .status(400)
        .json({ message: campos.error.issues[0]?.message ?? "Datos del extracto no válidos." });
    }

    const buffer = fs.readFileSync(archivo.path);
    const hashSha256 = crypto.createHash("sha256").update(buffer).digest("hex");
    const repetido = await db.extractoBancario.findFirst({
      where: { tenantId, hashSha256 },
      select: { id: true, archivoNombre: true, createdAt: true },
    });
    if (repetido) {
      descartarTemporal();
      return res.status(409).json({
        message: `Este extracto ya fue cargado (${repetido.archivoNombre}, ${repetido.createdAt.toLocaleDateString("es-CO")}).`,
        extractoId: repetido.id,
      });
    }

    let paginas;
    try {
      paginas = await extraerItemsPdf(buffer);
    } catch (error) {
      console.error("No se pudo leer el PDF del extracto:", error);
      descartarTemporal();
      return res.status(422).json({
        message: "No se pudo leer el PDF. ¿Está protegido con contraseña o dañado?",
      });
    }

    const lectura = leerExtracto(paginas, {
      positivoEsAbono: /bancolombia/i.test(campos.data.banco),
    });
    if (!lectura.hayTexto) {
      descartarTemporal();
      return res.status(422).json({
        message:
          "El PDF no tiene texto (parece escaneado). Por ahora solo se leen extractos con texto, sin OCR.",
      });
    }
    if (!lectura.encabezadosReconocidos) {
      descartarTemporal();
      return res.status(422).json({
        message:
          "No se reconoció la fila de encabezados de columnas (Fecha y Débito/Crédito o Valor). Este formato de extracto todavía no está soportado.",
      });
    }
    if (lectura.movimientos.length === 0) {
      descartarTemporal();
      return res.status(422).json({
        message: `No se pudo interpretar ningún movimiento (${lectura.lineasNoInterpretadas} líneas con fecha sin interpretar).`,
      });
    }

    // Movimientos que ya existen en otro extracto (misma fecha, valor y descripción).
    const fechas = lectura.movimientos.map((m) => m.fecha.getTime());
    const periodoDesde = new Date(Math.min(...fechas));
    const periodoHasta = new Date(Math.max(...fechas));
    const existentes = await db.extractoMovimiento.findMany({
      where: { tenantId, fecha: { gte: periodoDesde, lte: periodoHasta } },
      select: { fecha: true, valorAbs: true, descripcion: true },
    });
    const claves = new Set(
      existentes.map((e) => claveMovimiento(e.fecha, aNumero(e.valorAbs), e.descripcion)),
    );

    const extractoId = crypto.randomUUID();
    rutaDefinitiva = moverArchivoDefinitivo(UPLOADS_DIR_EXTRACTOS, archivo, extractoId);
    const quien = actor(req);

    const creado = await db.$transaction(
      async (tx) => {
        const extracto = await tx.extractoBancario.create({
          data: {
            id: extractoId,
            tenantId,
            banco: campos.data.banco,
            cuenta: campos.data.cuenta ?? null,
            archivoNombre: nombreArchivoUtf8(archivo.originalname).slice(0, 255),
            archivoRuta: rutaDefinitiva!,
            archivoTamano: archivo.size,
            hashSha256,
            paginas: paginas.length,
            periodoDesde,
            periodoHasta,
            lineasNoInterpretadas: lectura.lineasNoInterpretadas,
            cargadoPorId: quien.id,
            cargadoPorNombre: quien.nombre,
          },
        });
        for (let i = 0; i < lectura.movimientos.length; i += LOTE_ESCRITURA) {
          await tx.extractoMovimiento.createMany({
            data: lectura.movimientos.slice(i, i + LOTE_ESCRITURA).map((m) => ({
              tenantId,
              extractoId,
              orden: m.orden,
              paginaPdf: m.pagina,
              fecha: m.fecha,
              descripcion: m.descripcion,
              valorAbs: m.valorAbs,
              clasificacion: m.clasificacion,
              clasificacionOriginal: m.clasificacion,
              motivoClasificacion: m.motivo.slice(0, 120),
              posibleDuplicado: claves.has(claveMovimiento(m.fecha, m.valorAbs, m.descripcion)),
            })),
          });
        }
        const cuadre = calcularCuadre(
          lectura.movimientos.map((m) => ({
            clasificacion: m.clasificacion,
            valorAbs: m.valorAbs,
          })),
          lectura.lineasNoInterpretadas,
        );
        await tx.auditoria.create({
          data: {
            tenantId,
            usuarioId: quien.id,
            accion: "EXTRACTO_BANCARIO_CARGADO",
            detalle: `${quien.nombre} cargó el extracto ${campos.data.banco} (${paginas.length} pág.): ${cuadre.abonos.cantidad} abonos, ${cuadre.debitos.cantidad} débitos, ${cuadre.noClasificables.cantidad} no clasificables, ${lectura.lineasNoInterpretadas} líneas sin interpretar.`,
            entidadTipo: "ExtractoBancario",
            entidadId: extractoId,
            datosNuevos: JSON.stringify({ banco: campos.data.banco, hashSha256, cuadre }),
          },
        });
        return { extracto, cuadre };
      },
      { timeout: 120_000, maxWait: 10_000 },
    );

    return res.status(201).json({
      extracto: serializarExtracto(creado.extracto),
      cuadre: creado.cuadre,
      movimientosDuplicados: lectura.movimientos.filter((m) =>
        claves.has(claveMovimiento(m.fecha, m.valorAbs, m.descripcion)),
      ).length,
    });
  } catch (error) {
    console.error("Error al cargar el extracto bancario:", error);
    descartarTemporal();
    if (rutaDefinitiva) {
      // Se borra la carpeta del extracto completa (PDF incluido): no queda nada huérfano.
      try {
        fs.rmSync(path.dirname(path.join(UPLOADS_DIR_EXTRACTOS, rutaDefinitiva)), {
          recursive: true,
          force: true,
        });
      } catch {
        /* nada que limpiar */
      }
    }
    return res.status(500).json({ message: "Error al cargar el extracto." });
  }
};

/** GET /extractos — más recientes primero, con su cuadre. */
export const listarExtractos = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const db = req.tenantPrisma!;
    const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
    const pageSize = Math.min(
      50,
      Math.max(1, Number.parseInt(String(req.query.pageSize ?? "20"), 10) || 20),
    );
    const [total, extractos] = await Promise.all([
      db.extractoBancario.count({ where: { tenantId } }),
      db.extractoBancario.findMany({
        where: { tenantId },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    const grupos = extractos.length
      ? await db.extractoMovimiento.groupBy({
          by: ["extractoId", "clasificacion"],
          where: { tenantId, extractoId: { in: extractos.map((e) => e.id) } },
          _count: true,
          _sum: { valorAbs: true },
        })
      : [];
    const items = extractos.map((e) => ({
      ...serializarExtracto(e),
      cuadre: cuadreDesdeAgregados(
        grupos
          .filter((g) => g.extractoId === e.id)
          .map((g) => ({
            clasificacion: g.clasificacion,
            cantidad: g._count,
            valor: aNumero(g._sum.valorAbs),
          })),
        e.lineasNoInterpretadas,
      ),
    }));
    return res.json({
      items,
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (error) {
    console.error("Error al listar los extractos:", error);
    return res.status(500).json({ message: "Error al listar los extractos." });
  }
};

/** GET /extractos/:id — un extracto con su cuadre. */
export const obtenerExtracto = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const db = req.tenantPrisma!;
    const extracto = await db.extractoBancario.findFirst({
      where: { id: String(req.params.id), tenantId },
    });
    if (!extracto) return res.status(404).json({ message: "Extracto no encontrado." });
    const grupos = await db.extractoMovimiento.groupBy({
      by: ["clasificacion"],
      where: { tenantId, extractoId: extracto.id },
      _count: true,
      _sum: { valorAbs: true },
    });
    return res.json({
      extracto: serializarExtracto(extracto),
      cuadre: cuadreDesdeAgregados(
        grupos.map((g) => ({
          clasificacion: g.clasificacion,
          cantidad: g._count,
          valor: aNumero(g._sum.valorAbs),
        })),
        extracto.lineasNoInterpretadas,
      ),
    });
  } catch (error) {
    console.error("Error al obtener el extracto:", error);
    return res.status(500).json({ message: "Error al obtener el extracto." });
  }
};

/** GET /extractos/:id/archivo — el PDF original, para contrastar movimientos. */
export const descargarArchivoExtracto = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const extracto = await req.tenantPrisma!.extractoBancario.findFirst({
      where: { id: String(req.params.id), tenantId },
      select: { archivoRuta: true, archivoNombre: true },
    });
    if (!extracto) return res.status(404).json({ message: "Extracto no encontrado." });
    // La ruta guardada nunca se sirve sin comprobar que sigue dentro de la carpeta privada.
    const base = path.resolve(UPLOADS_DIR_EXTRACTOS);
    const absoluta = path.resolve(base, extracto.archivoRuta);
    if (!absoluta.startsWith(base + path.sep) || !fs.existsSync(absoluta)) {
      return res.status(404).json({ message: "El archivo del extracto no está disponible." });
    }
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${encodeURIComponent(extracto.archivoNombre)}"`,
    );
    return res.sendFile(absoluta);
  } catch (error) {
    console.error("Error al descargar el extracto:", error);
    return res.status(500).json({ message: "Error al descargar el extracto." });
  }
};

/** Lo que la lista muestra de la mejor sugerencia: cliente, facturas y confianza. */
function resumenSugerencia(
  s: SugerenciaCruce | undefined,
  facturas: Map<string, FacturaParaCruce>,
) {
  if (!s) return null;
  return {
    cliente: s.terceroNombre,
    confianza: s.confianza,
    facturas: s.facturaIds.map((id) => {
      const f = facturas.get(id);
      return `${f?.tipoDocto ?? ""} ${f?.consecutivo ?? ""}`.trim();
    }),
  };
}

/**
 * GET /extractos/:id/movimientos — con lo aplicado, el pendiente, el estado de
 * revisión derivado y un resumen del cruce sugerido (solo para abonos ciertos
 * con valor pendiente). Filtros: clasificacion, revision, search.
 */
export const listarMovimientos = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const db = req.tenantPrisma!;
    const extractoId = String(req.params.id);
    const extracto = await db.extractoBancario.findFirst({
      where: { id: extractoId, tenantId },
      select: { id: true },
    });
    if (!extracto) return res.status(404).json({ message: "Extracto no encontrado." });

    const clasificacionPedida = String(req.query.clasificacion ?? "TODAS");
    const clasificacion = (CLASIFICACIONES_FILTRO as readonly string[]).includes(
      clasificacionPedida,
    )
      ? clasificacionPedida
      : "TODAS";
    const revisionPedida = String(req.query.revision ?? "");
    const revision = (REVISIONES_FILTRO as readonly string[]).includes(revisionPedida)
      ? revisionPedida
      : null;
    const cruceFiltro = String(req.query.cruce ?? "");
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
    const pageSize = Math.min(
      100,
      Math.max(1, Number.parseInt(String(req.query.pageSize ?? "25"), 10) || 25),
    );

    const where: Prisma.ExtractoMovimientoWhereInput = { tenantId, extractoId };
    if (clasificacion === "SIN_DEBITOS") where.clasificacion = { not: "DEBITO" };
    else if (clasificacion !== "TODAS") where.clasificacion = clasificacion;
    if (search) where.descripcion = { contains: search };

    const movimientos = await db.extractoMovimiento.findMany({
      where,
      orderBy: { orden: "asc" },
      take: TOPE_MOVIMIENTOS_POR_CONSULTA,
    });
    const aplicado = await aplicadoPorMovimiento(
      db,
      tenantId,
      movimientos.map((m) => m.id),
    );
    const facturas = (await cargarFacturasAbiertas(db, tenantId)).map((f) => paraCruce(f));
    const terceros = tercerosDeFacturas(facturas);
    const porId = new Map(facturas.map((f) => [f.id, f]));

    const filas = movimientos.map((m) => {
      const valorAbs = aNumero(m.valorAbs);
      const valorAplicado = aplicado.get(m.id) ?? 0;
      const esAbono = m.clasificacion === "ABONO_CIERTO";
      const valorPendiente = esAbono ? valorPendienteAbono(valorAbs, valorAplicado) : 0;
      const cruce =
        esAbono && valorPendiente > 0
          ? sugerirCruces({ valorPendiente, descripcion: m.descripcion }, facturas, terceros)
          : null;
      return {
        id: m.id,
        extractoId: m.extractoId,
        orden: m.orden,
        paginaPdf: m.paginaPdf,
        fecha: m.fecha,
        descripcion: m.descripcion,
        valorAbs,
        clasificacion: m.clasificacion,
        clasificacionOriginal: m.clasificacionOriginal,
        motivoClasificacion: m.motivoClasificacion,
        verificadoPorNombre: m.verificadoPorNombre,
        verificadoEn: m.verificadoEn,
        posibleDuplicado: m.posibleDuplicado,
        valorAplicado,
        valorPendiente,
        revision: esAbono ? estadoRevisionAbono(valorAbs, valorAplicado) : null,
        cruce: cruce
          ? {
              resultado: cruce.resultado,
              candidatos: cruce.sugerencias.length,
              mejor: resumenSugerencia(cruce.sugerencias[0], porId),
            }
          : null,
      };
    });

    const filtradas = filas.filter(
      (f) =>
        (!revision || f.revision === revision) &&
        (!cruceFiltro ||
          (cruceFiltro === "CON_SUGERENCIA"
            ? f.cruce !== null && f.cruce.resultado !== "NINGUNO"
            : cruceFiltro === "SIN_SUGERENCIA"
              ? f.cruce !== null && f.cruce.resultado === "NINGUNO"
              : true)),
    );
    const total = filtradas.length;
    return res.json({
      items: filtradas.slice((page - 1) * pageSize, page * pageSize),
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      truncado: movimientos.length >= TOPE_MOVIMIENTOS_POR_CONSULTA,
    });
  } catch (error) {
    console.error("Error al listar los movimientos del extracto:", error);
    return res.status(500).json({ message: "Error al listar los movimientos." });
  }
};

class MovimientoNoPendienteError extends Error {}

async function reclasificar(
  req: AuthenticatedRequest,
  res: Response,
  nuevaClasificacion: "ABONO_CIERTO" | "DEBITO",
) {
  try {
    const tenantId = req.user!.tenantId;
    const db = req.tenantPrisma!;
    const id = String(req.params.id);
    const movimiento = await db.extractoMovimiento.findFirst({
      where: { id, tenantId },
      select: { id: true, descripcion: true, valorAbs: true, extractoId: true },
    });
    if (!movimiento) return res.status(404).json({ message: "Movimiento no encontrado." });

    const quien = actor(req);
    const esAbono = nuevaClasificacion === "ABONO_CIERTO";
    try {
      await db.$transaction(async (tx) => {
        // Condicional: solo desde NO_CLASIFICABLE. Si otra persona ya lo resolvió, no se pisa.
        const { count } = await tx.extractoMovimiento.updateMany({
          where: { id, tenantId, clasificacion: "NO_CLASIFICABLE" },
          data: {
            clasificacion: nuevaClasificacion,
            verificadoPorId: quien.id,
            verificadoPorNombre: quien.nombre,
            verificadoEn: new Date(),
          },
        });
        if (count === 0) throw new MovimientoNoPendienteError();
        await tx.auditoria.create({
          data: {
            tenantId,
            usuarioId: quien.id,
            accion: esAbono
              ? "EXTRACTO_MOVIMIENTO_VERIFICADO_ABONO"
              : "EXTRACTO_MOVIMIENTO_CLASIFICADO_DEBITO",
            detalle: `${quien.nombre} ${esAbono ? "verificó como abono" : "clasificó como débito"} un movimiento de ${aNumero(movimiento.valorAbs).toLocaleString("es-CO")} ("${movimiento.descripcion.slice(0, 80)}").`,
            entidadTipo: "ExtractoMovimiento",
            entidadId: id,
            datosAnteriores: JSON.stringify({ clasificacion: "NO_CLASIFICABLE" }),
            datosNuevos: JSON.stringify({ clasificacion: nuevaClasificacion }),
          },
        });
      });
    } catch (error) {
      if (error instanceof MovimientoNoPendienteError) {
        return res
          .status(409)
          .json({ message: "El movimiento ya no está pendiente de verificación." });
      }
      throw error;
    }
    return res.json({ ok: true, clasificacion: nuevaClasificacion });
  } catch (error) {
    console.error("Error al reclasificar el movimiento:", error);
    return res.status(500).json({ message: "Error al actualizar el movimiento." });
  }
}

class EliminacionBloqueadaError extends Error {}

const esViolacionDeFk = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003";

/** Borra el PDF y su carpeta (<id>/) sin salir de la carpeta privada de extractos. */
function borrarArchivoExtracto(archivoRuta: string) {
  try {
    const base = path.resolve(UPLOADS_DIR_EXTRACTOS);
    const archivo = path.resolve(base, archivoRuta);
    if (!archivo.startsWith(base + path.sep)) return;
    if (fs.existsSync(archivo)) fs.unlinkSync(archivo);
    const carpeta = path.dirname(archivo);
    if (carpeta !== base && fs.readdirSync(carpeta).length === 0) fs.rmdirSync(carpeta);
  } catch (error) {
    console.warn("No se pudo borrar el archivo del extracto eliminado:", error);
  }
}

/**
 * DELETE /extractos/:id — elimina el extracto y todos sus movimientos (definitivo,
 * con auditoría y motivo). Se bloquea si algún movimiento tiene aplicaciones, en
 * cualquier estado: primero hay que eliminarlas (si nunca se marcaron) o, si ya se
 * registraron en SIESA, el extracto debe conservarse como respaldo.
 */
export const eliminarExtracto = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const id = String(req.params.id);
    const { motivo } = req.body as { motivo: string };
    const quien = actor(req);
    try {
      const archivoRuta = await req.tenantPrisma!.$transaction(async (tx) => {
        const extracto = await tx.extractoBancario.findFirst({ where: { id, tenantId } });
        if (!extracto) return null;
        const conAplicaciones = await tx.carteraConciliacionAplicacion.count({
          where: { tenantId, movimiento: { extractoId: id } },
        });
        if (conAplicaciones > 0) {
          throw new EliminacionBloqueadaError(
            `El extracto tiene ${conAplicaciones} aplicación(es) relacionada(s). Elimina primero las que nunca se marcaron en SIESA; si alguna ya se registró, el extracto debe conservarse.`,
          );
        }
        const { count } = await tx.extractoMovimiento.deleteMany({
          where: { tenantId, extractoId: id },
        });
        await tx.extractoBancario.deleteMany({ where: { id, tenantId } });
        await tx.auditoria.create({
          data: {
            tenantId,
            usuarioId: quien.id,
            accion: "EXTRACTO_ELIMINADO",
            detalle: `${quien.nombre} eliminó el extracto "${extracto.archivoNombre}" (${extracto.banco}) con ${count} movimiento(s). Motivo: ${motivo}`,
            entidadTipo: "ExtractoBancario",
            entidadId: id,
            datosAnteriores: JSON.stringify({
              id,
              banco: extracto.banco,
              cuenta: extracto.cuenta,
              archivoNombre: extracto.archivoNombre,
              hashSha256: extracto.hashSha256,
              paginas: extracto.paginas,
              periodoDesde: extracto.periodoDesde,
              periodoHasta: extracto.periodoHasta,
              cargadoPorNombre: extracto.cargadoPorNombre,
              cargadoEn: extracto.createdAt,
              movimientos: count,
            }),
            datosNuevos: JSON.stringify({ eliminado: true, motivo }),
          },
        });
        return extracto.archivoRuta;
      });
      if (archivoRuta === null) return res.status(404).json({ message: "Extracto no encontrado." });
      borrarArchivoExtracto(archivoRuta);
      return res.json({ ok: true });
    } catch (error) {
      if (error instanceof EliminacionBloqueadaError)
        return res.status(409).json({ message: error.message });
      if (esViolacionDeFk(error)) {
        return res.status(409).json({
          message:
            "Se relacionó un abono de este extracto mientras se eliminaba. Actualiza y reintenta.",
        });
      }
      throw error;
    }
  } catch (error) {
    console.error("Error al eliminar el extracto:", error);
    return res.status(500).json({ message: "Error al eliminar el extracto." });
  }
};

/**
 * DELETE /movimientos/:id — elimina un movimiento del extracto (p. ej. una línea
 * mal leída). Definitivo, con auditoría y motivo; se bloquea si tiene aplicaciones.
 */
export const eliminarMovimiento = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const id = String(req.params.id);
    const { motivo } = req.body as { motivo: string };
    const quien = actor(req);
    try {
      const eliminado = await req.tenantPrisma!.$transaction(async (tx) => {
        const mov = await tx.extractoMovimiento.findFirst({ where: { id, tenantId } });
        if (!mov) return false;
        const conAplicaciones = await tx.carteraConciliacionAplicacion.count({
          where: { tenantId, movimientoId: id },
        });
        if (conAplicaciones > 0) {
          throw new EliminacionBloqueadaError(
            "El movimiento tiene aplicaciones relacionadas. Elimina primero las que nunca se marcaron en SIESA; si alguna ya se registró, el movimiento debe conservarse.",
          );
        }
        await tx.extractoMovimiento.deleteMany({ where: { id, tenantId } });
        await tx.auditoria.create({
          data: {
            tenantId,
            usuarioId: quien.id,
            accion: "EXTRACTO_MOVIMIENTO_ELIMINADO",
            detalle: `${quien.nombre} eliminó un movimiento de ${aNumero(mov.valorAbs).toLocaleString("es-CO")} ("${mov.descripcion.slice(0, 80)}"). Motivo: ${motivo}`,
            entidadTipo: "ExtractoMovimiento",
            entidadId: id,
            datosAnteriores: JSON.stringify({
              id,
              extractoId: mov.extractoId,
              orden: mov.orden,
              paginaPdf: mov.paginaPdf,
              fecha: mov.fecha,
              descripcion: mov.descripcion,
              valorAbs: aNumero(mov.valorAbs),
              clasificacion: mov.clasificacion,
              clasificacionOriginal: mov.clasificacionOriginal,
            }),
            datosNuevos: JSON.stringify({ eliminado: true, motivo }),
          },
        });
        return true;
      });
      if (!eliminado) return res.status(404).json({ message: "Movimiento no encontrado." });
      return res.json({ ok: true });
    } catch (error) {
      if (error instanceof EliminacionBloqueadaError)
        return res.status(409).json({ message: error.message });
      if (esViolacionDeFk(error)) {
        return res.status(409).json({
          message: "Se relacionó este abono mientras se eliminaba. Actualiza y reintenta.",
        });
      }
      throw error;
    }
  } catch (error) {
    console.error("Error al eliminar el movimiento:", error);
    return res.status(500).json({ message: "Error al eliminar el movimiento." });
  }
};

/** POST /movimientos/:id/verificar-abono — un no clasificable pasa a ABONO_CIERTO. */
export const verificarAbono = (req: AuthenticatedRequest, res: Response) =>
  reclasificar(req, res, "ABONO_CIERTO");

/** POST /movimientos/:id/clasificar-debito — un no clasificable pasa a DEBITO (no es un descarte). */
export const clasificarDebito = (req: AuthenticatedRequest, res: Response) =>
  reclasificar(req, res, "DEBITO");

/** GET /movimientos/:id/sugerencias — candidatos por coincidencia exacta (nunca aplica nada). */
export const sugerenciasMovimiento = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const db = req.tenantPrisma!;
    const id = String(req.params.id);
    const movimiento = await db.extractoMovimiento.findFirst({ where: { id, tenantId } });
    if (!movimiento) return res.status(404).json({ message: "Movimiento no encontrado." });
    if (movimiento.clasificacion !== "ABONO_CIERTO") {
      return res.status(409).json({
        message: "Solo los abonos verificados reciben sugerencias. Verifica primero el movimiento.",
      });
    }
    const valorAbs = aNumero(movimiento.valorAbs);
    const aplicado = (await aplicadoPorMovimiento(db, tenantId, [id])).get(id) ?? 0;
    const valorPendiente = valorPendienteAbono(valorAbs, aplicado);
    const abiertas = await cargarFacturasAbiertas(db, tenantId);
    const paraCruces = abiertas.map((f) => paraCruce(f));
    const cruce = sugerirCruces(
      { valorPendiente, descripcion: movimiento.descripcion },
      paraCruces,
      tercerosDeFacturas(paraCruces),
    );
    // Datos de las facturas sugeridas, para armar el reparto sin otra consulta.
    const idsSugeridos = new Set(cruce.sugerencias.flatMap((x) => x.facturaIds));
    const facturas = abiertas
      .filter((f) => idsSugeridos.has(f.id))
      .map((f) => ({
        id: f.id,
        terceroRowId: f.terceroRowId,
        terceroNit: f.terceroNit,
        terceroNombre: f.terceroNombre,
        tipoDocto: f.tipoDocto,
        prefijo: f.prefijo,
        consecutivo: f.consecutivo,
        nroCuota: f.nroCuota,
        fechaVencimiento: f.fechaVencimiento,
        monedaDocumento: f.monedaDocumento,
        saldoSiesa: f.saldoSiesaNum,
        saldoPorConciliar: f.saldoPorConciliar,
        descuentoPorReflejar: f.descuentoPorReflejar,
        estadoSiesa: f.estadoSiesa,
      }));
    return res.json({ valorAbs, valorAplicado: aplicado, valorPendiente, ...cruce, facturas });
  } catch (error) {
    console.error("Error al calcular las sugerencias del movimiento:", error);
    return res.status(500).json({ message: "Error al calcular las sugerencias." });
  }
};
