import fs from "fs";
import path from "path";
import { Response, Request } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";
import { PERMISOS_SISTEMA } from "../../lib/permissions";
import { UPLOADS_DIR, moverArchivoDefinitivo } from "../../middleware/upload.middleware";
import {
  notificarPorPermiso,
  crearNotificacion,
  resolverPlantillaNotificacion,
} from "../../lib/notificaciones";
import { crearItemDeTrabajo, resolverItemDeTrabajo } from "../../lib/inbox";

const ESTADOS_VALIDOS = ["Pendiente", "Aprobada", "Pagada", "Rechazada"];
const PRIORIDADES_VALIDAS = ["Baja", "Media", "Alta", "Crítica", "Urgente"];
const MONEDAS_VALIDAS = ["COP", "USD"];

// Una solicitud de compra puede vincularse a UNA O VARIAS facturas (compras
// que se facturan parcialmente o en varios documentos) desde estos tres
// estados: Aprobada o Comprado (primera factura) y también Facturada (ya
// tiene al menos una factura vinculada, pero eso no la cierra — sigue
// disponible mientras el flujo de negocio no defina lo contrario; ver
// listarSolicitudesDisponiblesParaFactura en solicitudes.controller.ts, que
// además filtra por saldo pendiente > 0). Vincular la primera factura mueve
// la solicitud atómicamente a "Facturada" y la aprueba automáticamente (ver
// crearFactura); vincular facturas adicionales no cambia el estado (ya está
// en "Facturada"). Ver solicitudes.controller.ts para la máquina de estados
// completa de SolicitudCompra. Exportado porque solicitudes.controller.ts
// reutiliza esta misma lista al buscar solicitudes disponibles — nunca debe
// haber dos copias de este criterio.
export const ESTADOS_SC_VINCULABLES_A_FACTURA = ["Aprobada", "Comprado", "Facturada"];

// Transiciones de estado permitidas y el permiso requerido para ejecutarlas.
// "Pagada" NO está aquí a propósito: ya no se alcanza cambiando el estado a
// mano, sino registrando pagos reales (ver pagos.controller.ts). Si alguien
// intenta ponerlo directamente, TRANSICIONES["Pagada"] es undefined y cae en
// el mensaje "no se puede establecer directamente" más abajo.
const TRANSICIONES: Record<string, { desde: string[]; permiso: string }> = {
  Aprobada: { desde: ["Pendiente"], permiso: PERMISOS_SISTEMA.FACTURAS_APROBAR },
  Rechazada: { desde: ["Pendiente"], permiso: PERMISOS_SISTEMA.FACTURAS_RECHAZAR },
};

function serializar(f: FacturaConRelaciones) {
  const pagos = Array.isArray(f.pagos) ? f.pagos : [];
  const totalPagado = pagos
    .filter((p) => p.estado === "Confirmado")
    .reduce((acc: number, p) => acc + Number(p.valor), 0);
  const total = Number(f.total);

  // Alerta informativa (no bloqueante): si la factura está ligada a un
  // servicio recurrente y su total supera el costo configurado, se avisa
  // pero NUNCA se rechaza automáticamente (puede ser un cargo legítimo
  // adicional). Sirve como punto de partida para reglas configurables
  // futuras, no como validación dura.
  let alertaValor: { mensaje: string } | null = null;
  if (f.servicioRel) {
    const costoRecurrente = Number(f.servicioRel.costo);
    if (total > costoRecurrente) {
      alertaValor = {
        mensaje: `El valor de la factura ($${total.toLocaleString("es-CO")}) supera el valor recurrente configurado para "${f.servicioRel.nombreServicio}" ($${costoRecurrente.toLocaleString("es-CO")}).`,
      };
    }
  }

  return {
    id: f.id,
    empresaId: f.empresaId,
    numero: f.numero,
    proveedor: f.proveedor,
    nit: f.nit,
    servicioId: f.servicioId,
    servicio: f.servicioRel ? { id: f.servicioRel.id, nombre: f.servicioRel.nombreServicio } : null,
    solicitudCompraId: f.solicitudCompraId,
    // Trazabilidad: SC de origen -> cotización ganadora (proveedor, valor,
    // tiempo de entrega) -> quién aprobó la SC. Null cuando la factura no
    // viene de una solicitud interna (carga manual/servicio recurrente).
    solicitudCompraRel: f.solicitudCompraRel
      ? {
          id: f.solicitudCompraRel.id,
          item: f.solicitudCompraRel.item,
          estado: f.solicitudCompraRel.estado,
          aprobadaPor: f.solicitudCompraRel.resueltoPorNombre,
          aprobadaEn: f.solicitudCompraRel.fechaResolucion,
          cotizacionGanadora: f.solicitudCompraRel.cotizacionesProveedor?.[0]
            ? {
                proveedorId: f.solicitudCompraRel.cotizacionesProveedor[0].proveedorId,
                proveedorNombre: f.solicitudCompraRel.cotizacionesProveedor[0].proveedorNombre,
                proveedorNit: f.solicitudCompraRel.cotizacionesProveedor[0].proveedorNit,
                valorTotalCOP: Number(f.solicitudCompraRel.cotizacionesProveedor[0].valorTotalCOP),
                tiempoEntregaDias: f.solicitudCompraRel.cotizacionesProveedor[0].tiempoEntregaDias,
              }
            : null,
        }
      : null,
    centroCostos: f.centroCostos,
    area: f.area,
    responsable: f.responsable,
    fecha: f.fecha,
    vence: f.vence,
    // Datos de dónde/cómo pagarle al proveedor y condiciones de pago
    // negociadas, para el paso de "recepción de factura" antes de
    // consolidar el pago. Snapshot editable, no una referencia en vivo al
    // catálogo de Proveedor.
    condicionesPago: f.condicionesPago,
    datosPago: f.datosPago,
    subtotal: Number(f.subtotal),
    iva: Number(f.iva),
    total,
    moneda: f.moneda,
    estado: f.estado,
    // Derivada, no almacenada: evita duplicar la máquina de estados con un
    // campo "Vencida" que habría que mantener sincronizado aparte.
    vencida:
      (f.estado === "Pendiente" || f.estado === "Aprobada") && new Date(f.vence) < new Date(),
    prioridad: f.prioridad,
    origen: f.origen,
    totalPagado,
    saldoPendiente: total - totalPagado,
    alertaValor,
    archivo: f.archivoNombre
      ? {
          nombre: f.archivoNombre,
          mime: f.archivoMime,
          tamano: f.archivoTamano,
          subidoPor: f.archivoSubidoPorNombre,
          subidoEn: f.archivoSubidoEn,
        }
      : null,
    historial: (f.historial ?? []).map((h) => ({
      fecha: h.createdAt,
      actor: h.actor,
      accion: h.accion,
      detalle: h.detalle,
    })),
  };
}

const INCLUDE_FACTURA = {
  historial: { orderBy: { createdAt: "asc" as const } },
  servicioRel: { select: { id: true, nombreServicio: true, costo: true } },
  // Trazabilidad completa: de dónde salió esta factura (SC -> cotización
  // ganadora del cuadro comparativo -> proveedor, y quién aprobó la SC).
  solicitudCompraRel: {
    select: {
      id: true,
      item: true,
      estado: true,
      resueltoPorNombre: true,
      fechaResolucion: true,
      cotizacionesProveedor: {
        where: { esGanadora: true },
        select: {
          proveedorId: true,
          proveedorNombre: true,
          proveedorNit: true,
          valorTotalCOP: true,
          tiempoEntregaDias: true,
        },
      },
    },
  },
  pagos: { where: { estado: "Confirmado" as const }, select: { valor: true, estado: true } },
};

type FacturaConRelaciones = Prisma.FacturaGetPayload<{ include: typeof INCLUDE_FACTURA }>;

// H-02 (hardening 2026-09-20): mismo patrón que pagos.controller.ts
// (esErrorDeConcurrencia, M-10) — bajo carga concurrente real (dos facturas
// creándose casi al mismo tiempo, o simplemente muchas transacciones
// simultáneas contra la misma base), SQL Server puede resolver el conflicto
// de escritura entre transacciones con un P2034 ("write conflict or
// deadlock") en vez de serializarlas silenciosamente. Bajo contención aún
// mayor la misma colisión de locks puede manifestarse como P2028
// ("Transaction already closed", el timeout por defecto de 5s de la
// transacción interactiva agotado esperando el lock) en vez del P2034
// explícito — mismo conflicto transitorio, mismo tratamiento. No hay
// corrupción de datos (la transacción que pierde no persiste nada), pero
// sin este manejo el error genérico caía al catch de más abajo y respondía
// 500 — indistinguible de un error real para el cliente, y sin indicarle
// que reintentar normalmente basta. Detectado por
// compras-cotizaciones.integration.test.ts y facturas.tenant-prisma bajo la
// suite completa (muchos archivos de integración escribiendo en paralelo
// contra el mismo SQL Server real).
function esErrorDeConcurrencia(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === "P2034" || error.code === "P2028")
  );
}

/** Reintenta una operación de escritura hasta 3 veces si SQL Server la
 * aborta por conflicto de escritura (P2034) — recomendación oficial de
 * Prisma para este código: es una colisión transitoria de locks (confirmado
 * en la práctica: aparece tanto en la transacción de crearFactura como en
 * el UPDATE suelto de cambiarEstadoFactura bajo escritura concurrida real),
 * no un error de negocio, así que casi siempre basta con reintentar para
 * que la segunda (o tercera) vez sí serialice limpiamente contra la otra
 * transacción/sentencia. `etiqueta` es solo para el log de warning. */
async function conReintentoDeConcurrencia<T>(
  intentar: () => Promise<T>,
  etiqueta: string,
): Promise<T> {
  const MAX_INTENTOS = 3;
  for (let intento = 1; intento <= MAX_INTENTOS; intento += 1) {
    try {
      return await intentar();
    } catch (error) {
      if (!esErrorDeConcurrencia(error) || intento === MAX_INTENTOS) {
        throw error;
      }
      console.warn(
        `Conflicto de concurrencia (P2034) al ${etiqueta}, reintentando (${intento}/${MAX_INTENTOS})...`,
      );
    }
  }
  // Inalcanzable: el bucle siempre retorna o relanza en la última iteración.
  throw new Error("conReintentoDeConcurrencia: estado inesperado.");
}

export const listarFacturas = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { empresaId, estado, search, servicioId, solicitudCompraId, limit, page } = req.query;

    const where: Prisma.FacturaWhereInput = { tenantId, eliminado: false };
    if (typeof empresaId === "string" && empresaId) where.empresaId = empresaId;
    if (typeof estado === "string" && ESTADOS_VALIDOS.includes(estado)) where.estado = estado;
    if (typeof servicioId === "string" && servicioId) where.servicioId = servicioId;
    // Mismo patrón que servicioId — usado por "Facturas relacionadas" en el
    // detalle de Solicitud de Compra (ver useFacturasPorSolicitud), sin
    // duplicar el listado de facturas en un endpoint aparte.
    if (typeof solicitudCompraId === "string" && solicitudCompraId)
      where.solicitudCompraId = solicitudCompraId;
    if (typeof search === "string" && search.trim()) {
      const term = search.trim();
      where.OR = [
        { numero: { contains: term } },
        { proveedor: { contains: term } },
        { nit: { contains: term } },
        { responsable: { contains: term } },
      ];
    }

    // Paginación real: se activa solo cuando el caller manda `page` (el
    // listado principal de Facturas). Vistas puntuales como el detalle de un
    // servicio (useFacturasPorServicio) siguen pidiendo solo `limit` y
    // reciben el array plano de siempre — no es "paginación a medias", es un
    // contrato distinto para un caso de uso distinto (últimas N, no listado
    // paginable) que ya tenía su propio consumidor antes de este cambio.
    if (typeof page !== "undefined") {
      const pageNum = Math.max(1, Number.parseInt(String(page), 10) || 1);
      const pageSizeNum = Math.min(
        100,
        Math.max(1, Number.parseInt(String(req.query.pageSize ?? "25"), 10) || 25),
      );

      const [facturas, total] = await Promise.all([
        req.tenantPrisma!.factura.findMany({
          where,
          include: INCLUDE_FACTURA,
          orderBy: { createdAt: "desc" },
          skip: (pageNum - 1) * pageSizeNum,
          take: pageSizeNum,
        }),
        req.tenantPrisma!.factura.count({ where }),
      ]);

      return res.json({
        items: facturas.map(serializar),
        page: pageNum,
        pageSize: pageSizeNum,
        total,
        totalPages: Math.ceil(total / pageSizeNum),
      });
    }

    // `limit` es opcional: vistas como el detalle de un servicio piden solo
    // las últimas N facturas relacionadas en vez de cargar el histórico
    // completo del tenant. Sin `limit`, se mantiene el tope de seguridad de
    // siempre (1000) para no romper consumidores existentes que aún no piden
    // `page`.
    const limiteNum = Number.parseInt(String(limit ?? ""), 10);
    const take = Number.isFinite(limiteNum) && limiteNum > 0 ? Math.min(limiteNum, 1000) : 1000;

    const facturas = await req.tenantPrisma!.factura.findMany({
      where,
      include: INCLUDE_FACTURA,
      orderBy: { createdAt: "desc" },
      take,
    });

    return res.json(facturas.map(serializar));
  } catch (error) {
    console.error("Error al listar facturas:", error);
    return res.status(500).json({ message: "Error al obtener facturas." });
  }
};

export const obtenerFactura = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    const factura = await req.tenantPrisma!.factura.findFirst({
      where: { id, tenantId, eliminado: false },
      include: INCLUDE_FACTURA,
    });
    if (!factura) return res.status(404).json({ message: "Factura no encontrada." });
    return res.json(serializar(factura));
  } catch (error) {
    console.error("Error al obtener factura:", error);
    return res.status(500).json({ message: "Error al obtener la factura." });
  }
};

export const crearFactura = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const {
      empresaId,
      numero,
      proveedorId,
      proveedor,
      nit,
      servicioId,
      solicitudCompraId,
      centroCostos,
      area,
      responsableId,
      responsable,
      vence,
      subtotal,
      iva,
      moneda,
      prioridad,
      origen,
      condicionesPago,
      datosPago,
    } = req.body;

    // Una factura se relaciona con UNA sola cosa: solicitud de compra o
    // servicio/suscripción — nunca ambas a la vez (evita un origen ambiguo de
    // "por qué se aprobó esta factura sola").
    if ([solicitudCompraId, servicioId].filter(Boolean).length > 1) {
      return res.status(400).json({
        message:
          "Una factura solo puede relacionarse con una solicitud de compra o un servicio — no ambos a la vez.",
      });
    }

    // El servicio relacionado es opcional (no toda factura corresponde a un
    // servicio recurrente), pero si se envía debe existir en el mismo tenant
    // (IDOR) — igual que proveedor y responsable.
    let servicioDb: Awaited<ReturnType<typeof prisma.servicioSuscripcion.findFirst>> = null;
    if (servicioId) {
      servicioDb = await req.tenantPrisma!.servicioSuscripcion.findFirst({
        where: { id: servicioId, tenantId, eliminado: false },
      });
      if (!servicioDb) {
        return res.status(404).json({ message: "El servicio seleccionado no existe." });
      }
    }
    // Solicitud de compra que dio origen a esta factura: cierra el ciclo
    // solicitud (Aprobada/Comprado) -> factura final que se paga, y la
    // factura queda aprobada automáticamente (ver más abajo). Opcional.
    let solicitudDb: Awaited<ReturnType<typeof prisma.solicitudCompra.findFirst>> = null;
    if (solicitudCompraId) {
      solicitudDb = await req.tenantPrisma!.solicitudCompra.findFirst({
        where: { id: solicitudCompraId, tenantId, eliminado: false },
      });
      if (!solicitudDb) {
        return res.status(404).json({ message: "La solicitud de compra seleccionada no existe." });
      }
      if (!ESTADOS_SC_VINCULABLES_A_FACTURA.includes(solicitudDb.estado)) {
        return res.status(409).json({
          message: `La solicitud de compra debe estar Aprobada para vincular una factura (estado actual: "${solicitudDb.estado}").`,
        });
      }
    }

    // El proveedor puede venir del catálogo (proveedorId, preferido: nombre y
    // NIT se toman de ahí, nunca del texto que mande el cliente) o, por
    // compatibilidad con datos/flujos existentes, como texto libre si no se
    // selecciona ninguno del catálogo.
    let proveedorNombre = typeof proveedor === "string" ? proveedor : "";
    let proveedorNit = typeof nit === "string" ? nit : "";
    // Snapshot de condiciones/datos de pago del proveedor al momento de
    // recibir la factura: se copian del catálogo si hay proveedorId, pero
    // el body puede sobrescribirlos (p. ej. condiciones puntuales de esta
    // factura, distintas del default del proveedor).
    let condicionesPagoFinal: string | null =
      typeof condicionesPago === "string" && condicionesPago.trim() ? condicionesPago.trim() : null;
    let datosPagoFinal: string | null =
      typeof datosPago === "string" && datosPago.trim() ? datosPago.trim() : null;
    if (proveedorId) {
      const proveedorDb = await req.tenantPrisma!.proveedor.findFirst({
        where: { id: proveedorId, tenantId, activo: true },
      });
      if (!proveedorDb) {
        return res
          .status(404)
          .json({ message: "El proveedor seleccionado no existe o está inactivo." });
      }
      proveedorNombre = proveedorDb.nombre;
      proveedorNit = proveedorDb.nit;
      if (!condicionesPagoFinal) condicionesPagoFinal = proveedorDb.condicionesPago;
      if (!datosPagoFinal) datosPagoFinal = proveedorDb.datosPago;
    }

    // Mismo principio para el responsable: si viene responsableId, el nombre
    // se toma del usuario real del tenant, nunca del texto que mande el
    // cliente. Si no viene, se acepta el nombre en texto por compatibilidad.
    let responsableNombre = typeof responsable === "string" ? responsable : "";
    if (responsableId) {
      // User está deliberadamente fuera de MODELOS_TENANT_SCOPED (lecturas
      // cross-tenant legítimas en otros módulos, ver tenant-prisma.ts) — se
      // mantiene con el cliente global, con el mismo filtro manual de
      // tenantId que ya tenía antes de esta migración.
      const responsableDb = await prisma.user.findFirst({
        where: { id: responsableId, tenantId, activo: true },
      });
      if (!responsableDb) {
        return res
          .status(404)
          .json({ message: "El responsable seleccionado no existe o está inactivo." });
      }
      responsableNombre = responsableDb.nombre;
    }

    if (
      !empresaId ||
      !numero ||
      !proveedorNombre ||
      !proveedorNit ||
      !area ||
      !responsableNombre ||
      !vence
    ) {
      return res.status(400).json({ message: "Faltan campos obligatorios de la factura." });
    }
    const sub = Number(subtotal);
    const ivaNum = Number(iva);
    if (!Number.isFinite(sub) || sub < 0 || !Number.isFinite(ivaNum) || ivaNum < 0) {
      return res.status(400).json({ message: "Subtotal e IVA deben ser números no negativos." });
    }
    const monedaFinal = MONEDAS_VALIDAS.includes(moneda) ? moneda : "COP";
    const prioridadFinal = PRIORIDADES_VALIDAS.includes(prioridad) ? prioridad : "Media";

    // Solo las facturas activas cuentan para la unicidad del número: una
    // factura eliminada (soft-delete) no debe bloquear para siempre volver a
    // usar ese número.
    const existente = await req.tenantPrisma!.factura.findFirst({
      where: { tenantId, empresaId, numero, eliminado: false },
    });
    if (existente) {
      return res.status(409).json({
        message: `Ya existe una factura activa con el número "${numero}" para esta empresa.`,
      });
    }

    // Vincular a una SC ya Aprobada/Comprada aprueba la factura de una vez
    // (la decisión de fondo ya se tomó al aprobar la solicitud de compra con
    // su cotización ganadora) y cierra el ciclo de la solicitud a
    // "Facturada". Ambos cambios quedan en una sola transacción: nunca debe
    // quedar una factura aprobada con su solicitud todavía "Aprobada", ni
    // viceversa.
    //
    // Una factura de un servicio/suscripción recurrente (ej. internet,
    // licencias) tampoco pasa por aprobación: en el mundo real esa factura
    // ya la revisó y firmó el encargado del servicio antes de llegar a
    // Contabilidad — exigir una segunda aprobación en RicoSoft duplicaría un
    // control que ya ocurrió fuera del sistema.
    const autoAprobada = Boolean(solicitudDb || servicioDb);
    const historialInicial = solicitudDb
      ? [
          { actor: req.user!.nombre, accion: "Factura recibida", detalle: "Ingreso al sistema" },
          {
            actor: "Sistema",
            accion: "Factura aprobada automáticamente",
            detalle: `Vinculada a la solicitud de compra "${solicitudDb.item}", ya aprobada con cotización ganadora.`,
          },
        ]
      : servicioDb
        ? [
            { actor: req.user!.nombre, accion: "Factura recibida", detalle: "Ingreso al sistema" },
            {
              actor: "Sistema",
              accion: "Factura aprobada automáticamente",
              detalle: `Vinculada al servicio/suscripción "${servicioDb.nombreServicio}" — no requiere una segunda aprobación en RicoSoft.`,
            },
          ]
        : [{ actor: req.user!.nombre, accion: "Factura recibida", detalle: "Ingreso al sistema" }];

    const factura = await conReintentoDeConcurrencia(
      () =>
        req.tenantPrisma!.$transaction(async (tx) => {
          const creada = await tx.factura.create({
            data: {
              tenantId,
              empresaId,
              numero,
              proveedorId: proveedorId || null,
              proveedor: proveedorNombre,
              nit: proveedorNit,
              servicioId: servicioId || null,
              solicitudCompraId: solicitudCompraId || null,
              centroCostos: centroCostos || null,
              area,
              responsableId: responsableId || null,
              responsable: responsableNombre,
              vence: new Date(vence),
              condicionesPago: condicionesPagoFinal,
              datosPago: datosPagoFinal,
              subtotal: sub,
              iva: ivaNum,
              total: sub + ivaNum,
              moneda: monedaFinal,
              estado: autoAprobada ? "Aprobada" : "Pendiente",
              prioridad: prioridadFinal,
              origen: typeof origen === "string" ? origen : "Carga manual",
              historial: { create: historialInicial },
            },
            include: INCLUDE_FACTURA,
          });

          await tx.auditoria.create({
            data: {
              tenantId,
              usuarioId: req.user!.id,
              accion: "FACTURA_CREADA",
              detalle: `${req.user!.nombre} registró la factura "${creada.numero}" (${creada.proveedor})`,
            },
          });

          if (solicitudDb) {
            // Idempotente si ya estaba "Facturada" (segunda/tercera factura de
            // la misma solicitud) — no hay una transición real que registrar dos
            // veces, solo el mensaje de auditoría cambia para reflejarlo.
            const yaEstabaFacturada = solicitudDb.estado === "Facturada";
            if (!yaEstabaFacturada) {
              await tx.solicitudCompra.update({
                where: { id: solicitudDb.id },
                data: { estado: "Facturada" },
              });
            }
            await tx.auditoria.create({
              data: {
                tenantId,
                usuarioId: req.user!.id,
                accion: "SOLICITUD_COMPRA_FACTURADA",
                detalle: yaEstabaFacturada
                  ? `${req.user!.nombre} vinculó la factura "${creada.numero}" a la solicitud "${solicitudDb.item}" (factura adicional; la solicitud ya estaba "Facturada"); quedó aprobada automáticamente.`
                  : `${req.user!.nombre} vinculó la factura "${creada.numero}" a la solicitud "${solicitudDb.item}"; quedó aprobada automáticamente y la solicitud pasó a "Facturada".`,
              },
            });
          }

          return creada;
        }),
      "crear factura",
    );

    if (solicitudDb) {
      if (solicitudDb.solicitanteId) {
        const { titulo, mensaje } = await resolverPlantillaNotificacion(
          tenantId,
          "SOLICITUD_COMPRA_FACTURADA",
          { item: solicitudDb.item, numeroFactura: factura.numero },
          {
            titulo: "Tu solicitud de compra fue facturada",
            mensaje: `"${solicitudDb.item}" quedó facturada con la factura "${factura.numero}".`,
          },
        );
        await crearNotificacion({
          tenantId,
          usuarioId: solicitudDb.solicitanteId,
          tipo: "SOLICITUD_COMPRA_FACTURADA",
          titulo,
          mensaje,
          enlace: "/historia-compras?estado=Facturada",
        });
      }
    } else {
      const { titulo, mensaje } = await resolverPlantillaNotificacion(
        tenantId,
        "FACTURA_PENDIENTE_APROBACION",
        {
          numeroFactura: factura.numero,
          proveedor: factura.proveedor,
          empresaId: factura.empresaId,
        },
        {
          titulo: "Nueva factura pendiente de aprobación",
          mensaje: `Factura "${factura.numero}" de ${factura.proveedor} (${factura.empresaId}).`,
        },
      );
      await notificarPorPermiso(
        tenantId,
        PERMISOS_SISTEMA.FACTURAS_APROBAR,
        {
          tipo: "FACTURA_PENDIENTE",
          titulo,
          mensaje,
          enlace: "/facturas?estado=Pendiente",
        },
        { excluirUsuarioId: req.user!.id },
      );
      // Trabajo accionable para la Bandeja: se resuelve en cambiarEstadoFactura.
      await crearItemDeTrabajo(req.tenantPrisma!, {
        tenantId,
        tipo: "FACTURA_PENDIENTE",
        categoria: "APROBACION",
        sourceModule: "facturas",
        sourceEntityTipo: "Factura",
        sourceEntityId: factura.id,
        titulo,
        descripcion: mensaje,
        asignadoPermiso: PERMISOS_SISTEMA.FACTURAS_APROBAR,
        enlace: `/facturas/${factura.id}`,
      });
    }

    return res.status(201).json(serializar(factura));
  } catch (error) {
    if (esErrorDeConcurrencia(error)) {
      console.warn("Conflicto de concurrencia al crear factura (P2034):", error);
      return res.status(409).json({
        message:
          "Otra operación se procesó al mismo tiempo. Intenta registrar la factura de nuevo.",
      });
    }
    console.error("Error al crear factura:", error);
    return res.status(500).json({ message: "Error al registrar la factura." });
  }
};

/**
 * Edita las condiciones/datos de pago de una factura ya recibida (snapshot
 * copiado del proveedor al crearla, pero puede diferir de esta factura en
 * particular). Deliberadamente no toca ningún otro campo ni el estado.
 */
export const actualizarCondicionesPagoFactura = async (
  req: AuthenticatedRequest,
  res: Response,
) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    const { condicionesPago, datosPago } = req.body;

    const existente = await req.tenantPrisma!.factura.findFirst({
      where: { id, tenantId, eliminado: false },
    });
    if (!existente) return res.status(404).json({ message: "Factura no encontrada." });

    const actualizada = await req.tenantPrisma!.factura.update({
      where: { id },
      data: {
        ...(condicionesPago !== undefined
          ? {
              condicionesPago:
                typeof condicionesPago === "string" && condicionesPago.trim()
                  ? condicionesPago.trim()
                  : null,
            }
          : {}),
        ...(datosPago !== undefined
          ? {
              datosPago:
                typeof datosPago === "string" && datosPago.trim() ? datosPago.trim() : null,
            }
          : {}),
      },
      include: INCLUDE_FACTURA,
    });

    return res.json(serializar(actualizada));
  } catch (error) {
    console.error("Error al actualizar condiciones de pago de factura:", error);
    return res.status(500).json({ message: "Error al actualizar la factura." });
  }
};

export const cambiarEstadoFactura = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    const { estado: nuevoEstado, detalle } = req.body;

    if (!ESTADOS_VALIDOS.includes(nuevoEstado)) {
      return res.status(400).json({ message: "Estado no válido." });
    }

    const transicion = TRANSICIONES[nuevoEstado];
    if (!transicion) {
      return res
        .status(400)
        .json({ message: `No se puede establecer el estado "${nuevoEstado}" directamente.` });
    }

    const factura = await req.tenantPrisma!.factura.findFirst({
      where: { id, tenantId, eliminado: false },
    });
    if (!factura) return res.status(404).json({ message: "Factura no encontrada." });

    if (!transicion.desde.includes(factura.estado)) {
      return res.status(409).json({
        message: `No se puede pasar de "${factura.estado}" a "${nuevoEstado}".`,
      });
    }

    const tienePermiso = req.user!.isSuperadmin || req.user!.permisos.includes(transicion.permiso);
    if (!tienePermiso) {
      return res.status(403).json({ message: "No tienes permiso para realizar esta acción." });
    }

    const accionLabel =
      nuevoEstado === "Aprobada"
        ? "Factura aprobada"
        : nuevoEstado === "Rechazada"
          ? "Factura rechazada"
          : "Pago registrado";

    const actualizada = await conReintentoDeConcurrencia(
      () =>
        req.tenantPrisma!.factura.update({
          where: { id },
          data: {
            estado: nuevoEstado,
            historial: {
              create: {
                actor: req.user!.nombre,
                accion: accionLabel,
                detalle: typeof detalle === "string" ? detalle : undefined,
              },
            },
          },
          include: INCLUDE_FACTURA,
        }),
      "cambiar estado de factura",
    );

    await req.tenantPrisma!.auditoria.create({
      data: {
        tenantId,
        usuarioId: req.user!.id,
        accion: `FACTURA_${nuevoEstado.toUpperCase()}`,
        detalle: `${req.user!.nombre} cambió la factura "${factura.numero}" a "${nuevoEstado}"`,
      },
    });

    if (nuevoEstado === "Aprobada" || nuevoEstado === "Rechazada") {
      await resolverItemDeTrabajo(req.tenantPrisma!, {
        tenantId,
        sourceModule: "facturas",
        sourceEntityId: id,
        tipo: "FACTURA_PENDIENTE",
        resolvedByUsuarioId: req.user!.id,
      });
    }

    return res.json(serializar(actualizada));
  } catch (error) {
    if (esErrorDeConcurrencia(error)) {
      console.warn("Conflicto de concurrencia al cambiar estado de factura (P2034):", error);
      return res.status(409).json({
        message: "Otra operación se procesó al mismo tiempo sobre esta factura. Intenta de nuevo.",
      });
    }
    console.error("Error al cambiar estado de factura:", error);
    return res.status(500).json({ message: "Error al actualizar la factura." });
  }
};

/**
 * Recibe el archivo (PDF/imagen) adjunto a la factura. El middleware de
 * multer ya guardó el archivo en disco antes de llegar aquí; este handler
 * solo valida que la factura exista en el tenant del usuario y actualiza
 * los metadatos. Si la factura ya tenía un archivo, el anterior se borra
 * del disco (se reemplaza, no se acumulan versiones huérfanas).
 */
export const subirArchivoFactura = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    const archivo = (req as Request & { file?: Express.Multer.File }).file;

    if (!archivo) {
      return res.status(400).json({ message: "No se recibió ningún archivo." });
    }

    const factura = await req.tenantPrisma!.factura.findFirst({
      where: { id, tenantId, eliminado: false },
    });
    if (!factura) {
      fs.unlink(archivo.path, () => {});
      return res.status(404).json({ message: "Factura no encontrada." });
    }

    if (factura.archivoRuta) {
      const rutaAnterior = path.join(UPLOADS_DIR, factura.archivoRuta);
      fs.unlink(rutaAnterior, () => {});
    }

    // Solo hasta acá (tenant ya confirmado) se mueve el archivo de la
    // carpeta temporal a la carpeta real de esta factura.
    const archivoRuta = moverArchivoDefinitivo(UPLOADS_DIR, archivo, id);

    const actualizada = await req.tenantPrisma!.factura.update({
      where: { id },
      data: {
        archivoNombre: archivo.originalname,
        archivoRuta,
        archivoMime: archivo.mimetype,
        archivoTamano: archivo.size,
        archivoSubidoPorNombre: req.user!.nombre,
        archivoSubidoEn: new Date(),
        historial: {
          create: {
            actor: req.user!.nombre,
            accion: "Documento adjuntado",
            detalle: archivo.originalname,
          },
        },
      },
      include: INCLUDE_FACTURA,
    });

    await req.tenantPrisma!.auditoria.create({
      data: {
        tenantId,
        usuarioId: req.user!.id,
        accion: "FACTURA_ARCHIVO_ADJUNTADO",
        detalle: `${req.user!.nombre} adjuntó "${archivo.originalname}" a la factura "${factura.numero}"`,
      },
    });

    return res.status(201).json(serializar(actualizada));
  } catch (error) {
    console.error("Error al subir archivo de factura:", error);
    return res.status(500).json({ message: "Error al subir el archivo." });
  }
};

/**
 * Sirve el archivo adjunto para visualizarlo/descargarlo. Nunca se expone
 * un path público directo: siempre se busca la factura por tenant primero
 * y se lee del disco la ruta ya validada que quedó guardada en la BD.
 */
export const obtenerArchivoFactura = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;

    const factura = await req.tenantPrisma!.factura.findFirst({
      where: { id, tenantId, eliminado: false },
    });
    if (!factura || !factura.archivoRuta) {
      return res.status(404).json({ message: "Esta factura no tiene un archivo adjunto." });
    }

    const rutaAbsoluta = path.join(UPLOADS_DIR, factura.archivoRuta);
    if (!fs.existsSync(rutaAbsoluta)) {
      return res.status(404).json({ message: "El archivo ya no está disponible en el servidor." });
    }

    res.setHeader("Content-Type", factura.archivoMime || "application/octet-stream");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${encodeURIComponent(factura.archivoNombre || "documento")}"`,
    );
    return res.sendFile(rutaAbsoluta);
  } catch (error) {
    console.error("Error al obtener archivo de factura:", error);
    return res.status(500).json({ message: "Error al obtener el archivo." });
  }
};

export const eliminarArchivoFactura = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;

    const factura = await req.tenantPrisma!.factura.findFirst({
      where: { id, tenantId, eliminado: false },
    });
    if (!factura) return res.status(404).json({ message: "Factura no encontrada." });
    if (!factura.archivoRuta) {
      return res.status(404).json({ message: "Esta factura no tiene un archivo adjunto." });
    }

    fs.unlink(path.join(UPLOADS_DIR, factura.archivoRuta), () => {});

    const actualizada = await req.tenantPrisma!.factura.update({
      where: { id },
      data: {
        archivoNombre: null,
        archivoRuta: null,
        archivoMime: null,
        archivoTamano: null,
        archivoSubidoPorNombre: null,
        archivoSubidoEn: null,
        historial: {
          create: {
            actor: req.user!.nombre,
            accion: "Documento eliminado",
            detalle: factura.archivoNombre,
          },
        },
      },
      include: INCLUDE_FACTURA,
    });

    await req.tenantPrisma!.auditoria.create({
      data: {
        tenantId,
        usuarioId: req.user!.id,
        accion: "FACTURA_ARCHIVO_ELIMINADO",
        detalle: `${req.user!.nombre} eliminó el archivo adjunto de la factura "${factura.numero}"`,
      },
    });

    return res.json(serializar(actualizada));
  } catch (error) {
    console.error("Error al eliminar archivo de factura:", error);
    return res.status(500).json({ message: "Error al eliminar el archivo." });
  }
};

/**
 * Comentario libre sobre la factura. Reutiliza FacturaHistorial (misma
 * tabla que ya registra aprobaciones/rechazos/pagos) en vez de crear una
 * tabla de comentarios paralela: un comentario es solo otra entrada de la
 * misma línea de tiempo, con accion="Comentario".
 */
export const agregarComentarioFactura = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    const { texto } = req.body;

    if (typeof texto !== "string" || !texto.trim()) {
      return res.status(400).json({ message: "El comentario no puede estar vacío." });
    }
    if (texto.length > 2000) {
      return res
        .status(400)
        .json({ message: "El comentario es demasiado largo (máx. 2000 caracteres)." });
    }

    const factura = await req.tenantPrisma!.factura.findFirst({
      where: { id, tenantId, eliminado: false },
    });
    if (!factura) return res.status(404).json({ message: "Factura no encontrada." });

    const actualizada = await req.tenantPrisma!.factura.update({
      where: { id },
      data: {
        historial: {
          create: {
            actor: req.user!.nombre,
            accion: "Comentario",
            detalle: texto.trim(),
          },
        },
      },
      include: INCLUDE_FACTURA,
    });

    return res.json(serializar(actualizada));
  } catch (error) {
    console.error("Error al agregar comentario a la factura:", error);
    return res.status(500).json({ message: "Error al agregar el comentario." });
  }
};

/**
 * Elimina (soft-delete) una factura. No se borra de la base de datos: se
 * marca `eliminado` para conservar el historial y la trazabilidad contable,
 * y deja de aparecer en cualquier listado o consulta del módulo.
 */
export const eliminarFactura = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;

    const factura = await req.tenantPrisma!.factura.findFirst({
      where: { id, tenantId, eliminado: false },
    });
    if (!factura) return res.status(404).json({ message: "Factura no encontrada." });

    await req.tenantPrisma!.factura.update({
      where: { id },
      data: {
        eliminado: true,
        historial: {
          create: {
            actor: req.user!.nombre,
            accion: "Factura eliminada",
            detalle: null,
          },
        },
      },
    });

    await req.tenantPrisma!.auditoria.create({
      data: {
        tenantId,
        usuarioId: req.user!.id,
        accion: "FACTURA_ELIMINADA",
        detalle: `${req.user!.nombre} eliminó la factura "${factura.numero}" (${factura.proveedor})`,
      },
    });

    return res.status(204).send();
  } catch (error) {
    console.error("Error al eliminar factura:", error);
    return res.status(500).json({ message: "Error al eliminar la factura." });
  }
};
