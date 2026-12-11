import { Response } from "express";
import { Prisma } from "@prisma/client";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";
import type { TenantPrisma } from "../../lib/tenant-prisma";
import {
  aCentavos,
  observarReflejo,
  saldoPorConciliar,
  type AplicacionParaSaldo,
} from "../../domain/creditos/conciliacion-saldo";
import { valorPendienteAbono } from "../../domain/creditos/conciliacion-extracto";
import { actor, aNumero } from "./conciliacion-cartera.datos";
import { resolverCiaSiesa } from "../../lib/siesa-tenant";
import { respuestaErrorSiesa } from "../../lib/siesa-errores";
import { leerEstadoFilasSiesa } from "../integraciones-siesa/siesa-cartera-conciliacion.service";

/**
 * Aplicaciones: la relación CONFIRMADA por una persona entre un abono y una
 * factura de la copia. Es una hoja de trabajo previa al registro del pago en
 * SIESA (una persona importa allá el archivo): RicoSoft nunca escribe en SIESA.
 * El único cambio de estado automático es MARCADA → REFLEJADA, cuando la
 * sincronización ve que el saldo bajó exactamente lo enviado.
 *
 *   LISTA_PARA_SIESA ──descargar archivo──▶ MARCADA_EN_SIESA ──sincronizar──▶ REFLEJADA
 *        │  ▲                          │
 *        │  └────────── devolver ──────┘
 *        ├── eliminar (solo si NUNCA se marcó; borrado definitivo con auditoría)
 *        └── anular   (solo si alguna vez se marcó; conserva la fila)
 *
 * Concurrencia: cada mutación toma bloqueos de fila (UPDLOCK/HOLDLOCK) en orden
 * fijo y valida dentro de la transacción; la auditoría va en la MISMA
 * transacción, así que si falla no queda ningún cambio.
 */

/** Rechazo de NEGOCIO (nunca reintentable): lleva el estado HTTP y el mensaje. */
class ErrorNegocio extends Error {
  constructor(
    public readonly status: number,
    mensaje: string,
  ) {
    super(mensaje);
  }
}

const esErrorDeConcurrencia = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  (error.code === "P2034" || error.code === "P2028");

/** Reintenta hasta 3 veces las colisiones TRANSITORIAS de locks; los rechazos de negocio no se reintentan. */
async function conReintento<T>(intentar: () => Promise<T>, etiqueta: string): Promise<T> {
  const MAX = 3;
  for (let intento = 1; intento <= MAX; intento += 1) {
    try {
      return await intentar();
    } catch (error) {
      if (!esErrorDeConcurrencia(error) || intento === MAX) throw error;
      console.warn(`Conflicto de concurrencia al ${etiqueta}, reintentando (${intento}/${MAX})...`);
    }
  }
  throw new Error("conReintento: estado inesperado.");
}

async function ejecutar(
  res: Response,
  etiqueta: string,
  accion: () => Promise<unknown>,
  estado = 200,
) {
  try {
    const cuerpo = await conReintento(accion, etiqueta);
    return res.status(estado).json(cuerpo);
  } catch (error) {
    if (error instanceof ErrorNegocio)
      return res.status(error.status).json({ message: error.message });
    if (esErrorDeConcurrencia(error)) {
      return res.status(409).json({
        message: "Otra persona está modificando lo mismo. Inténtalo de nuevo en un momento.",
      });
    }
    console.error(`Error al ${etiqueta}:`, error);
    return res.status(500).json({ message: `Error al ${etiqueta}.` });
  }
}

const aplicacionParaSaldo = (a: {
  estado: string;
  valorAplicado: Prisma.Decimal;
  saldoSiesaAlMarcar: Prisma.Decimal | null;
}): AplicacionParaSaldo => ({
  estado: a.estado,
  valorAplicado: aNumero(a.valorAplicado),
  saldoSiesaAlMarcar: a.saldoSiesaAlMarcar == null ? null : aNumero(a.saldoSiesaAlMarcar),
});

const ESTADOS_APLICACION = [
  "LISTA_PARA_SIESA",
  "MARCADA_EN_SIESA",
  "REFLEJADA",
  "ANULADA",
] as const;

// ---------------------------------------------------------------------------
// Confirmar
// ---------------------------------------------------------------------------

/**
 * POST /movimientos/:id/confirmar — relaciona un abono con una o varias facturas
 * (total, parcial o repartido; el sobrante del abono queda pendiente). Es la
 * MISMA acción para una sugerencia (origen SUGERIDA) y para una relación manual.
 */
export const confirmarAplicaciones = (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const db = req.tenantPrisma!;
  const movimientoId = String(req.params.id);
  const { origen, aplicaciones } = req.body as {
    origen: "SUGERIDA" | "MANUAL";
    aplicaciones: Array<{ facturaId: string; valor: number; saldoVisto: number }>;
  };
  const quien = actor(req);
  // Orden fijo de bloqueo: dos confirmaciones que comparten facturas no se interbloquean.
  const facturaIds = [...new Set(aplicaciones.map((a) => a.facturaId))].sort();

  return ejecutar(
    res,
    "confirmar la aplicación del abono",
    () =>
      db.$transaction(
        async (tx) => {
          const bloqueado = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT [id] FROM [dbo].[ExtractoMovimiento] WITH (UPDLOCK, HOLDLOCK)
            WHERE [id] = ${movimientoId} AND [tenantId] = ${tenantId}`;
          if (bloqueado.length === 0) throw new ErrorNegocio(404, "Movimiento no encontrado.");
          await tx.$queryRaw`
            SELECT [id] FROM [dbo].[CarteraConciliacionFactura] WITH (UPDLOCK, HOLDLOCK)
            WHERE [tenantId] = ${tenantId} AND [id] IN (${Prisma.join(facturaIds)})
            ORDER BY [id]`;

          const movimiento = await tx.extractoMovimiento.findFirst({
            where: { id: movimientoId, tenantId },
          });
          if (!movimiento) throw new ErrorNegocio(404, "Movimiento no encontrado.");
          if (movimiento.clasificacion !== "ABONO_CIERTO") {
            throw new ErrorNegocio(
              409,
              "Solo un abono verificado se puede aplicar. Verifica primero el movimiento.",
            );
          }

          const yaAplicado = await tx.carteraConciliacionAplicacion.aggregate({
            where: { tenantId, movimientoId, estado: { not: "ANULADA" } },
            _sum: { valorAplicado: true },
          });
          const valorAbs = aNumero(movimiento.valorAbs);
          const pendienteCent = aCentavos(
            valorPendienteAbono(valorAbs, aNumero(yaAplicado._sum.valorAplicado)),
          );
          const nuevoCent = aplicaciones.reduce((acc, a) => acc + aCentavos(a.valor), 0);
          if (nuevoCent > pendienteCent) {
            throw new ErrorNegocio(
              409,
              `El reparto (${(nuevoCent / 100).toLocaleString("es-CO")}) supera el valor pendiente del abono (${(pendienteCent / 100).toLocaleString("es-CO")}).`,
            );
          }

          const facturas = await tx.carteraConciliacionFactura.findMany({
            where: { tenantId, id: { in: facturaIds } },
          });
          if (facturas.length !== facturaIds.length) {
            throw new ErrorNegocio(404, "Alguna de las facturas no existe en la copia de cartera.");
          }
          const descontantes = await tx.carteraConciliacionAplicacion.findMany({
            where: {
              tenantId,
              facturaId: { in: facturaIds },
              estado: { in: ["LISTA_PARA_SIESA", "MARCADA_EN_SIESA"] },
            },
            select: {
              facturaId: true,
              estado: true,
              valorAplicado: true,
              saldoSiesaAlMarcar: true,
            },
          });

          for (const a of aplicaciones) {
            const factura = facturas.find((f) => f.id === a.facturaId)!;
            const etiqueta =
              `${factura.terceroNombre ?? "cliente"} ${factura.tipoDocto ?? ""} ${factura.consecutivo ?? ""}`.trim();
            if (factura.estadoSiesa !== "ABIERTA") {
              throw new ErrorNegocio(409, `La factura ${etiqueta} ya no está abierta en SIESA.`);
            }
            const saldo = aNumero(factura.saldoSiesa);
            if (aCentavos(a.saldoVisto) !== aCentavos(saldo)) {
              throw new ErrorNegocio(
                409,
                `El saldo de la factura ${etiqueta} cambió en SIESA (ahora ${saldo.toLocaleString("es-CO")}). Revisa y vuelve a intentar.`,
              );
            }
            const porConciliar = saldoPorConciliar(
              saldo,
              descontantes.filter((d) => d.facturaId === a.facturaId).map(aplicacionParaSaldo),
            );
            if (aCentavos(a.valor) > aCentavos(porConciliar)) {
              throw new ErrorNegocio(
                409,
                `El valor aplicado a la factura ${etiqueta} supera su saldo por conciliar (${porConciliar.toLocaleString("es-CO")}).`,
              );
            }
          }

          const creadas = [];
          for (const a of aplicaciones) {
            creadas.push(
              await tx.carteraConciliacionAplicacion.create({
                data: {
                  tenantId,
                  movimientoId,
                  facturaId: a.facturaId,
                  valorAplicado: a.valor,
                  origen,
                  estado: "LISTA_PARA_SIESA",
                  confirmadaPorId: quien.id,
                  confirmadaPorNombre: quien.nombre,
                },
              }),
            );
          }

          await tx.auditoria.create({
            data: {
              tenantId,
              usuarioId: quien.id,
              accion: "CONCILIACION_APLICACION_CONFIRMADA",
              detalle: `${quien.nombre} relacionó un abono de ${valorAbs.toLocaleString("es-CO")} con ${creadas.length} factura(s) (${origen === "SUGERIDA" ? "sugerencia aceptada" : "relación manual"}), por ${(nuevoCent / 100).toLocaleString("es-CO")}.`,
              entidadTipo: "ExtractoMovimiento",
              entidadId: movimientoId,
              datosNuevos: JSON.stringify({
                origen,
                aplicaciones: creadas.map((c) => ({
                  id: c.id,
                  facturaId: c.facturaId,
                  valor: aNumero(c.valorAplicado),
                })),
              }),
            },
          });

          return {
            aplicaciones: creadas.map((c) => ({
              id: c.id,
              facturaId: c.facturaId,
              valorAplicado: aNumero(c.valorAplicado),
              estado: c.estado,
            })),
            valorPendiente: (pendienteCent - nuevoCent) / 100,
          };
        },
        { timeout: 60_000, maxWait: 10_000 },
      ),
    201,
  );
};

// ---------------------------------------------------------------------------
// Listar
// ---------------------------------------------------------------------------

/**
 * GET /aplicaciones?estado=ACTIVAS|LISTA_PARA_SIESA|MARCADA_EN_SIESA|REFLEJADA|ANULADA
 * Cada aplicación MARCADA trae la OBSERVACIÓN del reflejo (por factura): la
 * sincronización solo observa, nunca decide.
 */
export const listarAplicaciones = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const db = req.tenantPrisma!;
    const pedido = String(req.query.estado ?? "ACTIVAS");
    const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
    const pageSize = Math.min(
      100,
      Math.max(1, Number.parseInt(String(req.query.pageSize ?? "25"), 10) || 25),
    );
    const where: Prisma.CarteraConciliacionAplicacionWhereInput = { tenantId };
    if ((ESTADOS_APLICACION as readonly string[]).includes(pedido)) where.estado = pedido;
    else where.estado = { in: ["LISTA_PARA_SIESA", "MARCADA_EN_SIESA"] };

    const [total, filas] = await Promise.all([
      db.carteraConciliacionAplicacion.count({ where }),
      db.carteraConciliacionAplicacion.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          movimiento: {
            select: {
              fecha: true,
              descripcion: true,
              valorAbs: true,
              extracto: { select: { banco: true } },
            },
          },
          factura: {
            select: {
              terceroNombre: true,
              terceroNit: true,
              tipoDocto: true,
              prefijo: true,
              consecutivo: true,
              saldoSiesa: true,
              estadoSiesa: true,
              fechaVencimiento: true,
            },
          },
        },
      }),
    ]);

    // Observación del reflejo, por factura, con TODAS sus aplicaciones marcadas.
    const facturaIdsMarcadas = [
      ...new Set(filas.filter((f) => f.estado === "MARCADA_EN_SIESA").map((f) => f.facturaId)),
    ];
    const marcadasPorFactura = new Map<string, AplicacionParaSaldo[]>();
    if (facturaIdsMarcadas.length > 0) {
      const marcadas = await db.carteraConciliacionAplicacion.findMany({
        where: { tenantId, estado: "MARCADA_EN_SIESA", facturaId: { in: facturaIdsMarcadas } },
        select: { facturaId: true, estado: true, valorAplicado: true, saldoSiesaAlMarcar: true },
      });
      for (const m of marcadas) {
        const lista = marcadasPorFactura.get(m.facturaId) ?? [];
        lista.push(aplicacionParaSaldo(m));
        marcadasPorFactura.set(m.facturaId, lista);
      }
    }

    const items = filas.map((a) => ({
      id: a.id,
      movimientoId: a.movimientoId,
      facturaId: a.facturaId,
      valorAplicado: aNumero(a.valorAplicado),
      origen: a.origen,
      estado: a.estado,
      confirmadaPorNombre: a.confirmadaPorNombre,
      creadaEn: a.createdAt,
      primeraMarcaEn: a.primeraMarcaEn,
      marcadaPorNombre: a.marcadaPorNombre,
      marcadaEn: a.marcadaEn,
      saldoSiesaAlMarcar: a.saldoSiesaAlMarcar == null ? null : aNumero(a.saldoSiesaAlMarcar),
      reflejoVerificadoPorNombre: a.reflejoVerificadoPorNombre,
      reflejoVerificadoEn: a.reflejoVerificadoEn,
      notaReflejo: a.notaReflejo,
      anuladaPorNombre: a.anuladaPorNombre,
      anuladaEn: a.anuladaEn,
      motivoAnulacion: a.motivoAnulacion,
      /** Se puede ELIMINAR solo si nunca se marcó; si alguna vez se marcó, solo ANULAR. */
      puedeEliminar: a.estado === "LISTA_PARA_SIESA" && a.primeraMarcaEn === null,
      puedeAnular: a.estado === "LISTA_PARA_SIESA" && a.primeraMarcaEn !== null,
      movimiento: {
        fecha: a.movimiento.fecha,
        descripcion: a.movimiento.descripcion,
        valorAbs: aNumero(a.movimiento.valorAbs),
        banco: a.movimiento.extracto.banco,
      },
      factura: {
        terceroNombre: a.factura.terceroNombre,
        terceroNit: a.factura.terceroNit,
        tipoDocto: a.factura.tipoDocto,
        prefijo: a.factura.prefijo,
        consecutivo: a.factura.consecutivo,
        saldoSiesa: aNumero(a.factura.saldoSiesa),
        estadoSiesa: a.factura.estadoSiesa,
        fechaVencimiento: a.factura.fechaVencimiento,
      },
      reflejo:
        a.estado === "MARCADA_EN_SIESA"
          ? observarReflejo({
              estadoSiesa: a.factura.estadoSiesa,
              saldoSiesaActual: aNumero(a.factura.saldoSiesa),
              aplicaciones: marcadasPorFactura.get(a.facturaId) ?? [],
            })
          : null,
    }));

    return res.json({
      items,
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (error) {
    console.error("Error al listar las aplicaciones de conciliación:", error);
    return res.status(500).json({ message: "Error al listar las aplicaciones." });
  }
};

// ---------------------------------------------------------------------------
// Ciclo de vida de una aplicación
// ---------------------------------------------------------------------------

/** Lee la aplicación del tenant dentro de la transacción (con la factura para validar). */
async function leerAplicacion(
  aplicaciones: TenantPrisma["carteraConciliacionAplicacion"],
  tenantId: string,
  id: string,
) {
  const app = await aplicaciones.findFirst({
    where: { id, tenantId },
    include: {
      factura: {
        select: {
          saldoSiesa: true,
          estadoSiesa: true,
          terceroNombre: true,
          tipoDocto: true,
          prefijo: true,
          consecutivo: true,
        },
      },
      movimiento: { select: { descripcion: true, valorAbs: true, fecha: true } },
    },
  });
  if (!app) throw new ErrorNegocio(404, "Aplicación no encontrada.");
  return app;
}

/**
 * Pasa una aplicación a MARCADA_EN_SIESA dentro de la transacción. `saldoBase` es el
 * saldo de SIESA contra el que luego se compara; sin él se usa el de la copia.
 */
async function marcarEnTx(
  tx: Pick<TenantPrisma, "carteraConciliacionAplicacion" | "auditoria">,
  tenantId: string,
  id: string,
  quien: ReturnType<typeof actor>,
  saldoBase?: number,
) {
  const app = await leerAplicacion(tx.carteraConciliacionAplicacion, tenantId, id);
  if (app.estado !== "LISTA_PARA_SIESA") {
    throw new ErrorNegocio(409, "Solo una aplicación lista para SIESA se puede marcar.");
  }
  if (app.factura.estadoSiesa !== "ABIERTA") {
    throw new ErrorNegocio(409, "La factura ya no está abierta en SIESA.");
  }
  const saldo = saldoBase ?? aNumero(app.factura.saldoSiesa);
  const ahora = new Date();
  const { count } = await tx.carteraConciliacionAplicacion.updateMany({
    where: { id, tenantId, estado: "LISTA_PARA_SIESA" },
    data: {
      estado: "MARCADA_EN_SIESA",
      marcadaPorId: quien.id,
      marcadaPorNombre: quien.nombre,
      marcadaEn: ahora,
      // La primera marca nunca se borra ni se sobrescribe: decide si se puede ELIMINAR.
      primeraMarcaEn: app.primeraMarcaEn ?? ahora,
      saldoSiesaAlMarcar: saldo,
    },
  });
  if (count === 0)
    throw new ErrorNegocio(409, "La aplicación cambió de estado. Actualiza y reintenta.");
  await tx.auditoria.create({
    data: {
      tenantId,
      usuarioId: quien.id,
      accion: "CONCILIACION_APLICACION_MARCADA_SIESA",
      detalle: `${quien.nombre} marcó como enviada a SIESA una aplicación de ${aNumero(app.valorAplicado).toLocaleString("es-CO")} (saldo de SIESA visto: ${saldo.toLocaleString("es-CO")}).`,
      entidadTipo: "CarteraConciliacionAplicacion",
      entidadId: id,
      datosAnteriores: JSON.stringify({ estado: "LISTA_PARA_SIESA" }),
      datosNuevos: JSON.stringify({ estado: "MARCADA_EN_SIESA", saldoSiesaAlMarcar: saldo }),
    },
  });
}

/** POST /aplicaciones/:id/marcar-aplicada-siesa — la persona ya registró el pago a mano en SIESA. */
export const marcarAplicadaSiesa = (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const id = String(req.params.id);
  const quien = actor(req);
  return ejecutar(res, "marcar la aplicación como registrada en SIESA", () =>
    req.tenantPrisma!.$transaction(async (tx) => {
      await marcarEnTx(tx, tenantId, id, quien);
      return { ok: true, estado: "MARCADA_EN_SIESA" };
    }),
  );
};

/**
 * POST /aplicaciones/marcar-enviadas — se descargó el archivo para SIESA: sus pagos
 * quedan como enviados (no vuelven a salir en otro archivo). Todos o ninguno. El
 * saldo base se lee de SIESA en este momento, no de la copia (puede estar atrasada).
 */
export const marcarEnviadas = async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const db = req.tenantPrisma!;
  const quien = actor(req);
  const ids = [...new Set((req.body as { aplicacionIds: string[] }).aplicacionIds)];

  let saldos: Map<string, number>;
  try {
    const cia = await resolverCiaSiesa(tenantId);
    if (cia === null) {
      return res.status(400).json({ message: "Este tenant no tiene compañía de Siesa." });
    }
    const filas = await db.carteraConciliacionAplicacion.findMany({
      where: { tenantId, id: { in: ids } },
      select: { id: true, factura: { select: { siesaRowId: true } } },
    });
    if (filas.length !== ids.length) {
      return res
        .status(404)
        .json({ message: "Algún pago ya no existe. Genera el archivo de nuevo." });
    }
    const enSiesa = await leerEstadoFilasSiesa(
      cia,
      filas.map((f) => f.factura.siesaRowId),
    );
    saldos = new Map(
      filas.flatMap((f) => {
        const estado = enSiesa.get(f.factura.siesaRowId);
        return estado ? [[f.id, estado.saldo] as const] : [];
      }),
    );
  } catch (error) {
    console.error("Error al preparar los pagos enviados a Siesa:", error);
    const siesa = respuestaErrorSiesa(error);
    return res
      .status(siesa?.status ?? 500)
      .json({ message: siesa?.message ?? "No fue posible marcar los pagos como enviados." });
  }

  return ejecutar(res, "marcar los pagos como enviados a SIESA", () =>
    db.$transaction(
      async (tx) => {
        for (const id of ids) await marcarEnTx(tx, tenantId, id, quien, saldos.get(id));
        return { ok: true, enviadas: ids.length };
      },
      { timeout: 60_000, maxWait: 10_000 },
    ),
  );
};

/** POST /aplicaciones/:id/devolver-a-lista — la persona reconoce que NO está (bien) registrada en SIESA. */
export const devolverALista = (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const id = String(req.params.id);
  const quien = actor(req);
  return ejecutar(res, "devolver la aplicación a la lista", () =>
    req.tenantPrisma!.$transaction(async (tx) => {
      const app = await leerAplicacion(tx.carteraConciliacionAplicacion, tenantId, id);
      if (app.estado !== "MARCADA_EN_SIESA") {
        throw new ErrorNegocio(409, "Solo una aplicación marcada en SIESA se puede devolver.");
      }
      const { count } = await tx.carteraConciliacionAplicacion.updateMany({
        where: { id, tenantId, estado: "MARCADA_EN_SIESA" },
        // `primeraMarcaEn` se conserva: sigue valiendo que alguna vez se marcó.
        data: {
          estado: "LISTA_PARA_SIESA",
          marcadaPorId: null,
          marcadaPorNombre: null,
          marcadaEn: null,
          saldoSiesaAlMarcar: null,
        },
      });
      if (count === 0)
        throw new ErrorNegocio(409, "La aplicación cambió de estado. Actualiza y reintenta.");
      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: quien.id,
          accion: "CONCILIACION_APLICACION_DEVUELTA",
          detalle: `${quien.nombre} devolvió a "lista para SIESA" una aplicación de ${aNumero(app.valorAplicado).toLocaleString("es-CO")} que estaba marcada como registrada.`,
          entidadTipo: "CarteraConciliacionAplicacion",
          entidadId: id,
          datosAnteriores: JSON.stringify({ estado: "MARCADA_EN_SIESA" }),
          datosNuevos: JSON.stringify({ estado: "LISTA_PARA_SIESA" }),
        },
      });
      return { ok: true, estado: "LISTA_PARA_SIESA" };
    }),
  );
};

/**
 * POST /aplicaciones/:id/verificar-reflejo — la PERSONA verifica que el saldo
 * sincronizado ya refleja el pago: la aplicación deja de descontar. Si la
 * observación no es COINCIDE, la nota explicando por qué es obligatoria.
 */
export const verificarReflejo = (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const id = String(req.params.id);
  const quien = actor(req);
  const nota = (req.body as { nota?: string }).nota;
  return ejecutar(res, "verificar el reflejo en SIESA", () =>
    req.tenantPrisma!.$transaction(async (tx) => {
      const app = await leerAplicacion(tx.carteraConciliacionAplicacion, tenantId, id);
      if (app.estado !== "MARCADA_EN_SIESA") {
        throw new ErrorNegocio(409, "Solo una aplicación marcada en SIESA se puede verificar.");
      }
      const marcadas = await tx.carteraConciliacionAplicacion.findMany({
        where: { tenantId, facturaId: app.facturaId, estado: "MARCADA_EN_SIESA" },
        select: { estado: true, valorAplicado: true, saldoSiesaAlMarcar: true },
      });
      const observacion = observarReflejo({
        estadoSiesa: app.factura.estadoSiesa,
        saldoSiesaActual: aNumero(app.factura.saldoSiesa),
        aplicaciones: marcadas.map(aplicacionParaSaldo),
      });
      if (observacion?.observacion !== "COINCIDE" && !nota) {
        throw new ErrorNegocio(
          400,
          "El saldo de SIESA no coincide con lo marcado: escribe una nota explicando por qué se verifica igual (p. ej. otro pago, retención).",
        );
      }
      const { count } = await tx.carteraConciliacionAplicacion.updateMany({
        where: { id, tenantId, estado: "MARCADA_EN_SIESA" },
        data: {
          estado: "REFLEJADA",
          reflejoVerificadoPorId: quien.id,
          reflejoVerificadoPorNombre: quien.nombre,
          reflejoVerificadoEn: new Date(),
          notaReflejo: nota ?? null,
        },
      });
      if (count === 0)
        throw new ErrorNegocio(409, "La aplicación cambió de estado. Actualiza y reintenta.");
      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: quien.id,
          accion: "CONCILIACION_REFLEJO_VERIFICADO",
          detalle: `${quien.nombre} verificó el reflejo en SIESA de una aplicación de ${aNumero(app.valorAplicado).toLocaleString("es-CO")} (observación: ${observacion?.observacion ?? "sin observación"}).`,
          entidadTipo: "CarteraConciliacionAplicacion",
          entidadId: id,
          datosAnteriores: JSON.stringify({ estado: "MARCADA_EN_SIESA" }),
          datosNuevos: JSON.stringify({ estado: "REFLEJADA", observacion, nota: nota ?? null }),
        },
      });
      return { ok: true, estado: "REFLEJADA" };
    }),
  );
};

/**
 * POST /aplicaciones/:id/anular — solo si alguna vez se marcó y se devolvió.
 * Conserva la fila (borrarla podría ocultar un pago real ya registrado en SIESA).
 */
export const anularAplicacion = (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const id = String(req.params.id);
  const quien = actor(req);
  const { motivo } = req.body as { motivo: string };
  return ejecutar(res, "anular la aplicación", () =>
    req.tenantPrisma!.$transaction(async (tx) => {
      const app = await leerAplicacion(tx.carteraConciliacionAplicacion, tenantId, id);
      if (app.estado === "MARCADA_EN_SIESA") {
        throw new ErrorNegocio(409, "Devuelve primero la aplicación a la lista antes de anularla.");
      }
      if (app.estado !== "LISTA_PARA_SIESA") {
        throw new ErrorNegocio(409, "Esta aplicación ya no se puede anular.");
      }
      if (app.primeraMarcaEn === null) {
        throw new ErrorNegocio(
          409,
          "Esta aplicación nunca se marcó como registrada en SIESA: usa Eliminar en lugar de Anular.",
        );
      }
      const { count } = await tx.carteraConciliacionAplicacion.updateMany({
        where: { id, tenantId, estado: "LISTA_PARA_SIESA", primeraMarcaEn: { not: null } },
        data: {
          estado: "ANULADA",
          anuladaPorId: quien.id,
          anuladaPorNombre: quien.nombre,
          anuladaEn: new Date(),
          motivoAnulacion: motivo,
        },
      });
      if (count === 0)
        throw new ErrorNegocio(409, "La aplicación cambió de estado. Actualiza y reintenta.");
      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: quien.id,
          accion: "CONCILIACION_APLICACION_ANULADA",
          detalle: `${quien.nombre} anuló una aplicación de ${aNumero(app.valorAplicado).toLocaleString("es-CO")}. Motivo: ${motivo}`,
          entidadTipo: "CarteraConciliacionAplicacion",
          entidadId: id,
          datosAnteriores: JSON.stringify({ estado: "LISTA_PARA_SIESA" }),
          datosNuevos: JSON.stringify({ estado: "ANULADA", motivo }),
        },
      });
      return { ok: true, estado: "ANULADA" };
    }),
  );
};

/**
 * DELETE /aplicaciones/:id — ELIMINACIÓN DEFINITIVA, solo si la aplicación nunca
 * se marcó como registrada en SIESA. No pierde trazabilidad: en la MISMA
 * transacción queda un registro de auditoría con una foto completa de lo
 * borrado y el motivo; si la auditoría falla, no se borra nada.
 */
export const eliminarAplicacion = (req: AuthenticatedRequest, res: Response) => {
  const tenantId = req.user!.tenantId;
  const id = String(req.params.id);
  const quien = actor(req);
  const { motivo } = req.body as { motivo: string };
  return ejecutar(res, "eliminar la aplicación", () =>
    req.tenantPrisma!.$transaction(async (tx) => {
      const app = await leerAplicacion(tx.carteraConciliacionAplicacion, tenantId, id);
      if (app.estado !== "LISTA_PARA_SIESA" || app.primeraMarcaEn !== null) {
        throw new ErrorNegocio(
          409,
          app.primeraMarcaEn !== null
            ? "Esta aplicación ya se marcó alguna vez como registrada en SIESA: no se puede eliminar, solo anular."
            : "Solo se puede eliminar una aplicación que está lista para SIESA.",
        );
      }
      // Condicional: si otra persona la marcó entre la lectura y el borrado, no se borra.
      const { count } = await tx.carteraConciliacionAplicacion.deleteMany({
        where: { id, tenantId, estado: "LISTA_PARA_SIESA", primeraMarcaEn: null },
      });
      if (count === 0)
        throw new ErrorNegocio(409, "La aplicación cambió de estado. Actualiza y reintenta.");
      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: quien.id,
          accion: "CONCILIACION_APLICACION_ELIMINADA",
          detalle: `${quien.nombre} eliminó una aplicación de ${aNumero(app.valorAplicado).toLocaleString("es-CO")} (${app.factura.terceroNombre ?? "cliente"} ${app.factura.tipoDocto ?? ""} ${app.factura.consecutivo ?? ""}). Motivo: ${motivo}`,
          entidadTipo: "CarteraConciliacionAplicacion",
          entidadId: id,
          datosAnteriores: JSON.stringify({
            id: app.id,
            movimientoId: app.movimientoId,
            facturaId: app.facturaId,
            valorAplicado: aNumero(app.valorAplicado),
            origen: app.origen,
            estado: app.estado,
            confirmadaPorId: app.confirmadaPorId,
            confirmadaPorNombre: app.confirmadaPorNombre,
            creadaEn: app.createdAt,
            movimiento: {
              fecha: app.movimiento.fecha,
              descripcion: app.movimiento.descripcion,
              valorAbs: aNumero(app.movimiento.valorAbs),
            },
          }),
          datosNuevos: JSON.stringify({ eliminada: true, motivo }),
        },
      });
      return { ok: true };
    }),
  );
};
