import { Response } from "express";
import { Prisma, FuenteBiometrica } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";

/**
 * API administrativa de FuenteBiometrica (Fase 6). Sigue exactamente el
 * patrón de siesa-sync.controller.ts: tenantId siempre desde req.user, nunca
 * del body; lookups de un recurso puntual usan findFirst({id, tenantId}) —
 * 404 (no 403) si existe pero es de otro tenant, para no filtrar su
 * existencia.
 *
 * Proveedores soportados: solo "anviz" por ahora (el único adaptador
 * implementado, ver server/src/integrations/crosschex). Rechazar cualquier
 * otro valor evita crear una fuente que ningún adaptador sabrá sincronizar.
 */
const PROVEEDORES_SOPORTADOS = ["anviz"] as const;

type FuenteConUltimaSincronizacion = FuenteBiometrica & {
  sincronizaciones: Array<{
    id: string;
    estado: string;
    iniciadoEn: Date;
    finalizadoEn: Date | null;
  }>;
};

function serializarFuente(fuente: FuenteConUltimaSincronizacion) {
  const ultima = fuente.sincronizaciones[0] ?? null;
  return {
    id: fuente.id,
    nombre: fuente.nombre,
    proveedor: fuente.proveedor,
    activa: fuente.activa,
    lastProcessedLogId: fuente.lastProcessedLogId,
    createdAt: fuente.createdAt,
    updatedAt: fuente.updatedAt,
    ultimaSincronizacion: ultima
      ? {
          id: ultima.id,
          estado: ultima.estado,
          iniciadoEn: ultima.iniciadoEn,
          finalizadoEn: ultima.finalizadoEn,
        }
      : null,
  };
}

const INCLUDE_ULTIMA_SINCRONIZACION = {
  sincronizaciones: {
    orderBy: { iniciadoEn: "desc" as const },
    take: 1,
    select: { id: true, estado: true, iniciadoEn: true, finalizadoEn: true },
  },
};

/** Lista las fuentes del tenant actual, con el estado de su última
 * sincronización resuelto en la misma consulta (sin N+1). */
export async function listarFuentesBiometricas(req: AuthenticatedRequest, res: Response) {
  try {
    const tenantId = req.user!.tenantId;
    const fuentes = await prisma.fuenteBiometrica.findMany({
      where: { tenantId },
      include: INCLUDE_ULTIMA_SINCRONIZACION,
      orderBy: { nombre: "asc" },
    });
    return res.json(fuentes.map(serializarFuente));
  } catch (error) {
    console.error("Error al listar fuentes biométricas:", error);
    return res.status(500).json({ message: "Error al obtener las fuentes biométricas." });
  }
}

export async function obtenerFuenteBiometrica(req: AuthenticatedRequest, res: Response) {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;

    const fuente = await prisma.fuenteBiometrica.findFirst({
      where: { id, tenantId },
      include: INCLUDE_ULTIMA_SINCRONIZACION,
    });
    if (!fuente) return res.status(404).json({ message: "Fuente biométrica no encontrada." });

    return res.json(serializarFuente(fuente));
  } catch (error) {
    console.error("Error al consultar fuente biométrica:", error);
    return res.status(500).json({ message: "Error al obtener la fuente biométrica." });
  }
}

/**
 * Crea una FuenteBiometrica. Deliberadamente NO acepta ninguna ruta de
 * archivo ni configuración de conexión: eso vive exclusivamente en
 * CROSSCHEX_MDB_PATH del servidor (crosschex.config.ts). El único vínculo
 * entre esta fila y el archivo real es `nombre`, resuelto server-side por
 * quien configure el entorno — la API nunca ve ni acepta una ruta.
 */
/**
 * Con la configuración actual hay UN solo CrossChex.mdb por instalación
 * (CROSSCHEX_MDB_PATH es global): todas las fuentes activas leerían el mismo
 * archivo y sus marcaciones se copiarían a cada tenant. Por eso solo puede
 * haber una fuente activa en toda la instalación. El mensaje no revela a qué
 * tenant pertenece la otra fuente.
 */
const MENSAJE_FUENTE_ACTIVA_UNICA =
  "Ya hay una fuente biométrica activa en esta instalación. Con la configuración actual (un solo archivo CrossChex.mdb) solo puede haber una; desactívala antes de activar otra.";

/**
 * El nombre de la fuente es único en TODA la instalación (SEC-13, pendiente de
 * decisión), así que el 409 no puede evitar que se note que el nombre está
 * tomado; al menos no afirma que exista una fuente ni da pistas de quién es.
 */
const MENSAJE_NOMBRE_NO_DISPONIBLE =
  "No se puede usar ese nombre para la fuente biométrica. Elige otro nombre.";

const MENSAJE_SINCRONIZACION_EN_CURSO =
  "Hay una sincronización biométrica en curso. Espera a que termine antes de crear o activar una fuente.";

export async function crearFuenteBiometrica(req: AuthenticatedRequest, res: Response) {
  try {
    const tenantId = req.user!.tenantId;
    const { nombre, proveedor } = req.body ?? {};

    if (typeof nombre !== "string" || nombre.trim().length < 3 || nombre.trim().length > 50) {
      return res
        .status(400)
        .json({ message: "El nombre de la fuente es obligatorio (3 a 50 caracteres)." });
    }
    const proveedorFinal = proveedor === undefined ? "anviz" : proveedor;
    if (!PROVEEDORES_SOPORTADOS.includes(proveedorFinal)) {
      return res.status(400).json({
        message: `Proveedor no soportado. Valores permitidos: ${PROVEEDORES_SOPORTADOS.join(", ")}.`,
      });
    }

    if ((await prisma.fuenteBiometrica.count({ where: { activa: true } })) > 0) {
      return res.status(409).json({ message: MENSAJE_FUENTE_ACTIVA_UNICA });
    }
    // Cambiar de fuente a media corrida dejaría leer el mismo .mdb para otro tenant.
    if ((await prisma.sincronizacionBiometricoLog.count({ where: { estado: "EN_CURSO" } })) > 0) {
      return res.status(409).json({ message: MENSAJE_SINCRONIZACION_EN_CURSO });
    }

    const fuente = await prisma.$transaction(async (tx) => {
      const creada = await tx.fuenteBiometrica.create({
        data: { tenantId, nombre: nombre.trim(), proveedor: proveedorFinal },
      });
      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: req.user!.id,
          accion: "BIOMETRICO_FUENTE_CREADA",
          detalle: `${req.user!.nombre} creó la fuente biométrica "${creada.nombre}" (${creada.proveedor}).`,
          entidadTipo: "FuenteBiometrica",
          entidadId: creada.id,
        },
      });
      return creada;
    });

    return res.status(201).json(serializarFuente({ ...fuente, sincronizaciones: [] }));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json({ message: MENSAJE_NOMBRE_NO_DISPONIBLE });
    }
    console.error("Error al crear fuente biométrica:", error);
    return res.status(500).json({ message: "Error al crear la fuente biométrica." });
  }
}

/**
 * Solo permite tocar `nombre` y `activa`. tenantId, proveedor y
 * lastProcessedLogId son inmutables desde la API — el cursor solo lo mueve
 * el propio servicio de sincronización, nunca un humano.
 */
export async function actualizarFuenteBiometrica(req: AuthenticatedRequest, res: Response) {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    const { nombre, activa } = req.body ?? {};

    const fuente = await prisma.fuenteBiometrica.findFirst({ where: { id, tenantId } });
    if (!fuente) return res.status(404).json({ message: "Fuente biométrica no encontrada." });

    const data: Prisma.FuenteBiometricaUpdateInput = {};
    if (nombre !== undefined) {
      if (typeof nombre !== "string" || nombre.trim().length < 3 || nombre.trim().length > 50) {
        return res.status(400).json({ message: "El nombre debe tener entre 3 y 50 caracteres." });
      }
      data.nombre = nombre.trim();
    }
    if (activa !== undefined) {
      if (typeof activa !== "boolean") {
        return res.status(400).json({ message: "'activa' debe ser booleano." });
      }
      data.activa = activa;
      if (activa && !fuente.activa) {
        const otras = await prisma.fuenteBiometrica.count({
          where: { activa: true, id: { not: id } },
        });
        if (otras > 0) return res.status(409).json({ message: MENSAJE_FUENTE_ACTIVA_UNICA });
        const corridas = await prisma.sincronizacionBiometricoLog.count({
          where: { estado: "EN_CURSO" },
        });
        if (corridas > 0) return res.status(409).json({ message: MENSAJE_SINCRONIZACION_EN_CURSO });
      }
    }
    if (Object.keys(data).length === 0) {
      return res.status(400).json({ message: "No se envió ningún campo válido para actualizar." });
    }

    const actualizada = await prisma.$transaction(async (tx) => {
      const f = await tx.fuenteBiometrica.update({ where: { id }, data });
      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: req.user!.id,
          accion: "BIOMETRICO_FUENTE_EDITADA",
          detalle: `${req.user!.nombre} editó la fuente biométrica "${fuente.nombre}".`,
          entidadTipo: "FuenteBiometrica",
          entidadId: fuente.id,
        },
      });
      return f;
    });

    return res.json(serializarFuente({ ...actualizada, sincronizaciones: [] }));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json({ message: MENSAJE_NOMBRE_NO_DISPONIBLE });
    }
    console.error("Error al actualizar fuente biométrica:", error);
    return res.status(500).json({ message: "Error al actualizar la fuente biométrica." });
  }
}

/**
 * "Eliminar" es desactivar (activa=false), reutilizando el campo que YA
 * existe en el modelo — no se agrega un campo `eliminado` nuevo solo para
 * esto. Nunca se borra físicamente: MarcacionBiometrica, EmpleadoBiometrico
 * y SincronizacionBiometricoLog tienen FKs hacia esta tabla (varias con
 * onDelete NO ACTION), así que un DELETE físico fallaría igual si hay
 * historial, y aunque no lo hubiera, perder la fila pierde la identidad de
 * la fuente para logs futuros. Una fuente inactiva simplemente deja de
 * sincronizarse (el scheduler solo procesa `activa: true`).
 */
export async function desactivarFuenteBiometrica(req: AuthenticatedRequest, res: Response) {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;

    const fuente = await prisma.fuenteBiometrica.findFirst({ where: { id, tenantId } });
    if (!fuente) return res.status(404).json({ message: "Fuente biométrica no encontrada." });

    if (!fuente.activa) {
      return res.json(serializarFuente({ ...fuente, sincronizaciones: [] }));
    }

    const actualizada = await prisma.$transaction(async (tx) => {
      const f = await tx.fuenteBiometrica.update({ where: { id }, data: { activa: false } });
      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: req.user!.id,
          accion: "BIOMETRICO_FUENTE_DESACTIVADA",
          detalle: `${req.user!.nombre} desactivó la fuente biométrica "${fuente.nombre}".`,
          entidadTipo: "FuenteBiometrica",
          entidadId: fuente.id,
        },
      });
      return f;
    });

    return res.json(serializarFuente({ ...actualizada, sincronizaciones: [] }));
  } catch (error) {
    console.error("Error al desactivar fuente biométrica:", error);
    return res.status(500).json({ message: "Error al desactivar la fuente biométrica." });
  }
}
