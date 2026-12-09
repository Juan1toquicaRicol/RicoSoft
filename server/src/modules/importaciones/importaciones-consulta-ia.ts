import { prisma } from "../../config/prisma";
import { ExtractorIaError } from "../../integrations/document-extraction/extractor-ia-schema";
import type {
  ConsultorIa,
  MensajeConversacion,
} from "../../integrations/document-extraction/gemini-consulta-ia";
import {
  crearConsultorIa,
  leerConfigExtractorIa,
} from "../../integrations/document-extraction/ia-config";
import {
  construirContextoConsultaIa,
  type DatosConsultaIa,
} from "./importaciones-consulta-ia-contexto";

export const ACCION_CONSULTA_IA = "IMPORTACION_CONSULTA_IA";

const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));

function leerJson(texto: string | null): Record<string, unknown> {
  if (!texto) return {};
  try {
    const v = JSON.parse(texto);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

type DatosExtraidosCrudos = {
  clasificacion?: unknown;
  datos?: unknown;
  destinos?: unknown;
  extraccion_ia?: {
    estado?: unknown;
    resultado?: {
      datos_extraidos?: { bl?: unknown };
      evidencia_y_confianza?: {
        confianza?: unknown;
        requiere_revision_humana?: unknown;
        motivo_revision?: unknown;
      };
    };
    discrepancias?: { campo?: unknown; reglas?: unknown; ia?: unknown }[];
  };
};

function resumirDocumento(d: {
  nombreOriginal: string;
  tipo: string;
  origen: string | null;
  origenFecha: Date | null;
  createdAt: Date;
  datosExtraidos: string | null;
}): DatosConsultaIa["documentos"][number] {
  const x = leerJson(d.datosExtraidos) as DatosExtraidosCrudos;
  const datos: Record<string, string> = {};
  if (x.datos && typeof x.datos === "object") {
    for (const [k, v] of Object.entries(x.datos as Record<string, unknown>)) {
      if (typeof v === "string" || typeof v === "number") datos[k] = String(v);
    }
  }
  const ia = x.extraccion_ia;
  const ev = ia?.resultado?.evidencia_y_confianza;
  return {
    nombreOriginal: d.nombreOriginal,
    tipo: d.tipo,
    origen: d.origen,
    fecha: d.origenFecha ?? d.createdAt,
    clasificacion: typeof x.clasificacion === "string" ? x.clasificacion : null,
    datos,
    destinos: Array.isArray(x.destinos)
      ? x.destinos.filter((t): t is string => typeof t === "string")
      : [],
    ia: ia
      ? {
          estado: typeof ia.estado === "string" ? ia.estado : "desconocido",
          bl:
            typeof ia.resultado?.datos_extraidos?.bl === "string"
              ? ia.resultado.datos_extraidos.bl
              : null,
          confianza: typeof ev?.confianza === "number" ? ev.confianza : null,
          requiereRevision: ev?.requiere_revision_humana === true,
          motivoRevision: typeof ev?.motivo_revision === "string" ? ev.motivo_revision : null,
          discrepancias: (ia.discrepancias ?? []).map((c) => ({
            campo: String(c.campo ?? ""),
            reglas: String(c.reglas ?? ""),
            ia: String(c.ia ?? ""),
          })),
        }
      : null,
  };
}

/**
 * Carga los datos de UNA orden del tenant autenticado. Devuelve null si la orden no existe, está
 * eliminada o es de otro tenant. Todas las relaciones se leen a través de esa orden ya verificada;
 * la auditoría se filtra además por tenant. Nunca se selecciona ruta de archivo ni evidencia.
 */
export async function cargarDatosConsultaIa(
  tenantId: string,
  ordenId: string,
): Promise<DatosConsultaIa | null> {
  const o = await prisma.ordenCompraIntl.findFirst({
    where: { id: ordenId, tenantId, eliminado: false },
    select: {
      numeroOrden: true,
      codigo: true,
      estado: true,
      fechaOrden: true,
      incoterm: true,
      lugarPactado: true,
      proveedorExtranjero: true,
      paisOrigen: true,
      moneda: true,
      formaPago: true,
      condicionPago: true,
      valorEstimadoTotal: true,
      fechaRequeridaLlegada: true,
      fechaEstimadaCierre: true,
      fechaCierre: true,
      observaciones: true,
      responsableUsuario: { select: { nombre: true } },
      items: {
        take: 100,
        select: {
          descripcion: true,
          referencia: true,
          unidadMedida: true,
          cantidad: true,
          valorUnitarioFob: true,
        },
      },
      lotes: {
        take: 20,
        select: {
          blAwb: true,
          estado: true,
          naviera: true,
          forwarder: true,
          booking: true,
          buqueNombre: true,
          puertoOrigen: true,
          puertoDestino: true,
          fechaEmbarque: true,
          fechaLlegadaEstimada: true,
          fechaLlegadaReal: true,
          etaTrackingActual: true,
          estadoTracking: true,
          contenedores: { select: { numero: true, ultimoEvento: true, ultimoEventoFecha: true } },
          hitos: {
            select: { tipo: true, fecha: true, origen: true, nota: true },
            orderBy: { fecha: "asc" },
          },
          documentos: {
            select: { tipo: true, nombreOriginal: true, createdAt: true },
            orderBy: { createdAt: "asc" },
          },
        },
      },
      actividades: {
        take: 80,
        orderBy: { fechaLimite: "asc" },
        select: {
          nombre: true,
          etapa: true,
          responsableTipo: true,
          responsableNombre: true,
          fechaLimite: true,
          fechaReal: true,
          estado: true,
          observacion: true,
        },
      },
      novedades: {
        take: 60,
        orderBy: { createdAt: "desc" },
        select: {
          tipo: true,
          descripcion: true,
          origen: true,
          prioridad: true,
          estado: true,
          responsable: true,
          fechaDeteccion: true,
          fechaResolucion: true,
        },
      },
      pagos: {
        take: 60,
        orderBy: { fechaVencimiento: "asc" },
        select: {
          concepto: true,
          valor: true,
          moneda: true,
          estado: true,
          fechaVencimiento: true,
          fechaPago: true,
          observaciones: true,
        },
      },
      documentos: {
        take: 60,
        orderBy: { createdAt: "desc" },
        select: {
          nombreOriginal: true,
          tipo: true,
          origen: true,
          origenFecha: true,
          createdAt: true,
          datosExtraidos: true,
        },
      },
      historial: {
        take: 400,
        orderBy: { createdAt: "desc" },
        select: {
          createdAt: true,
          actor: true,
          accion: true,
          detalle: true,
          etapa: true,
          origen: true,
          responsable: true,
        },
      },
    },
  });
  if (!o) return null;

  const auditoria = await prisma.auditoria.findMany({
    where: { tenantId, entidadTipo: "OrdenCompraIntl", entidadId: ordenId },
    orderBy: { createdAt: "desc" },
    take: 60,
    select: { createdAt: true, accion: true, detalle: true },
  });

  return {
    orden: {
      numeroOrden: o.numeroOrden,
      codigo: o.codigo,
      estado: o.estado,
      fechaOrden: o.fechaOrden,
      incoterm: o.incoterm,
      lugarPactado: o.lugarPactado,
      proveedor: o.proveedorExtranjero,
      paisOrigen: o.paisOrigen,
      moneda: o.moneda,
      formaPago: o.formaPago,
      condicionPago: o.condicionPago,
      valorEstimadoTotal: num(o.valorEstimadoTotal),
      fechaRequeridaLlegada: o.fechaRequeridaLlegada,
      fechaEstimadaCierre: o.fechaEstimadaCierre,
      fechaCierre: o.fechaCierre,
      responsable: o.responsableUsuario?.nombre ?? null,
      observaciones: o.observaciones,
    },
    items: o.items.map((i) => ({
      descripcion: i.descripcion,
      referencia: i.referencia,
      unidadMedida: i.unidadMedida,
      cantidad: num(i.cantidad),
      valorUnitarioFob: num(i.valorUnitarioFob),
    })),
    lotes: o.lotes.map((l) => ({
      blAwb: l.blAwb,
      estado: l.estado,
      naviera: l.naviera,
      forwarder: l.forwarder,
      booking: l.booking,
      buque: l.buqueNombre,
      puertoOrigen: l.puertoOrigen,
      puertoDestino: l.puertoDestino,
      fechaEmbarque: l.fechaEmbarque,
      fechaLlegadaEstimada: l.fechaLlegadaEstimada,
      fechaLlegadaReal: l.fechaLlegadaReal,
      etaTrackingActual: l.etaTrackingActual,
      estadoTracking: l.estadoTracking,
      contenedores: l.contenedores,
      hitos: l.hitos,
      documentos: l.documentos,
    })),
    actividades: o.actividades,
    novedades: o.novedades,
    pagos: o.pagos.map((p) => ({ ...p, valor: num(p.valor) })),
    documentos: o.documentos.map(resumirDocumento),
    historial: [...o.historial].reverse().map((h) => ({
      fecha: h.createdAt,
      actor: h.actor,
      accion: h.accion,
      detalle: h.detalle,
      etapa: h.etapa,
      origen: h.origen,
      responsable: h.responsable,
    })),
    auditoria: [...auditoria]
      .reverse()
      .map((a) => ({ fecha: a.createdAt, accion: a.accion, detalle: a.detalle })),
  };
}

export type ResultadoConsultaIa =
  | { estado: "ok"; respuesta: string; modelo: string }
  | { estado: "sin_orden" }
  | { estado: "apagada" }
  | { estado: "error"; codigo: string };

const MENSAJES_ERROR: Record<string, string> = {
  cuota: "Google limitó temporalmente las consultas. Intenta de nuevo en un minuto.",
  sobrecarga: "El servicio de Google está saturado en este momento. Intenta de nuevo.",
  tiempo_agotado:
    "Google tardó demasiado en responder. Vuelve a intentarlo o haz una pregunta más corta.",
  credenciales: "La clave de Google fue rechazada. Avisa a un administrador.",
  modelo: "El modelo de IA configurado no está disponible. Avisa a un administrador.",
  respuesta_vacia: "La IA no devolvió respuesta (pudo haberla bloqueado). Reformula la pregunta.",
};

/** Mensaje para la persona; nunca incluye detalle técnico del proveedor. */
export const mensajeErrorConsultaIa = (codigo: string): string =>
  MENSAJES_ERROR[codigo] ?? "No se pudo consultar a la IA. Intenta de nuevo.";

export interface OpcionesConsultaIa {
  /** Usuario autenticado que consulta (queda en la auditoría). */
  actorId: string;
  /** Inyectable en pruebas. `undefined` = el configurado en el servidor; `null` = apagado. */
  consultor?: ConsultorIa | null;
  ahora?: Date;
}

export async function consultarConIa(
  tenantId: string,
  ordenId: string,
  entrada: { pregunta: string; historial: MensajeConversacion[] },
  opciones: OpcionesConsultaIa,
): Promise<ResultadoConsultaIa> {
  const datos = await cargarDatosConsultaIa(tenantId, ordenId);
  if (!datos) return { estado: "sin_orden" };

  const consultor =
    opciones.consultor === undefined
      ? crearConsultorIa(leerConfigExtractorIa())
      : opciones.consultor;
  if (!consultor) return { estado: "apagada" };

  let respuesta: string;
  try {
    respuesta = await consultor.responder({
      contexto: construirContextoConsultaIa(datos, opciones.ahora ?? new Date()),
      pregunta: entrada.pregunta,
      historial: entrada.historial,
    });
  } catch (error) {
    const codigo = error instanceof ExtractorIaError ? error.codigo : "api";
    console.error("[importaciones-ia] Consulta fallida:", ordenId, codigo);
    return { estado: "error", codigo };
  }

  // Constancia de que se envió información de la orden a un servicio externo. No guarda la pregunta
  // ni la respuesta (podrían contener datos sensibles); solo quién, cuándo, y su tamaño.
  await prisma.auditoria
    .create({
      data: {
        tenantId,
        usuarioId: opciones.actorId,
        accion: ACCION_CONSULTA_IA,
        entidadTipo: "OrdenCompraIntl",
        entidadId: ordenId,
        detalle: `Consulta a la IA sobre la importación ${datos.orden.numeroOrden}.`,
        datosNuevos: JSON.stringify({
          modelo: consultor.modelo,
          caracteresPregunta: entrada.pregunta.length,
        }),
      },
    })
    .catch(() =>
      console.error(
        "[importaciones-ia] No se pudo registrar la auditoría de la consulta:",
        ordenId,
      ),
    );

  return { estado: "ok", respuesta, modelo: consultor.modelo };
}
