import { prisma } from "../../config/prisma";
import { GoogleWorkspaceEmailProvider } from "../../integrations/email/google-workspace-email-provider";
import {
  eventosDeFila,
  filaPorBl,
  filasPorProveedor,
  parsearReporteAgecoldex,
  type FilaAgecoldex,
} from "../../integrations/estado-importacion/agecoldex-reporte";
import {
  leerConfigEstadoImportacion,
  type ConfigEstadoImportacion,
  type FuenteEstadoConfig,
} from "../../integrations/estado-importacion/config";
import { extraerFilasTabla, fechaEnTexto } from "../../integrations/estado-importacion/html-filas";
import {
  FuenteNoDisponibleError,
  FuenteNoPermitidaError,
  leerPaginaFuente,
} from "../../integrations/estado-importacion/fuente-html";

/**
 * "Consultar estado" de un embarque: lee EN VIVO las páginas de tracking y de
 * documentos configuradas para el BL del lote y devuelve los eventos tal como
 * aparecen en la página. Es solo lectura: no escribe en la base de datos, no
 * cambia estados del lote/orden y no escribe en Siesa.
 *
 * El tenant y el embarque salen de la sesión (`findFirst({ id, tenantId })`);
 * el cliente solo envía el id del lote.
 */

export type EstadoFuenteConsulta = "OK" | "NO_CONFIGURADA" | "ERROR";

export interface EventoFuente {
  fecha: string | null;
  texto: string;
}

export interface ResultadoFuenteEstado {
  clave: FuenteEstadoConfig["clave"] | "agecoldex";
  nombre: string;
  estado: EstadoFuenteConsulta;
  motivo: string | null;
  eventos: EventoFuente[];
}

export interface RespuestaEstadoEtapas {
  consultadoEn: string;
  fuentes: ResultadoFuenteEstado[];
}

export type LecturaFuente = (
  url: string,
  opciones: { hostsPermitidos: string[]; timeoutMs: number; maxBytes: number },
) => Promise<string>;

export function construirUrlFuente(
  plantilla: string,
  valores: { bl: string; contenedor?: string | null },
): string {
  return plantilla
    .replace(/\{bl\}/g, encodeURIComponent(valores.bl))
    .replace(/\{contenedor\}/g, encodeURIComponent(valores.contenedor ?? ""));
}

async function consultarFuente(
  fuente: FuenteEstadoConfig,
  lote: { blAwb: string; contenedor: string | null },
  config: ConfigEstadoImportacion,
  leer: LecturaFuente,
): Promise<ResultadoFuenteEstado> {
  const base = { clave: fuente.clave, nombre: fuente.nombre };
  if (!fuente.plantillaUrl) {
    return {
      ...base,
      estado: "NO_CONFIGURADA",
      motivo: "Esta fuente no está configurada.",
      eventos: [],
    };
  }
  const bl = lote.blAwb.trim();
  if (!bl) {
    return {
      ...base,
      estado: "NO_CONFIGURADA",
      motivo: "El embarque no tiene BL/AWB para consultar.",
      eventos: [],
    };
  }
  try {
    const url = construirUrlFuente(fuente.plantillaUrl, { bl, contenedor: lote.contenedor });
    const html = await leer(url, {
      hostsPermitidos: config.hostsPermitidos,
      timeoutMs: config.timeoutMs,
      maxBytes: config.maxBytes,
    });
    const eventos = extraerFilasTabla(html).map((celdas) => {
      const texto = celdas.join(" | ");
      return { fecha: fechaEnTexto(texto), texto };
    });
    return { ...base, estado: "OK", motivo: null, eventos };
  } catch (error) {
    // Mensaje genérico hacia el cliente: el detalle de red/URL no se expone.
    const motivo =
      error instanceof FuenteNoPermitidaError
        ? "La fuente no está permitida por la configuración del servidor."
        : error instanceof FuenteNoDisponibleError
          ? error.message
          : "No fue posible consultar la fuente.";
    return { ...base, estado: "ERROR", motivo, eventos: [] };
  }
}

export async function consultarEstadoEtapasLote(
  tenantId: string,
  loteId: string,
  opciones: { config?: ConfigEstadoImportacion; leer?: LecturaFuente } = {},
): Promise<RespuestaEstadoEtapas | null> {
  const lote = await prisma.loteImportacion.findFirst({
    where: { id: loteId, tenantId },
    select: { blAwb: true, contenedor: true },
  });
  if (!lote) return null;

  const config = opciones.config ?? leerConfigEstadoImportacion();
  const leer = opciones.leer ?? leerPaginaFuente;
  const fuentes = await Promise.all(
    config.fuentes.map((f) => consultarFuente(f, lote, config, leer)),
  );
  return { consultadoEn: new Date().toISOString(), fuentes };
}

export interface CandidataAgecoldex {
  blAwb: string;
  pedido: string;
  proveedor: string;
  etapa: string;
  eta: string | null;
}

export interface RespuestaEstadoEtapasOrden {
  consultadoEn: string;
  lotes: Array<{
    loteId: string;
    blAwb: string;
    contenedor: string | null;
    fuentes: ResultadoFuenteEstado[];
  }>;
  /** Filas del reporte del mismo proveedor sin BL coincidente: SOLO para revisión humana, nunca se aplican. */
  agecoldexCandidatas: CandidataAgecoldex[];
}

const MAX_LOTES_POR_CONSULTA = 20;
const REMITENTE_AGECOLDEX = () =>
  (process.env.IMPORTACIONES_ESTADO_AGECOLDEX_REMITENTE?.trim() || "agecoldex.com").toLowerCase();
const ESTADOS_BUZON_LECTURA = ["APROBADO", "ACTIVO"];

const dominioDe = (from: string) => (/@([^>\s]+)>?\s*$/.exec(from.trim())?.[1] ?? "").toLowerCase();

export type CargarReporteAgecoldex = (
  tenantId: string,
  ordenId: string,
) => Promise<FilaAgecoldex[] | null>;

/**
 * Lee el reporte más reciente de Agecoldex del buzón de seguimiento de la orden
 * (el elegido o el del responsable), solo si Sistemas aprobó ese buzón en el tenant.
 * Devuelve null si no hay buzón aprobado, correo o adjunto utilizable.
 */
export const cargarReporteAgecoldexDesdeGmail: CargarReporteAgecoldex = async (
  tenantId,
  ordenId,
) => {
  const orden = await prisma.ordenCompraIntl.findFirst({
    where: { id: ordenId, tenantId, eliminado: false },
    select: { correoSeguimiento: true, responsableUsuario: { select: { email: true } } },
  });
  const correo =
    (orden?.correoSeguimiento?.trim() || orden?.responsableUsuario?.email?.trim()) ?? "";
  if (!correo) return null;
  const buzon = await prisma.buzonImportaciones.findFirst({
    where: { tenantId, direccion: correo, estado: { in: ESTADOS_BUZON_LECTURA } },
    select: { direccion: true },
  });
  if (!buzon) return null;

  const remitente = REMITENTE_AGECOLDEX();
  const proveedor = new GoogleWorkspaceEmailProvider(buzon.direccion);
  const mensajes = await proveedor.buscarMensajes(
    `from:${remitente} has:attachment filename:xlsx`,
    5,
  );
  const reciente = mensajes
    .filter((m) => dominioDe(m.from) === remitente || dominioDe(m.from).endsWith(`.${remitente}`))
    .sort((a, b) => b.date.getTime() - a.date.getTime())[0];
  const adjunto = reciente?.attachments.find(
    (a) => a.filename.toLowerCase().endsWith(".xlsx") && a.size <= 5_000_000,
  );
  if (!reciente || !adjunto) return null;
  const contenido = await proveedor.getAttachmentContent(
    reciente.providerMessageId,
    adjunto.providerAttachmentId,
  );
  return parsearReporteAgecoldex(contenido);
};

function fuenteAgecoldex(filas: FilaAgecoldex[] | null, blAwb: string): ResultadoFuenteEstado {
  const base = { clave: "agecoldex" as const, nombre: "Agecoldex (reporte por correo)" };
  if (!filas)
    return {
      ...base,
      estado: "NO_CONFIGURADA",
      motivo: "No hay un reporte de Agecoldex disponible en el correo de seguimiento aprobado.",
      eventos: [],
    };
  const fila = filaPorBl(filas, blAwb);
  if (!fila)
    return {
      ...base,
      estado: "OK",
      motivo: "El BL de este embarque no aparece en el último reporte de Agecoldex.",
      eventos: [],
    };
  return { ...base, estado: "OK", motivo: null, eventos: eventosDeFila(fila) };
}

/** Consulta en vivo de todos los embarques de una orden (mismo tenant). */
export async function consultarEstadoEtapasOrden(
  tenantId: string,
  ordenId: string,
  opciones: {
    config?: ConfigEstadoImportacion;
    leer?: LecturaFuente;
    cargarAgecoldex?: CargarReporteAgecoldex;
  } = {},
): Promise<RespuestaEstadoEtapasOrden | null> {
  const orden = await prisma.ordenCompraIntl.findFirst({
    where: { id: ordenId, tenantId },
    select: { id: true, proveedorExtranjero: true },
  });
  if (!orden) return null;

  const lotes = await prisma.loteImportacion.findMany({
    where: { ordenCompraId: orden.id, tenantId },
    select: { id: true, blAwb: true, contenedor: true },
    orderBy: { createdAt: "asc" },
    take: MAX_LOTES_POR_CONSULTA,
  });

  const config = opciones.config ?? leerConfigEstadoImportacion();
  const leer = opciones.leer ?? leerPaginaFuente;
  let filasAgecoldex: FilaAgecoldex[] | null = null;
  try {
    filasAgecoldex = await (opciones.cargarAgecoldex ?? cargarReporteAgecoldexDesdeGmail)(
      tenantId,
      orden.id,
    );
  } catch {
    filasAgecoldex = null; // El fallo de correo no debe impedir las demás fuentes.
  }
  const resultados = await Promise.all(
    lotes.map(async (lote) => ({
      loteId: lote.id,
      blAwb: lote.blAwb,
      contenedor: lote.contenedor,
      fuentes: [
        ...(await Promise.all(config.fuentes.map((f) => consultarFuente(f, lote, config, leer)))),
        fuenteAgecoldex(filasAgecoldex, lote.blAwb),
      ],
    })),
  );
  const candidatas = filasAgecoldex
    ? filasPorProveedor(
        filasAgecoldex,
        orden.proveedorExtranjero ?? "",
        lotes.map((l) => l.blAwb),
      ).map((f) => ({
        blAwb: f.blAwb,
        pedido: f.pedido,
        proveedor: f.proveedor,
        etapa: f.etapa,
        eta: f.eta,
      }))
    : [];
  return {
    consultadoEn: new Date().toISOString(),
    lotes: resultados,
    agecoldexCandidatas: candidatas,
  };
}
