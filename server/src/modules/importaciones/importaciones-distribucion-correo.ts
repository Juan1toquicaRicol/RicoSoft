import crypto from "crypto";
import fs from "fs";
import path from "path";
import { prisma } from "../../config/prisma";
import {
  UPLOADS_DIR_EXPEDIENTES,
  UPLOADS_DIR_LOTES_IMPORTACION,
} from "../../middleware/upload.middleware";
import {
  ETIQUETA_HITO,
  validarHito,
  type HitosExistentes,
  type TipoHitoLote,
} from "../../domain/importaciones/hitos-lote";
import type { AnalisisDocumento } from "../../integrations/document-extraction/analizador-documentos-importacion";
import type { AdjuntoCandidato } from "./importaciones-documentacion-gmail";
import { sincronizarEstadoTransito } from "./importaciones-estado-transito";
import { UPLOADS_DIR_PAGOS_IMPORTACION } from "./importaciones-uploads";

/**
 * Lleva los documentos de correo ya adjuntados a la orden (ver
 * `adjuntarDocumentosDeCorreo`, que es el registro de lo recibido) a los lugares
 * donde la importación ya los gestiona, y alimenta con lo leído las fechas reales:
 *
 *  - DIM / factura comercial → expediente aduanero del embarque (solo si ese
 *    espacio está vacío; nunca reemplaza un archivo cargado a mano) + número y
 *    fecha de la DIM cuando están vacíos;
 *  - certificado de fletes / nota de cobro / factura electrónica → documentos del
 *    embarque (tipos propios);
 *  - comprobante de pago → Pagos (marca Pagado una obligación pendiente del mismo
 *    valor, adjunta a un pago ya pagado sin comprobante, o crea el pago Pagado);
 *  - hitos reales (llegada a puerto, embarque) con origen "Documento de correo" y
 *    ETA oficial / fecha de embarque SOLO si estaban vacías. Nunca pisa un dato
 *    cargado por una persona; las reglas cronológicas de los hitos se respetan.
 *
 * El embarque se determina por el BL leído del documento (o el único embarque de
 * la orden). Cada paso exige el mismo permiso que su equivalente manual. Todo es
 * idempotente: lo ya distribuido queda marcado en el registro del documento.
 */

export const ORIGEN_HITO_DOCUMENTO = "Documento de correo";

export interface CapacidadesDistribucion {
  /** IMPORTACIONES_GESTIONAR_TRANSITO: expediente, documentos del embarque, hitos y fechas. */
  transito: boolean;
  /** IMPORTACIONES_LIQUIDAR: pagos. */
  pagos: boolean;
}

export interface MovimientoDocumento {
  documento: string;
  destino: string;
}

export interface ResultadoDistribucion {
  movimientos: MovimientoDocumento[];
  /** Cambios en fechas/hitos derivados de lo leído. */
  estados: string[];
  /** Lo que no se pudo o no se debía distribuir, con motivo. */
  pendientes: Array<{ documento: string; motivo: string }>;
}

const ETAPA_HITO: Record<TipoHitoLote, string> = {
  EMBARQUE_REAL: "Embarque",
  LLEGADA_PUERTO: "Tránsito",
  INSPECCION_ADUANERA: "Aduana",
  TRANSITO_HACIA_PLANTA: "Tránsito",
  RECEPCION_PLANTA: "Recepción",
};

const normalizarBl = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");
const fechaCorta = (d: Date) => d.toISOString().slice(0, 10);
const aFecha = (iso: string | undefined | null) => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const d = new Date(`${iso}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};
const EXTENSION: Record<string, string> = {
  "application/pdf": ".pdf",
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
};

/** Escribe el contenido bajo `<carpeta>/<id>/` con nombre propio y devuelve la ruta relativa. */
function guardarCopia(
  carpeta: string,
  id: string,
  c: AdjuntoCandidato,
): { ruta: string; abs: string } {
  const nombre = `${Date.now()}-${crypto.randomUUID()}${EXTENSION[c.mime] ?? ".pdf"}`;
  const dir = path.join(carpeta, id);
  fs.mkdirSync(dir, { recursive: true });
  const abs = path.join(dir, nombre);
  fs.writeFileSync(abs, c.contenido, { flag: "wx" });
  return { ruta: path.join(id, nombre), abs };
}

const nombreCorto = (n: string) => n.slice(0, 255);
const dato = (a: AnalisisDocumento | null, clave: string) => a?.datos[clave];

interface LoteDist {
  id: string;
  blAwb: string;
  fechaEmbarque: Date | null;
  fechaLlegadaEstimada: Date | null;
  hitos: Array<{ tipo: string; fecha: Date }>;
  /** Fecha de levante del expediente (única fuente del levante); null si aún no se registra. */
  expediente?: { fechaLevante: Date | null } | null;
  contenedor?: string | null;
  naviera?: string | null;
  buqueNombre?: string | null;
  contenedores?: Array<{ numero: string }>;
}

const PATRON_CONTENEDOR = /^[A-Z]{4}\d{7}$/;
const esCodigoUnico = (e: unknown) =>
  typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";

/** Contenedores válidos (formato ISO 6346) leídos de un texto separado por comas. */
export function contenedoresLeidos(texto: string | undefined): string[] {
  if (!texto) return [];
  const vistos = new Set<string>();
  for (const parte of texto.split(/[,;\n]+/)) {
    const n = parte.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (PATRON_CONTENEDOR.test(n)) vistos.add(n);
  }
  return [...vistos];
}

/**
 * Embarque al que pertenece el documento: por su BL, o el único de la orden si el documento no
 * trae BL. Un BL que no es de ningún embarque indica que el documento es de otra importación.
 */
export function loteDelDocumento(a: AnalisisDocumento | null, lotes: LoteDist[]): LoteDist | null {
  const bl = a?.datos["BL"] ?? a?.datos["Documento de transporte (BL)"];
  if (bl) {
    const n = normalizarBl(bl);
    return (
      lotes.find((l) => {
        const m = normalizarBl(l.blAwb);
        return m === n || (Math.min(m.length, n.length) >= 8 && (m.endsWith(n) || n.endsWith(m)));
      }) ?? null
    );
  }
  return lotes.length === 1 ? lotes[0] : null;
}

export async function distribuirDocumentosDeCorreo(params: {
  tenantId: string;
  ordenId: string;
  actorId: string | null;
  actorNombre: string;
  candidatos: AdjuntoCandidato[];
  capacidades: CapacidadesDistribucion;
}): Promise<ResultadoDistribucion> {
  const { tenantId, ordenId, actorId, actorNombre, candidatos, capacidades } = params;
  const resultado: ResultadoDistribucion = { movimientos: [], estados: [], pendientes: [] };
  const analizables = candidatos.filter((c) => c.analisis?.legible);
  if (analizables.length === 0) return resultado;

  const orden = await prisma.ordenCompraIntl.findFirst({
    where: { id: ordenId, tenantId, eliminado: false },
    select: { id: true, estado: true },
  });
  if (!orden || orden.estado === "Anulada") return resultado;

  const lotes: LoteDist[] = (
    await prisma.loteImportacion.findMany({
      where: { ordenCompraId: ordenId, tenantId },
      select: {
        id: true,
        blAwb: true,
        fechaEmbarque: true,
        fechaLlegadaEstimada: true,
        hitos: { select: { tipo: true, fecha: true } },
        expediente: { select: { fechaLevante: true } },
        contenedor: true,
        naviera: true,
        buqueNombre: true,
        contenedores: { select: { numero: true } },
      },
      orderBy: { createdAt: "asc" },
    })
  ).map((l) => ({ ...l }));

  const registros = await prisma.ordenCompraIntlDocumento.findMany({
    where: {
      tenantId,
      ordenCompraId: ordenId,
      hashSha256: { in: analizables.map((c) => c.sha256) },
    },
    select: { id: true, hashSha256: true, datosExtraidos: true },
  });
  const porHash = new Map(registros.map((r) => [r.hashSha256, r]));

  for (const c of analizables) {
    const registro = porHash.get(c.sha256);
    if (!registro) continue;
    let marca: { clasificacion?: string; legible?: boolean; datos?: unknown; destinos?: string[] } =
      {};
    try {
      marca = registro.datosExtraidos ? JSON.parse(registro.datosExtraidos) : {};
    } catch {
      marca = {};
    }
    // Ya distribuido en una consulta anterior.
    if (marca.destinos && marca.destinos.length > 0) continue;

    const a = c.analisis!;
    const lote = loteDelDocumento(a, lotes);
    const destinos: string[] = [];
    const sinDestino = (motivo: string) =>
      resultado.pendientes.push({ documento: c.nombre, motivo });

    try {
      switch (a.clasificacion) {
        case "Declaración de importación":
        case "Factura comercial":
        case "Certificado de origen": {
          if (!capacidades.transito) {
            sinDestino("Sin permiso para gestionar el expediente.");
            break;
          }
          if (!lote) {
            sinDestino("No se pudo determinar el embarque (BL) al que pertenece.");
            break;
          }
          const d = await archivarEnExpediente({
            tenantId,
            ordenId,
            actorNombre,
            actorId,
            lote,
            c,
            a,
          });
          if (d) destinos.push(d);
          else sinDestino("El expediente ya tenía ese documento cargado; no se reemplazó.");
          break;
        }
        case "Certificado de fletes":
        case "Nota de cobro naviera":
        case "Factura de naviera":
        case "Factura electrónica de venta":
        case "Certificado de análisis (COA)":
        case "Lista de empaque":
        case "Certificado de seguro":
        case "Certificación de precios":
        case "B/L o AWB": {
          if (!capacidades.transito) {
            sinDestino("Sin permiso para gestionar documentos del embarque.");
            break;
          }
          if (!lote) {
            sinDestino("No se pudo determinar el embarque (BL) al que pertenece.");
            break;
          }
          const d = await archivarEnLote({ tenantId, ordenId, actorNombre, lote, c, a });
          if (d) destinos.push(d);
          break;
        }
        case "Comprobante de pago": {
          if (!capacidades.pagos) {
            sinDestino("Sin permiso para registrar pagos.");
            break;
          }
          if (c.pagoCompartido && a.pago) {
            destinos.push(await avisarPagoCompartido({ tenantId, ordenId, actorNombre, c, a }));
            break;
          }
          const d = await registrarPago({ tenantId, ordenId, actorNombre, actorId, c, a });
          if (d) destinos.push(d);
          else sinDestino("El comprobante no trae un valor legible; no se creó ningún pago.");
          break;
        }
        default:
          break;
      }

      // Fechas y hitos reales leídos del documento (con permiso de tránsito).
      if (capacidades.transito && lote) {
        const cambios = await aplicarEstados({
          tenantId,
          ordenId,
          actorNombre,
          actorId,
          lote,
          a,
          nombre: c.nombre,
        });
        resultado.estados.push(...cambios);
        if (cambios.length > 0) destinos.push(`Estados: ${cambios.length} actualización(es)`);
      }
    } catch (error) {
      console.error("Error al distribuir documento de correo:", error);
      sinDestino("No fue posible distribuirlo; queda en Adjuntados desde correo.");
      continue;
    }

    if (destinos.length > 0) {
      for (const destino of destinos) resultado.movimientos.push({ documento: c.nombre, destino });
      await prisma.ordenCompraIntlDocumento.updateMany({
        where: { id: registro.id, tenantId },
        data: { datosExtraidos: JSON.stringify({ ...marca, destinos }) },
      });
    }
  }
  return resultado;
}

/* ------------------------------------------------------------------ */

async function archivarEnExpediente(p: {
  tenantId: string;
  ordenId: string;
  actorNombre: string;
  actorId: string | null;
  lote: LoteDist;
  c: AdjuntoCandidato;
  a: AnalisisDocumento;
}): Promise<string | null> {
  const { tenantId, ordenId, actorNombre, actorId, lote, c, a } = p;
  const esDim = a.clasificacion === "Declaración de importación";
  const [prefijo, etiqueta] = esDim
    ? ["dim", "DIM"]
    : a.clasificacion === "Certificado de origen"
      ? ["certificadoOrigen", "certificado de origen"]
      : ["facturaComercial", "factura comercial"];
  const campos = {
    nombre: `${prefijo}Nombre`,
    ruta: `${prefijo}Ruta`,
    mime: `${prefijo}Mime`,
    tamano: `${prefijo}Tamano`,
    etiqueta,
  };
  const actual = await prisma.expedienteAduanero.findUnique({ where: { loteId: lote.id } });
  if (actual && actual.tenantId !== tenantId) return null;
  const slotLibre = !(actual as Record<string, unknown> | null)?.[campos.ruta];
  const datos: Record<string, unknown> = {};
  if (esDim) {
    const numero = dato(a, "Número de aceptación");
    const fecha = aFecha(dato(a, "Fecha de aceptación"));
    if (numero && !actual?.numeroDIM) datos.numeroDIM = numero.slice(0, 50);
    if (fecha && !actual?.fechaDIM) datos.fechaDIM = fecha;
    // Levante otorgado por la DIAN (constancia dentro de la DIM): solo si el expediente no tiene fecha.
    const levante = aFecha(dato(a, "Fecha de levante"));
    if (levante && !actual?.fechaLevante) {
      datos.fechaLevante = levante;
      datos.estado = "Levantado";
    }
  }
  if (!slotLibre && Object.keys(datos).length === 0) return null;

  let copia: { ruta: string; abs: string } | null = null;
  if (slotLibre) {
    copia = guardarCopia(UPLOADS_DIR_EXPEDIENTES, lote.id, c);
    Object.assign(datos, {
      [campos.nombre]: nombreCorto(c.nombre),
      [campos.ruta]: copia.ruta,
      [campos.mime]: c.mime,
      [campos.tamano]: c.contenido.length,
    });
  }
  try {
    await prisma.$transaction(async (tx) => {
      if (actual) {
        // Reclamo condicional: no pisa un archivo cargado entre tanto.
        const r = await tx.expedienteAduanero.updateMany({
          where: { id: actual.id, tenantId, ...(slotLibre ? { [campos.ruta]: null } : {}) },
          data: datos,
        });
        if (r.count !== 1) throw new Error("expediente-modificado");
      } else {
        await tx.expedienteAduanero.create({ data: { tenantId, loteId: lote.id, ...datos } });
      }
      await tx.importacionHistorial.create({
        data: {
          ordenCompraId: ordenId,
          actor: actorNombre,
          accion: slotLibre
            ? `Documento ${campos.etiqueta} adjuntado desde correo`
            : "Datos de la DIM completados desde correo",
          detalle: `Lote ${lote.blAwb}: ${nombreCorto(c.nombre)}`,
          etapa: esDim ? "Aduana" : "Documentación",
        },
      });
      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: actorId,
          accion: "IMPORTACION_EXPEDIENTE_DESDE_CORREO",
          entidadTipo: "LoteImportacion",
          entidadId: lote.id,
          detalle: `${slotLibre ? `Documento ${campos.etiqueta} adjuntado` : "Datos DIM completados"} desde correo: ${nombreCorto(c.nombre)}.`,
          datosNuevos: JSON.stringify({ sha256: c.sha256, campos: Object.keys(datos) }),
        },
      });
    });
  } catch (error) {
    if (copia) fs.unlink(copia.abs, () => {});
    if (error instanceof Error && error.message === "expediente-modificado") return null;
    throw error;
  }
  return `Expediente aduanero (BL ${lote.blAwb}) · ${slotLibre ? campos.etiqueta : "datos de la DIM"}`;
}

async function archivarEnLote(p: {
  tenantId: string;
  ordenId: string;
  actorNombre: string;
  lote: LoteDist;
  c: AdjuntoCandidato;
  a: AnalisisDocumento;
}): Promise<string | null> {
  const { tenantId, ordenId, actorNombre, lote, c, a } = p;
  const tipo = a.clasificacion; // coincide con TIPOS_DOCUMENTO_LOTE (≤30 caracteres)
  const nombre = nombreCorto(c.nombre);
  const repetido = await prisma.loteImportacionDocumento.findFirst({
    where: { tenantId, loteId: lote.id, tipo, nombreOriginal: nombre, tamano: c.contenido.length },
    select: { id: true },
  });
  if (repetido) return `Documentos del embarque (BL ${lote.blAwb}) · ${tipo} (ya estaba)`;
  const copia = guardarCopia(UPLOADS_DIR_LOTES_IMPORTACION, lote.id, c);
  try {
    await prisma.$transaction([
      prisma.loteImportacionDocumento.create({
        data: {
          tenantId,
          loteId: lote.id,
          tipo,
          nombreOriginal: nombre,
          mime: c.mime,
          tamano: c.contenido.length,
          ruta: copia.ruta,
          subidoPorNombre: actorNombre,
        },
      }),
      prisma.importacionHistorial.create({
        data: {
          ordenCompraId: ordenId,
          actor: actorNombre,
          accion: `Documento de lote adjuntado desde correo (${tipo})`,
          detalle: `Lote ${lote.blAwb}: ${nombre}`,
          etapa: "Documentación",
        },
      }),
    ]);
  } catch (error) {
    fs.unlink(copia.abs, () => {});
    throw error;
  }
  return `Documentos del embarque (BL ${lote.blAwb}) · ${tipo}`;
}

/**
 * Un anticipo que cubre varios pedidos no se carga entero a ninguno: no se sabe cuánto toca a
 * cada uno. Se avisa para que una persona registre la parte que corresponde.
 */
async function avisarPagoCompartido(p: {
  tenantId: string;
  ordenId: string;
  actorNombre: string;
  c: AdjuntoCandidato;
  a: AnalisisDocumento;
}): Promise<string> {
  const { tenantId, ordenId, actorNombre, c, a } = p;
  const pago = a.pago!;
  const monto = `$${pago.valor.toLocaleString("es-CO")} ${pago.moneda}`;
  const reglaOrigen = `pago-compartido:${c.sha256.slice(0, 32)}`;
  const yaAvisado = await prisma.importacionNovedad.findFirst({
    where: { tenantId, ordenCompraId: ordenId, reglaOrigen },
    select: { id: true },
  });
  if (!yaAvisado) {
    await prisma.$transaction([
      prisma.importacionNovedad.create({
        data: {
          tenantId,
          ordenCompraId: ordenId,
          tipo: "ProblemaFinanciero",
          descripcion: `Se recibió un pago de ${monto} que cubre varios pedidos (comprobante «${nombreCorto(c.nombre)}»). No se registró en esta importación.`,
          origen: "Interno",
          prioridad: "Media",
          accionRequerida: "Registrar en Pagos solo la parte que corresponde a esta importación.",
          // false: la sincronización de novedades automáticas cierra las que no reconoce.
          automatica: false,
          reglaOrigen,
          creadoPorNombre: "Sistema",
        },
      }),
      prisma.importacionHistorial.create({
        data: {
          ordenCompraId: ordenId,
          actor: actorNombre,
          accion: "Pago compartido entre varios pedidos: no se registró",
          detalle: `${monto} · ${nombreCorto(c.nombre)}`,
          etapa: "Pagos",
        },
      }),
    ]);
  }
  return "Pagos · cubre varios pedidos, requiere registrar la parte de esta orden";
}

async function registrarPago(p: {
  tenantId: string;
  ordenId: string;
  actorNombre: string;
  actorId: string | null;
  c: AdjuntoCandidato;
  a: AnalisisDocumento;
}): Promise<string | null> {
  const { tenantId, ordenId, actorNombre, actorId, c, a } = p;
  const pago = a.pago;
  if (!pago) return null;
  const fechaPago = aFecha(pago.fecha) ?? new Date(c.fecha);
  const similares = await prisma.importacionPago.findMany({
    where: {
      tenantId,
      ordenCompraId: ordenId,
      moneda: pago.moneda,
      valor: pago.valor,
      estado: { in: ["Pendiente", "Pagado"] },
    },
    orderBy: { createdAt: "asc" },
  });
  const pendiente = similares.find((x) => x.estado === "Pendiente");
  const sinComprobante = similares.find((x) => x.estado === "Pagado" && !x.comprobanteRuta);
  if (!pendiente && !sinComprobante && similares.length > 0) {
    return "Pagos · ya estaba registrado con su comprobante";
  }

  const destinatario = pago.destinatario?.slice(0, 200) ?? null;
  const concepto = destinatario ? `Pago a ${destinatario}` : "Pago (comprobante de correo)";
  const observaciones = `Registrado desde un comprobante recibido por correo${pago.referencia ? ` (ref. ${pago.referencia})` : ""}.`;
  const existente = pendiente ?? sinComprobante ?? null;

  // El comprobante se guarda bajo el id del pago (existente o por crear).
  const idPago = existente?.id ?? crypto.randomUUID();
  const copia = guardarCopia(UPLOADS_DIR_PAGOS_IMPORTACION, idPago, c);
  const comprobante = {
    comprobanteNombre: nombreCorto(c.nombre),
    comprobanteRuta: copia.ruta,
    comprobanteMime: c.mime,
    comprobanteTamano: c.contenido.length,
  };
  try {
    await prisma.$transaction(async (tx) => {
      if (existente) {
        const r = await tx.importacionPago.updateMany({
          where: { id: existente.id, tenantId, estado: existente.estado, comprobanteRuta: null },
          data: {
            ...comprobante,
            ...(existente.estado === "Pendiente" ? { estado: "Pagado", fechaPago } : {}),
          },
        });
        if (r.count !== 1) throw new Error("pago-modificado");
      } else {
        await tx.importacionPago.create({
          data: {
            id: idPago,
            tenantId,
            ordenCompraId: ordenId,
            concepto,
            valor: pago.valor,
            moneda: pago.moneda,
            estado: "Pagado",
            fechaPago,
            responsableId: actorId,
            responsableNombre: actorNombre,
            observaciones,
            ...comprobante,
          },
        });
      }
      const nombrePago = existente?.concepto ?? concepto;
      await tx.importacionHistorial.create({
        data: {
          ordenCompraId: ordenId,
          actor: actorNombre,
          accion: existente
            ? existente.estado === "Pendiente"
              ? `Pago pagado (comprobante de correo): ${nombrePago}`
              : `Comprobante adjuntado desde correo: ${nombrePago}`
            : `Pago registrado desde comprobante de correo: ${nombrePago}`,
          detalle: `$${pago.valor.toLocaleString("es-CO")} ${pago.moneda} · ${fechaCorta(fechaPago)}`,
          etapa: "Pagos",
        },
      });
      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: actorId,
          accion: "IMPORTACION_PAGO_DESDE_CORREO",
          entidadTipo: "ImportacionPago",
          entidadId: idPago,
          detalle: `Pago ${existente ? "actualizado" : "creado"} desde comprobante de correo: ${nombrePago}.`,
          datosNuevos: JSON.stringify({
            valor: pago.valor,
            moneda: pago.moneda,
            fechaPago: fechaCorta(fechaPago),
            sha256: c.sha256,
          }),
        },
      });
    });
  } catch (error) {
    fs.unlink(copia.abs, () => {});
    if (error instanceof Error && error.message === "pago-modificado") return null;
    throw error;
  }
  return existente
    ? existente.estado === "Pendiente"
      ? `Pagos · «${existente.concepto}» marcado como Pagado`
      : `Pagos · comprobante adjuntado a «${existente.concepto}»`
    : `Pagos · pago «${concepto}» registrado como Pagado`;
}

async function aplicarEstados(p: {
  tenantId: string;
  ordenId: string;
  actorNombre: string;
  actorId: string | null;
  lote: LoteDist;
  a: AnalisisDocumento;
  nombre: string;
}): Promise<string[]> {
  const { tenantId, ordenId, actorNombre, actorId, lote, a, nombre } = p;
  const cambios: string[] = [];

  // Hitos reales: llegada a puerto (certificado) y embarque a bordo (factura comercial).
  const candidatosHito: Array<{ tipo: TipoHitoLote; fecha: Date | null }> = [];
  if (a.clasificacion === "Certificado de fletes") {
    candidatosHito.push({ tipo: "LLEGADA_PUERTO", fecha: aFecha(dato(a, "Arribo real")) });
  }
  if (a.clasificacion === "Factura comercial") {
    candidatosHito.push({
      tipo: "EMBARQUE_REAL",
      fecha: aFecha(dato(a, "Embarque a bordo (ETD)")),
    });
  }
  // En tránsito hacia Ricol: el contenedor sale del puerto con un comodato (documento de transporte).
  // Solo si el expediente ya tiene levante; la fecha es la del documento, nunca una supuesta.
  if (a.clasificacion === "Comodato de contenedor" && lote.expediente?.fechaLevante) {
    candidatosHito.push({
      tipo: "TRANSITO_HACIA_PLANTA",
      fecha: aFecha(dato(a, "Fecha del comodato")),
    });
  }
  for (const h of candidatosHito) {
    if (!h.fecha) continue;
    if (lote.hitos.some((x) => x.tipo === h.tipo)) continue; // nunca pisa un hito existente
    const existentes: HitosExistentes = {};
    for (const x of lote.hitos) existentes[x.tipo as TipoHitoLote] = x.fecha;
    if (validarHito(h.tipo, h.fecha, existentes, new Date())) continue;
    try {
      // Hito y estado del embarque van juntos: un hito guardado ya no se vuelve a procesar,
      // así que un estado que fallara por separado quedaría desactualizado.
      const nuevoEstado = await prisma.$transaction(async (tx) => {
        await tx.loteImportacionHito.create({
          data: {
            tenantId,
            loteId: lote.id,
            tipo: h.tipo,
            fecha: h.fecha!,
            origen: ORIGEN_HITO_DOCUMENTO,
            nota: `Leído de «${nombreCorto(nombre).slice(0, 120)}»`.slice(0, 500),
            registradoPorId: actorId,
            registradoPorNombre: actorNombre,
          },
        });
        await tx.importacionHistorial.create({
          data: {
            ordenCompraId: ordenId,
            actor: actorNombre,
            accion: `Hito registrado desde documento de correo: ${ETIQUETA_HITO[h.tipo]}`,
            detalle: `Lote ${lote.blAwb}: ${fechaCorta(h.fecha!)} (${nombreCorto(nombre)})`,
            etapa: ETAPA_HITO[h.tipo],
          },
        });
        await tx.auditoria.create({
          data: {
            tenantId,
            usuarioId: actorId,
            accion: "IMPORTACION_HITO_DESDE_CORREO",
            entidadTipo: "LoteImportacion",
            entidadId: lote.id,
            detalle: `${ETIQUETA_HITO[h.tipo]} ${fechaCorta(h.fecha!)} leído de ${nombreCorto(nombre)}.`,
          },
        });
        return sincronizarEstadoTransito(tx, {
          tenantId,
          loteId: lote.id,
          ordenCompraId: ordenId,
          blAwb: lote.blAwb,
        });
      });
      lote.hitos.push({ tipo: h.tipo, fecha: h.fecha });
      if (nuevoEstado) cambios.push(`Estado del embarque: ${nuevoEstado} (BL ${lote.blAwb})`);
      cambios.push(`${ETIQUETA_HITO[h.tipo]}: ${fechaCorta(h.fecha)} (BL ${lote.blAwb})`);
    } catch (error) {
      // Otro proceso lo registró al mismo tiempo (índice único lote+tipo): no es un error.
      if (!(
        typeof error === "object" &&
        error !== null &&
        (error as { code?: string }).code === "P2002"
      ))
        throw error;
    }
  }

  // Fechas oficiales del embarque: SOLO si están vacías.
  const datos: { fechaLlegadaEstimada?: Date; fechaEmbarque?: Date } = {};
  const eta =
    a.clasificacion === "Certificado de fletes" ? aFecha(dato(a, "Arribo estimado")) : null;
  const etd =
    a.clasificacion === "Factura comercial" ? aFecha(dato(a, "Embarque a bordo (ETD)")) : null;
  if (eta && !lote.fechaLlegadaEstimada) datos.fechaLlegadaEstimada = eta;
  if (etd && !lote.fechaEmbarque) datos.fechaEmbarque = etd;
  if (Object.keys(datos).length > 0) {
    const r = await prisma.loteImportacion.updateMany({
      where: {
        id: lote.id,
        tenantId,
        ...(datos.fechaLlegadaEstimada ? { fechaLlegadaEstimada: null } : {}),
        ...(datos.fechaEmbarque ? { fechaEmbarque: null } : {}),
      },
      data: datos,
    });
    if (r.count === 1) {
      if (datos.fechaLlegadaEstimada) {
        lote.fechaLlegadaEstimada = datos.fechaLlegadaEstimada;
        cambios.push(`ETA oficial: ${fechaCorta(datos.fechaLlegadaEstimada)} (BL ${lote.blAwb})`);
      }
      if (datos.fechaEmbarque) {
        lote.fechaEmbarque = datos.fechaEmbarque;
        cambios.push(`Fecha de embarque: ${fechaCorta(datos.fechaEmbarque)} (BL ${lote.blAwb})`);
      }
      await prisma.importacionHistorial.create({
        data: {
          ordenCompraId: ordenId,
          actor: actorNombre,
          accion: "Fechas del embarque completadas desde documento de correo",
          detalle: `Lote ${lote.blAwb}: ${Object.entries(datos)
            .map(([k, v]) => `${k}=${fechaCorta(v as Date)}`)
            .join(", ")} (${nombreCorto(nombre)})`,
          etapa: "Embarque",
        },
      });
      await prisma.auditoria.create({
        data: {
          tenantId,
          usuarioId: actorId,
          accion: "IMPORTACION_FECHAS_DESDE_CORREO",
          entidadTipo: "LoteImportacion",
          entidadId: lote.id,
          detalle: `Fechas del embarque completadas desde ${nombreCorto(nombre)}.`,
          datosNuevos: JSON.stringify(
            Object.fromEntries(Object.entries(datos).map(([k, v]) => [k, fechaCorta(v as Date)])),
          ),
        },
      });
    }
  }
  cambios.push(
    ...(await aplicarDatosEmbarque({ tenantId, ordenId, actorNombre, actorId, lote, a, nombre })),
  );
  return cambios;
}

/**
 * Plasma en el embarque lo que el documento dice: contenedores (se crean los que
 * falten), contenedor principal, naviera y nombre del buque. Solo completa lo
 * vacío; nunca reemplaza un dato cargado por una persona.
 */
async function aplicarDatosEmbarque(p: {
  tenantId: string;
  ordenId: string;
  actorNombre: string;
  actorId: string | null;
  lote: LoteDist;
  a: AnalisisDocumento;
  nombre: string;
}): Promise<string[]> {
  const { tenantId, ordenId, actorNombre, actorId, lote, a, nombre } = p;
  const cambios: string[] = [];
  const fuente = nombreCorto(nombre);
  lote.contenedores = lote.contenedores ?? [];

  const registrar = async (accion: string, detalle: string, auditAccion: string) => {
    await prisma.importacionHistorial.create({
      data: { ordenCompraId: ordenId, actor: actorNombre, accion, detalle, etapa: "Embarque" },
    });
    await prisma.auditoria.create({
      data: {
        tenantId,
        usuarioId: actorId,
        accion: auditAccion,
        entidadTipo: "LoteImportacion",
        entidadId: lote.id,
        detalle: detalle.slice(0, 500),
      },
    });
  };

  // Contenedores: se crean los que el documento lista y aún no están registrados.
  const existentes = new Set(lote.contenedores.map((c) => c.numero.toUpperCase()));
  const nuevos: string[] = [];
  for (const numero of contenedoresLeidos(dato(a, "Contenedores") ?? dato(a, "Contenedor"))) {
    if (existentes.has(numero)) continue;
    try {
      await prisma.contenedorLote.create({ data: { loteId: lote.id, numero } });
    } catch (error) {
      if (esCodigoUnico(error)) continue; // otro proceso lo registró al mismo tiempo
      throw error;
    }
    existentes.add(numero);
    lote.contenedores.push({ numero });
    nuevos.push(numero);
  }
  if (nuevos.length > 0) {
    await registrar(
      "Contenedores registrados desde documento de correo",
      `Lote ${lote.blAwb}: ${nuevos.join(", ")} (${fuente})`,
      "IMPORTACION_CONTENEDORES_DESDE_CORREO",
    );
    cambios.push(`Contenedores registrados: ${nuevos.join(", ")} (BL ${lote.blAwb})`);
  }

  // Campos de texto del embarque: solo si están vacíos.
  const texto = (v: string | undefined, max: number) => {
    const t = v?.replace(/\s+/g, " ").trim();
    return t ? t.slice(0, max) : null;
  };
  const candidatos: Array<{
    campo: "contenedor" | "naviera" | "buqueNombre";
    etiqueta: string;
    valor: string | null;
  }> = [
    { campo: "contenedor", etiqueta: "Contenedor", valor: [...existentes][0] ?? null },
    {
      campo: "naviera",
      etiqueta: "Naviera",
      valor: texto(dato(a, "Naviera") ?? dato(a, "Línea"), 255),
    },
    { campo: "buqueNombre", etiqueta: "Buque", valor: texto(dato(a, "Buque"), 255) },
  ];
  for (const c of candidatos) {
    if (!c.valor || lote[c.campo]?.trim()) continue;
    const r = await prisma.loteImportacion.updateMany({
      where: { id: lote.id, tenantId, OR: [{ [c.campo]: null }, { [c.campo]: "" }] },
      data: { [c.campo]: c.valor },
    });
    if (r.count !== 1) continue;
    lote[c.campo] = c.valor;
    await registrar(
      `${c.etiqueta} completado desde documento de correo`,
      `Lote ${lote.blAwb}: ${c.etiqueta} = ${c.valor} (${fuente})`,
      "IMPORTACION_DATOS_EMBARQUE_DESDE_CORREO",
    );
    cambios.push(`${c.etiqueta}: ${c.valor} (BL ${lote.blAwb})`);
  }
  return cambios;
}
