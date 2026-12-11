import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { resolverCiaSiesa } from "../../lib/siesa-tenant";
import { leerBodegasSiesa } from "../integraciones-siesa/siesa-inventario.service";
import { leerCotizacionSiesa } from "../integraciones-siesa/siesa-pedidos.service";
import { crearProformaSchema } from "./proformas.schemas";
import { siguienteNumeroProforma, avanzarContadorProforma } from "./proformas-consecutivo";
import { ESTADO_PROFORMA } from "./proformas-estados";

type ProformaCreada = Prisma.ProformaGetPayload<{ include: { items: true } }>;

export type ResultadoRegistroProforma =
  { status: 201; proforma: ProformaCreada } | { status: 400 | 409 | 500 | 502; message: string };

/** Valida que cada bodegaRowId enviado por el cliente pertenezca de verdad
 * a la compañía Siesa del tenant actual — nunca se confía en un rowid
 * arbitrario del body, mismo criterio que ya usa toma-fisica.controller.ts
 * para bodegaRowId. Devuelve un mensaje de error o null si todo es válido. */
export async function validarBodegasDelTenant(
  siesaCiaId: number | null,
  items: { bodegaRowId?: number | null }[],
): Promise<string | null> {
  const rowIds = [...new Set(items.map((it) => it.bodegaRowId).filter((id): id is number => !!id))];
  if (rowIds.length === 0) return null;
  if (!siesaCiaId) return "Este tenant no tiene Siesa configurado para validar bodegas.";

  const bodegas = await leerBodegasSiesa(siesaCiaId);
  const validas = new Set(bodegas.map((b) => b.bodegaRowId));
  const invalida = rowIds.find((id) => !validas.has(id));
  if (invalida !== undefined) {
    return `La bodega ${invalida} no pertenece a la compañía de este tenant en Siesa.`;
  }
  return null;
}

/** SQL Server no reporta meta.target como array de columnas (a diferencia de
 * Postgres/MySQL) — aquí siempre es un string tipo "dbo.Proforma". La única
 * restricción única que puede chocar al crear/actualizar una Proforma es
 * @@unique([tenantId, numero]) (el id es un UUID recién generado, nunca
 * colisiona), así que cualquier P2002 sobre este modelo en este flujo es la
 * violación de número duplicado. */
export function esP2002DeProforma(error: unknown): error is Prisma.PrismaClientKnownRequestError {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002" &&
    error.meta?.modelName === "Proforma"
  );
}

/** P2002 de los índices únicos filtrados "una proforma ACTIVA por cotización"
 * (Proforma_tenantId_cotizacionId[Externo]_activa_filtered_uq, migración
 * 20261205101000): dos solicitudes simultáneas pasaron el chequeo de la
 * aplicación para la MISMA cotización. NO es una colisión de número. */
export function esViolacionCotizacionActiva(error: unknown): boolean {
  return esP2002DeProforma(error) && /cotizacion/i.test(String(error.meta?.target ?? ""));
}

/** P2002 por el número de proforma (@@unique([tenantId, numero])). */
export function esViolacionUnicidad(error: unknown): boolean {
  return esP2002DeProforma(error) && !esViolacionCotizacionActiva(error);
}

/** P2002 sobre ConfiguracionComercial: dos transacciones intentaron crear a la
 * vez la fila del contador del tenant (unique tenantId). Es una carrera
 * benigna: se reintenta la transacción, que ya encontrará la fila. */
export function esViolacionContadorConsecutivo(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002" &&
    error.meta?.modelName === "ConfiguracionComercial"
  );
}

/** Conflicto de escritura/deadlock transitorio de SQL Server (P2034). */
export function esConflictoTransitorio(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034";
}

/** Señaliza el 409 de duplicado detectado DENTRO de la transacción de
 * creación (re-chequeo contra condición de carrera) — se distingue de
 * esViolacionUnicidad (P2002 de número) en el catch de registrarProforma. */
class DuplicadoCotizacionError extends Error {}

/** Tope de reintentos del consecutivo automático ante carreras (P2002). */
const MAX_INTENTOS_NUMERO_AUTOMATICO = 8;

/**
 * Crea una proforma (desde el formulario o desde una cotización interna): valida los datos,
 * revalida la cotización de origen, asigna el consecutivo, evita duplicados y audita.
 * No conoce HTTP: devuelve la proforma o el motivo del rechazo con su código.
 */
export async function registrarProforma(
  tenantId: string,
  actor: { id: string; nombre: string },
  datos: unknown,
): Promise<ResultadoRegistroProforma> {
  const parseo = crearProformaSchema.safeParse(datos);
  if (!parseo.success) {
    return { status: 400, message: parseo.error.errors[0]?.message ?? "Datos inválidos." };
  }
  // numero: sugerido/editable (GET /proformas/siguiente-numero calcula
  // SIEMPRE el real MAX(numero)+1 del tenant, fresco, nunca un contador
  // aparte) — si el usuario lo edita a mano en el diálogo (botón "Editar"
  // junto al campo), se respeta tal cual; si no, se usa el consecutivo real
  // calculado aquí mismo dentro de la transacción.
  const {
    items,
    numero: numeroSolicitado,
    cotizacionIdExterno,
    cotizacionId,
    ...encabezado
  } = parseo.data;

  const siesaCiaId = await resolverCiaSiesa(tenantId);
  const errorBodegas = await validarBodegasDelTenant(siesaCiaId, items);
  if (errorBodegas) {
    return { status: 400, message: errorBodegas };
  }

  // Cotización INTERNA de RicoSoft (módulo Comercial → Gestión Comercial):
  // independiente de cotizacionIdExterno (Siesa), nunca se confía en el
  // número que mande el frontend — se revalida contra la propia tabla
  // Cotizacion, acotada al tenant. Misma regla anti-duplicados que ya existe
  // para cotizacionIdExterno: solo una Proforma activa por Cotización.
  let cotizacionInterna: { id: string; numero: number } | null = null;
  if (cotizacionId) {
    const cot = await prisma.cotizacion.findFirst({
      where: { id: cotizacionId, tenantId },
      select: { id: true, numero: true, estado: true },
    });
    if (!cot) {
      return { status: 400, message: "La cotización indicada no existe en este tenant." };
    }
    if (cot.estado === "ANULADA" || cot.estado === "RECHAZADA") {
      return {
        status: 400,
        message: `La cotización COT-${cot.numero} está ${cot.estado.toLowerCase()} y no puede generar una proforma.`,
      };
    }
    cotizacionInterna = { id: cot.id, numero: cot.numero };

    const duplicadaInterna = await prisma.proforma.findFirst({
      where: { tenantId, cotizacionId, estado: { not: ESTADO_PROFORMA.ANULADA } },
      select: { numero: true },
    });
    if (duplicadaInterna) {
      return {
        status: 409,
        message: `La cotización COT-${cot.numero} ya tiene una proforma activa: ${duplicadaInterna.numero}.`,
      };
    }
  }

  // Si viene una cotización de origen, se revalida SIEMPRE contra Siesa
  // (nunca se confía en cotizacionNumero/erpDocumentoNumero que mande el
  // frontend) y se acota a la compañía Siesa de este tenant.
  let cotizacionValidada: { numero: string; erpDocumentoNumero: string | null } | null = null;
  if (cotizacionIdExterno) {
    if (!siesaCiaId) {
      return { status: 400, message: "Este tenant no tiene Siesa configurado." };
    }
    let cotizacion;
    try {
      cotizacion = await leerCotizacionSiesa(siesaCiaId, cotizacionIdExterno);
    } catch (error) {
      console.error("Error validando la cotización contra Siesa:", error);
      return { status: 502, message: "No fue posible validar la cotización con Siesa." };
    }
    if (!cotizacion) {
      return { status: 400, message: "La cotización indicada no existe en esta compañía." };
    }
    cotizacionValidada = {
      numero: cotizacion.cotizacionNumero,
      erpDocumentoNumero: cotizacion.erpDocumentoNumero,
    };

    // Anti-duplicados: no permitir una segunda proforma ACTIVA sobre la
    // misma cotización, del mismo tenant. Una proforma anulada no bloquea.
    const duplicada = await prisma.proforma.findFirst({
      where: { tenantId, cotizacionIdExterno, estado: { not: ESTADO_PROFORMA.ANULADA } },
      select: { numero: true },
    });
    if (duplicada) {
      return {
        status: 409,
        message: `La cotización ${cotizacion.cotizacionNumero} ya tiene una proforma activa: ${duplicada.numero}.`,
      };
    }
  }

  try {
    const crearEnTransaccion = () =>
      prisma.$transaction(async (tx) => {
        // Respeta un número editado a mano (numeroSolicitado); si no vino
        // ninguno, calcula el consecutivo real fresco dentro de esta misma
        // transacción.
        const numero = numeroSolicitado ?? (await siguienteNumeroProforma(tx, tenantId));

        // Re-chequeo de duplicados dentro de la misma transacción, para cerrar
        // la ventana de carrera entre la validación de arriba y el commit.
        if (cotizacionIdExterno) {
          const duplicada = await tx.proforma.findFirst({
            where: { tenantId, cotizacionIdExterno, estado: { not: ESTADO_PROFORMA.ANULADA } },
            select: { numero: true },
          });
          if (duplicada) {
            throw new DuplicadoCotizacionError(
              `La cotización ${cotizacionValidada?.numero} ya tiene una proforma activa: ${duplicada.numero}.`,
            );
          }
        }
        if (cotizacionInterna) {
          const duplicadaInterna = await tx.proforma.findFirst({
            where: {
              tenantId,
              cotizacionId: cotizacionInterna.id,
              estado: { not: ESTADO_PROFORMA.ANULADA },
            },
            select: { numero: true },
          });
          if (duplicadaInterna) {
            throw new DuplicadoCotizacionError(
              `La cotización COT-${cotizacionInterna.numero} ya tiene una proforma activa: ${duplicadaInterna.numero}.`,
            );
          }
        }

        const proformaCreada = await tx.proforma.create({
          data: {
            tenantId,
            numero,
            ...encabezado,
            cotizacionOrigen: cotizacionIdExterno ? "siesa" : cotizacionInterna ? "ricosoft" : null,
            cotizacionIdExterno: cotizacionIdExterno ?? null,
            cotizacionId: cotizacionInterna?.id ?? null,
            cotizacionNumero:
              cotizacionValidada?.numero ??
              (cotizacionInterna
                ? `COT-${String(cotizacionInterna.numero).padStart(5, "0")}`
                : null),
            erpDocumentoNumero: cotizacionValidada?.erpDocumentoNumero ?? null,
            creadoPorId: actor.id,
            creadoPorNombre: actor.nombre,
            items: {
              create: items.map((it, idx) => ({
                orden: idx,
                itemRowId: it.itemRowId ?? null,
                referencia: it.referencia ?? null,
                descripcion: it.descripcion,
                bodegaRowId: it.bodegaRowId ?? null,
                bodega: it.bodega ?? null,
                unidadMedida: it.unidadMedida ?? null,
                cantidad: it.cantidad,
                precioUnitario: it.precioUnitario,
                descuentoPct: it.descuentoPct,
                ivaPct: it.ivaPct,
              })),
            },
          },
          include: { items: { orderBy: { orden: "asc" } } },
        });

        // Contador monotónico del tenant: max(contador, numero + 1). Un número
        // manual menor al vigente no lo reduce; si esto falla, la proforma
        // también se revierte (misma transacción).
        await avanzarContadorProforma(tx, tenantId, proformaCreada.numero);

        // La cotización interna queda CONVERTIDA una vez que tiene una proforma
        // activa — no se recalcula ni se modifica ningún otro dato de la
        // cotización; solo su estado.
        if (cotizacionInterna) {
          await tx.cotizacion.update({
            where: { id: cotizacionInterna.id },
            data: { estado: "CONVERTIDA" },
          });
          await tx.auditoria.create({
            data: {
              tenantId,
              usuarioId: actor.id,
              accion: "PROFORMA_CREADA_DESDE_COTIZACION",
              detalle: `${actor.nombre} creó la proforma ${proformaCreada.numero} desde la cotización COT-${cotizacionInterna.numero}.`,
              entidadTipo: "Proforma",
              entidadId: proformaCreada.id,
            },
          });
        }

        return proformaCreada;
      });

    // Número AUTOMÁTICO: dos creaciones simultáneas pueden calcular el mismo
    // MAX+1; la que pierde choca contra @@unique([tenantId, numero]) (P2002),
    // su transacción se revierte completa y se reintenta con el máximo ya
    // actualizado, así ambas terminan con números distintos.
    // Contrato de reintentos (máx. MAX_INTENTOS_NUMERO_AUTOMATICO):
    //  - P2002 de número: SOLO en número automático. En número MANUAL es un
    //    409 legítimo (duplicado real), nunca se reintenta.
    //  - P2002 de ConfiguracionComercial (dos transacciones crean a la vez la
    //    fila del contador): benigna, se reintenta en manual y automático.
    //  - P2034 (write conflict/deadlock de SQL Server): conflicto
    //    transaccional genérico; reintentar es seguro también en manual porque
    //    la transacción revertida no dejó nada y la unicidad la sigue
    //    garantizando @@unique([tenantId, numero]) (no puede haber duplicados).
    let creada;
    for (let intento = 1; ; intento++) {
      try {
        creada = await crearEnTransaccion();
        break;
      } catch (error) {
        const reintentable =
          intento < MAX_INTENTOS_NUMERO_AUTOMATICO &&
          ((numeroSolicitado === undefined && esViolacionUnicidad(error)) ||
            esViolacionContadorConsecutivo(error) ||
            esConflictoTransitorio(error));
        if (!reintentable) throw error;
      }
    }
    return { status: 201, proforma: creada };
  } catch (error) {
    if (error instanceof DuplicadoCotizacionError) {
      return { status: 409, message: error.message };
    }
    if (esViolacionCotizacionActiva(error)) {
      return {
        status: 409,
        message:
          "Esa cotización ya tiene una proforma activa (otra solicitud la creó al mismo tiempo). Recarga la lista.",
      };
    }
    if (esViolacionUnicidad(error)) {
      return {
        status: 409,
        message:
          numeroSolicitado === undefined
            ? "No fue posible asignar un número consecutivo por alta concurrencia. Intenta de nuevo."
            : `Ya existe una proforma con el número ${numeroSolicitado}.`,
      };
    }
    console.error("Error creando la proforma:", error);
    return { status: 500, message: "No fue posible crear la proforma." };
  }
}
