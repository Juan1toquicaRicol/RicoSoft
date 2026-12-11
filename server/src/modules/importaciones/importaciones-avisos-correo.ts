import { prisma } from "../../config/prisma";
import {
  ExtractorIaError,
  CODIGOS_ERROR_IA_REINTENTABLES,
} from "../../integrations/document-extraction/extractor-ia-schema";
import type {
  AvisoLeido,
  ContextoCorreo,
  LectorCorreoIa,
} from "../../integrations/document-extraction/gemini-lector-correo";

/**
 * Avisos leídos por IA del texto de los correos de una orden. Solo informan: no cambian estados,
 * hitos ni pagos. Se guardan en la auditoría (una fila por mensaje leído, que además evita
 * releerlo) y solo los ve quien tiene importaciones.correos_ver.
 */

export const ACCION_CORREO_LEIDO_IA = "IMPORTACION_IA_CORREO_LEIDO";
/** Una novedad de hace más tiempo ya no es un aviso. */
export const DIAS_AVISO_VIGENTE = 14;
/** La explicación de un retraso sigue valiendo mucho después: se leen y muestran más atrás. */
export const DIAS_CAUSA_RETRASO = 90;
/** Al cambiar lo que se le pide a la IA, los correos ya leídos se vuelven a leer. */
const VERSION_LECTURA = 3;
const DIA_MS = 24 * 60 * 60 * 1000;

export interface TextoCorreo {
  mensajeId: string;
  fecha: Date;
  asunto: string;
  /** Solo lo escrito en ese mensaje, sin lo citado de correos anteriores. */
  texto: string;
}

interface Registro {
  version?: number;
  mensaje: string;
  fecha: string;
  asunto: string;
  avisos: AvisoLeido[];
}

function leerRegistro(datos: string | null): Registro | null {
  try {
    const r = JSON.parse(datos ?? "") as Registro;
    return typeof r?.mensaje === "string" && Array.isArray(r.avisos) ? r : null;
  } catch {
    return null;
  }
}

async function registros(tenantId: string, ordenId: string): Promise<Registro[]> {
  const filas = await prisma.auditoria.findMany({
    where: {
      tenantId,
      accion: ACCION_CORREO_LEIDO_IA,
      entidadTipo: "OrdenCompraIntl",
      entidadId: ordenId,
    },
    select: { datosNuevos: true },
  });
  return filas.map((f) => leerRegistro(f.datosNuevos)).filter((r): r is Registro => r !== null);
}

/** Lee los mensajes recientes que aún no se han leído, del más nuevo al más viejo. */
export async function leerAvisosDeCorreos(
  tenantId: string,
  ordenId: string,
  textos: TextoCorreo[],
  opciones: {
    lector: LectorCorreoIa;
    presupuesto: { restantes: number };
    contexto?: ContextoCorreo;
    ahora?: Date;
  },
): Promise<number> {
  const desde = (opciones.ahora ?? new Date()).getTime() - DIAS_CAUSA_RETRASO * DIA_MS;
  const recientes = textos
    .filter((t) => t.fecha.getTime() >= desde && t.texto.trim().length >= 20)
    .sort((a, b) => b.fecha.getTime() - a.fecha.getTime());
  if (recientes.length === 0) return 0;
  const leidos = new Set(
    (await registros(tenantId, ordenId))
      .filter((r) => r.version === VERSION_LECTURA)
      .map((r) => r.mensaje),
  );

  let nuevos = 0;
  for (const t of recientes) {
    if (leidos.has(t.mensajeId)) continue;
    if (opciones.presupuesto.restantes <= 0) break;
    opciones.presupuesto.restantes -= 1;
    let avisos: AvisoLeido[] = [];
    try {
      avisos = (await opciones.lector.leer({ ...t, contexto: opciones.contexto })).avisos;
    } catch (error) {
      const codigo = error instanceof ExtractorIaError ? error.codigo : "api";
      console.error("[importaciones-ia] Lectura de correo fallida:", ordenId, codigo);
      // Saturación o cuota: se reintenta en otro ciclo. Lo demás se marca para no repetirlo.
      if (CODIGOS_ERROR_IA_REINTENTABLES.includes(codigo)) continue;
    }
    const registro: Registro = {
      version: VERSION_LECTURA,
      mensaje: t.mensajeId,
      fecha: t.fecha.toISOString(),
      asunto: t.asunto.slice(0, 200),
      avisos,
    };
    await prisma.auditoria.create({
      data: {
        tenantId,
        usuarioId: null,
        accion: ACCION_CORREO_LEIDO_IA,
        entidadTipo: "OrdenCompraIntl",
        entidadId: ordenId,
        detalle: `Mensaje de correo leído con IA: ${avisos.length} aviso(s).`,
        datosNuevos: JSON.stringify(registro),
      },
    });
    nuevos += avisos.length;
  }
  return nuevos;
}

export interface AvisoCorreo extends AvisoLeido {
  correoFecha: string;
  asunto: string;
}

/** Avisos vigentes, del más reciente al más antiguo; una respuesta que repite lo mismo no duplica. */
export async function listarAvisosCorreo(
  tenantId: string,
  ordenId: string,
  ahora = new Date(),
): Promise<AvisoCorreo[]> {
  const vigente = (a: AvisoCorreo) =>
    ahora.getTime() - new Date(a.correoFecha).getTime() <=
    (a.tipo === "causa_retraso" ? DIAS_CAUSA_RETRASO : DIAS_AVISO_VIGENTE) * DIA_MS;
  const vistos = new Set<string>();
  // Un correo releído deja dos registros: vale la lectura de la versión más nueva.
  const porMensaje = new Map<string, Registro>();
  for (const r of await registros(tenantId, ordenId)) {
    const previo = porMensaje.get(r.mensaje);
    if (!previo || (r.version ?? 0) > (previo.version ?? 0)) porMensaje.set(r.mensaje, r);
  }
  return [...porMensaje.values()]
    .sort((a, b) => b.fecha.localeCompare(a.fecha))
    .flatMap((r) => r.avisos.map((a) => ({ ...a, correoFecha: r.fecha, asunto: r.asunto })))
    .filter(vigente)
    .filter((a) => {
      const clave = `${a.tipo}|${a.fecha ?? a.frase.toLowerCase()}|${a.valor ?? ""}`;
      if (vistos.has(clave)) return false;
      vistos.add(clave);
      return true;
    });
}
