import fs from "fs";
import path from "path";
import { prisma } from "../../config/prisma";
import { UPLOADS_DIR_ORDENES_COMPRA_INTL } from "../../middleware/upload.middleware";
import {
  VERSION_ESQUEMA_IA,
  CODIGOS_ERROR_IA_REINTENTABLES,
  ExtractorIaError,
  type ExtraccionIa,
  type ExtractorIa,
} from "../../integrations/document-extraction/extractor-ia-schema";
import { ORIGEN_CORREO } from "./importaciones-adjuntos-correo";
import { asociarDocumentoAlEmbarque } from "./importaciones-asociacion-ia";

/**
 * Enriquecimiento opcional con IA (solo PROPONE).
 * Escribe únicamente `datosExtraidos.extraccion_ia` en documentos de correo PDF.
 * Nunca toca `clasificacion`, `datos`, `destinos` ni hitos/pagos/costos/contenedores.
 */

export const ACCION_IA_EXTRACCION_FALLIDA = "IMPORTACION_IA_EXTRACCION_FALLIDA";

export interface OpcionesEnriquecimientoIa {
  extractor: ExtractorIa;
  maxIntentos: number;
  /** Presupuesto de llamadas a la IA disponible en este ciclo; se descuenta en el objeto. */
  presupuesto: { restantes: number };
  /** Directorio raíz de archivos; por defecto el de subidas de órdenes internacionales. */
  directorio?: string;
}

export interface ResultadoEnriquecimientoIa {
  procesados: number;
  ok: number;
  errores: number;
  omitidos: number;
}

interface BloqueIa {
  estado: "ok" | "error";
  origen: "ia";
  modelo: string;
  fecha: string;
  version_esquema: number;
  intentos: number;
  codigo?: string;
  resultado?: ExtraccionIa;
  discrepancias?: { campo: string; reglas: string; ia: string }[];
}

type DatosCorreo = {
  clasificacion?: unknown;
  legible?: unknown;
  datos?: Record<string, unknown>;
  destinos?: unknown;
  extraccion_ia?: BloqueIa;
  [clave: string]: unknown;
};

const normalizarTexto = (v: unknown): string =>
  String(v ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

const normalizarNumero = (v: unknown): string => String(v ?? "").replace(/[^0-9]/g, "");

function bloqueDesdeReglas(
  datos: Record<string, unknown>,
  ia: ExtraccionIa,
): { campo: string; reglas: string; ia: string }[] {
  const d = ia.datos_extraidos;
  const reglasBL = datos["Documento de transporte (BL)"] ?? datos["BL"];
  const reglasFlete = datos["Fletes (USD)"] ?? datos["Flete (USD)"] ?? datos["Flete total (USD)"];
  const reglasContenedores = datos["Contenedores"];
  const reglasNaviera = datos["Naviera"];
  const diferencias: { campo: string; reglas: string; ia: string }[] = [];

  if (typeof reglasBL === "string" && d.bl && normalizarTexto(reglasBL) !== normalizarTexto(d.bl)) {
    diferencias.push({ campo: "bl", reglas: reglasBL, ia: d.bl });
  }
  if (
    typeof reglasNaviera === "string" &&
    d.naviera &&
    normalizarTexto(reglasNaviera) !== normalizarTexto(d.naviera)
  ) {
    diferencias.push({ campo: "naviera", reglas: reglasNaviera, ia: d.naviera });
  }
  if (
    typeof reglasFlete === "string" &&
    d.fletes &&
    normalizarNumero(reglasFlete) !== normalizarNumero(d.fletes)
  ) {
    diferencias.push({ campo: "fletes", reglas: reglasFlete, ia: d.fletes });
  }
  if (typeof reglasContenedores === "string" && d.contenedores && d.contenedores.length > 0) {
    const enReglas = reglasContenedores
      .split(",")
      .map(normalizarTexto)
      .filter(Boolean)
      .sort()
      .join("|");
    const enIa = d.contenedores.map(normalizarTexto).filter(Boolean).sort().join("|");
    if (enReglas !== enIa) {
      diferencias.push({
        campo: "contenedores",
        reglas: reglasContenedores,
        ia: d.contenedores.join(", "),
      });
    }
  }
  return diferencias;
}

/** Lee el JSON del documento. Devuelve null si está dañado (no se escribe nada en ese caso). */
function leerDatos(texto: string | null): DatosCorreo | null {
  if (!texto) return {};
  try {
    const v = JSON.parse(texto);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as DatosCorreo) : null;
  } catch {
    return null;
  }
}

function rutaContenida(directorio: string, ruta: string): string | null {
  const base = path.resolve(directorio);
  const absoluta = path.resolve(base, ruta);
  return absoluta.startsWith(base + path.sep) ? absoluta : null;
}

/**
 * La saturación y la cuota de la API son pasajeras y no dicen nada del documento: no deben
 * agotar sus intentos en unos minutos. Se les da un margen mucho mayor (con el job cada 10 min
 * y 3 intentos base, unas 5 horas); los demás errores conservan el tope normal.
 */
export const FACTOR_INTENTOS_TRANSITORIOS = 10;

function topeIntentos(codigo: unknown, maxIntentos: number): number {
  return (CODIGOS_ERROR_IA_REINTENTABLES as readonly unknown[]).includes(codigo)
    ? maxIntentos * FACTOR_INTENTOS_TRANSITORIOS
    : maxIntentos;
}

/**
 * Procesa como máximo `presupuesto.restantes` documentos PDF de correo de la orden
 * (tenant + orden verificados en la consulta). Un fallo en un documento no detiene los demás.
 */
export async function enriquecerDocumentosConIa(
  tenantId: string,
  ordenId: string,
  opciones: OpcionesEnriquecimientoIa,
): Promise<ResultadoEnriquecimientoIa> {
  const resultado: ResultadoEnriquecimientoIa = { procesados: 0, ok: 0, errores: 0, omitidos: 0 };
  const directorio = opciones.directorio ?? UPLOADS_DIR_ORDENES_COMPRA_INTL;

  const documentos = await prisma.ordenCompraIntlDocumento.findMany({
    where: { tenantId, ordenCompraId: ordenId, origen: ORIGEN_CORREO, mime: "application/pdf" },
    select: { id: true, ruta: true, datosExtraidos: true },
    orderBy: { createdAt: "asc" },
  });

  for (const doc of documentos) {
    const datos = leerDatos(doc.datosExtraidos);
    if (!datos) {
      resultado.omitidos += 1;
      continue;
    }
    const previo = datos.extraccion_ia;
    if (previo?.estado === "ok") {
      resultado.omitidos += 1;
      continue;
    }
    const intentosPrevios = typeof previo?.intentos === "number" ? previo.intentos : 0;
    if (intentosPrevios >= topeIntentos(previo?.codigo, opciones.maxIntentos)) {
      resultado.omitidos += 1;
      continue;
    }
    if (opciones.presupuesto.restantes <= 0) break;
    opciones.presupuesto.restantes -= 1;
    resultado.procesados += 1;

    const intentos = intentosPrevios + 1;
    try {
      const ruta = rutaContenida(directorio, doc.ruta);
      if (!ruta) throw new ExtractorIaError("api");
      const pdf = await fs.promises.readFile(ruta);
      const ia = await opciones.extractor.extraer(pdf);
      const bloque: BloqueIa = {
        estado: "ok",
        origen: "ia",
        modelo: opciones.extractor.modelo,
        fecha: new Date().toISOString(),
        version_esquema: VERSION_ESQUEMA_IA,
        intentos,
        resultado: ia,
        discrepancias: bloqueDesdeReglas(datos.datos ?? {}, ia),
      };
      if (bloque.discrepancias && bloque.discrepancias.length > 0) {
        // Nunca se usa la propuesta sola: si contradice las reglas, va a revisión humana.
        bloque.resultado = {
          ...ia,
          evidencia_y_confianza: {
            ...ia.evidencia_y_confianza,
            requiere_revision_humana: true,
            motivo_revision: [
              ia.evidencia_y_confianza.motivo_revision,
              "La IA y las reglas no coinciden en algún dato.",
            ]
              .filter(Boolean)
              .join(" "),
          },
        };
      }
      await guardarBloque(tenantId, ordenId, doc.id, { ...datos, extraccion_ia: bloque });
      resultado.ok += 1;
      // Asociación automática solo si cumple las reglas estrictas (ver importaciones-asociacion-ia.ts).
      await asociarDocumentoAlEmbarque(tenantId, ordenId, doc.id, {
        modo: "automatico",
        actorId: null,
        actorNombre: "Sistema",
      }).catch((error) =>
        console.error(
          "[importaciones-ia] Asociación automática fallida:",
          doc.id,
          error instanceof Error ? error.name : "error",
        ),
      );
    } catch (error) {
      resultado.errores += 1;
      const codigo = error instanceof ExtractorIaError ? error.codigo : "api";
      const agotado = intentos >= topeIntentos(codigo, opciones.maxIntentos);
      const bloque: BloqueIa = {
        estado: "error",
        origen: "ia",
        modelo: opciones.extractor.modelo,
        fecha: new Date().toISOString(),
        version_esquema: VERSION_ESQUEMA_IA,
        intentos,
        codigo,
      };
      await guardarBloque(tenantId, ordenId, doc.id, { ...datos, extraccion_ia: bloque }).catch(
        () => undefined,
      );
      if (agotado) {
        await prisma.auditoria
          .create({
            data: {
              tenantId,
              usuarioId: null,
              accion: ACCION_IA_EXTRACCION_FALLIDA,
              entidadTipo: "OrdenCompraIntl",
              entidadId: ordenId,
              detalle: `Extracción con IA fallida tras ${intentos} intentos (código ${codigo}).`,
              datosNuevos: JSON.stringify({ documentoId: doc.id, codigo, intentos }),
            },
          })
          .catch(() => undefined);
      }
      console.error("[importaciones-ia] Extracción fallida:", doc.id, codigo);
    }
  }
  return resultado;
}

/** Escribe solo el bloque `extraccion_ia`, verificando tenant y orden en la condición. */
async function guardarBloque(
  tenantId: string,
  ordenId: string,
  documentoId: string,
  datos: DatosCorreo,
) {
  await prisma.ordenCompraIntlDocumento.updateMany({
    where: { id: documentoId, tenantId, ordenCompraId: ordenId },
    data: { datosExtraidos: JSON.stringify(datos) },
  });
}
