import {
  extraerReferenciasObservaciones,
  type ReferenciasObservaciones,
} from "./importaciones-observaciones";
import { prisma } from "../../config/prisma";
import { fechaEnTexto } from "../../integrations/estado-importacion/html-filas";
import { bloquearOrdenVigente } from "./importaciones-bandeja-vinculo";
import {
  crearExtractorIa,
  crearLectorCorreoIa,
  leerConfigExtractorIa,
} from "../../integrations/document-extraction/ia-config";
import { enriquecerDocumentosConIa } from "./importaciones-ia-enriquecimiento";
import { registrarHitoTransitoDesdeIa } from "./importaciones-hito-transito-ia";
import {
  adjuntarDocumentosDeCorreo,
  type ResultadoAdjuntos,
} from "./importaciones-adjuntos-correo";
import {
  distribuirDocumentosDeCorreo,
  type ResultadoDistribucion,
} from "./importaciones-distribucion-correo";
import { aplicarTablaProveedor, type FilaConFecha } from "./importaciones-tabla-proveedor";
import { conciliarAduana } from "./importaciones-conciliacion-aduana";
import { reconocerDocumentosGuardados } from "./importaciones-reconocer-guardados";
import { leerAvisosDeCorreos, type TextoCorreo } from "./importaciones-avisos-correo";
import type { ContextoCorreo } from "../../integrations/document-extraction/gemini-lector-correo";
import {
  buscarHallazgosEnGmail,
  LIMITES_REVISION_COMPLETA,
  type AdjuntoCandidato,
  type AdjuntoOmitido,
  type GrupoHallazgos,
  type MensajeRevisado,
  type OrdenParaBusqueda,
  type ResultadoBusquedaGmail,
} from "./importaciones-documentacion-gmail";

/**
 * Descubrimiento de documentación para tracking a partir de los correos que la
 * Bandeja de Importaciones YA ingirió (buzones aprobados por Sistemas) y que ya
 * están vinculados a la orden. No lee Gmail ni buzones nuevos.
 *
 * Concordancia con la orden: solo se usan correos con `ordenCompraId` igual a
 * la orden (el matching de la Bandeja ya validó proveedor/referencia) y en los
 * que participa el correo confirmado del responsable. Los datos se APLICAN solo
 * si no contradicen al embarque: un campo vacío se completa; un valor distinto,
 * varios valores distintos o un BL que no corresponde a ningún embarque NO se
 * aplican y quedan "en revisión". Nunca se sobrescribe un dato existente.
 *
 * Solo se aplican identificadores de tracking (contenedor, naviera). ETA/ETD y
 * puertos se muestran como informativos: la ETA del proveedor es un dato
 * comercial que no se reemplaza en silencio.
 */

const CAMPOS_APLICABLES = ["contenedor", "naviera"] as const;
type CampoAplicable = (typeof CAMPOS_APLICABLES)[number];
const CAMPOS_INFORMATIVOS = ["eta", "etd", "puertoOrigen", "puertoDestino"] as const;
const CAMPOS_LEIDOS: string[] = ["bl", "awb", ...CAMPOS_APLICABLES, ...CAMPOS_INFORMATIVOS];
const PATRON_CONTENEDOR = /^[A-Z]{4}\d{7}$/;
const LARGO_MAX_EVIDENCIA = 200;
const MAX_CORREOS = 50;

export interface Hallazgo {
  campo: string;
  valor: string;
  evidencia: string | null;
}

export interface LoteParaDecision {
  id: string;
  blAwb: string;
  contenedor: string | null;
  naviera: string | null;
}

export interface AplicacionCampo {
  loteId: string;
  blAwb: string;
  campo: CampoAplicable;
  valor: string;
  evidencia: string | null;
}

export interface CampoEnRevision {
  campo: string;
  valores: string[];
  motivo: string;
}

export interface DecisionDocumentacion {
  aplicar: AplicacionCampo[];
  revision: CampoEnRevision[];
  informativos: Array<{ campo: string; valores: string[] }>;
  sinEmbarque: boolean;
}

const normalizarBl = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");

function distintos(hallazgos: Hallazgo[], campo: string, normalizar: (v: string) => string) {
  const mapa = new Map<string, Hallazgo>();
  for (const h of hallazgos) {
    if (h.campo !== campo) continue;
    const valor = h.valor.trim();
    if (!valor) continue;
    const clave = normalizar(valor);
    if (!mapa.has(clave)) mapa.set(clave, { ...h, valor });
  }
  return [...mapa.values()];
}

/** Regla pura: qué se aplica y qué queda en revisión. Sin base de datos. */
export function decidirDatosEmbarque(
  lotes: LoteParaDecision[],
  hallazgos: Hallazgo[],
): DecisionDocumentacion {
  const decision: DecisionDocumentacion = {
    aplicar: [],
    revision: [],
    informativos: [],
    sinEmbarque: lotes.length === 0,
  };

  for (const campo of CAMPOS_INFORMATIVOS) {
    const valores = distintos(hallazgos, campo, (v) => v.toLowerCase()).map((h) => h.valor);
    if (valores.length > 0) decision.informativos.push({ campo, valores });
  }

  const identificadoresBl = [
    ...distintos(hallazgos, "bl", normalizarBl),
    ...distintos(hallazgos, "awb", normalizarBl),
  ];
  const blsDocs = [...new Set(identificadoresBl.map((h) => normalizarBl(h.valor)))];

  const algunDato = CAMPOS_APLICABLES.some((c) => hallazgos.some((h) => h.campo === c));
  if (lotes.length === 0) return decision;
  if (!algunDato) return decision;

  let objetivo: LoteParaDecision | null = null;
  if (blsDocs.length > 0) {
    objetivo = lotes.find((l) => blsDocs.includes(normalizarBl(l.blAwb))) ?? null;
    if (!objetivo) {
      decision.revision.push({
        campo: "bl",
        valores: identificadoresBl.map((h) => h.valor),
        motivo: "El BL/AWB de los documentos no coincide con ningún embarque de la orden.",
      });
      return decision;
    }
    if (blsDocs.length > 1 && blsDocs.some((b) => b !== normalizarBl(objetivo!.blAwb))) {
      decision.revision.push({
        campo: "bl",
        valores: identificadoresBl.map((h) => h.valor),
        motivo: "Los documentos mencionan más de un BL/AWB; no se puede asignar con certeza.",
      });
      return decision;
    }
  } else if (lotes.length === 1) {
    objetivo = lotes[0];
  } else {
    decision.revision.push({
      campo: "bl",
      valores: [],
      motivo:
        "La orden tiene varios embarques y los documentos no traen BL/AWB para identificarlos.",
    });
    return decision;
  }

  for (const campo of CAMPOS_APLICABLES) {
    const candidatos = distintos(
      hallazgos,
      campo,
      campo === "contenedor" ? (v) => v.toUpperCase().replace(/\s/g, "") : (v) => v.toLowerCase(),
    ).map((h) =>
      campo === "contenedor" ? { ...h, valor: h.valor.toUpperCase().replace(/\s/g, "") } : h,
    );
    if (candidatos.length === 0) continue;

    if (campo === "contenedor" && candidatos.some((c) => !PATRON_CONTENEDOR.test(c.valor))) {
      decision.revision.push({
        campo,
        valores: candidatos.map((c) => c.valor),
        motivo: "El valor no tiene el formato de contenedor (4 letras y 7 dígitos).",
      });
      continue;
    }
    if (candidatos.length > 1) {
      decision.revision.push({
        campo,
        valores: candidatos.map((c) => c.valor),
        motivo: "Los documentos traen valores distintos.",
      });
      continue;
    }
    const actual = objetivo[campo]?.trim() ?? "";
    const nuevo = candidatos[0];
    if (!actual) {
      decision.aplicar.push({
        loteId: objetivo.id,
        blAwb: objetivo.blAwb,
        campo,
        valor: nuevo.valor,
        evidencia: nuevo.evidencia ? nuevo.evidencia.slice(0, LARGO_MAX_EVIDENCIA) : null,
      });
    } else if (actual.toLowerCase() !== nuevo.valor.toLowerCase()) {
      decision.revision.push({
        campo,
        valores: [actual, nuevo.valor],
        motivo: "El embarque ya tiene un valor distinto al de los documentos; no se sobrescribe.",
      });
    }
  }
  return decision;
}

/* ------------------------------------------------------------------ */
/* Propuesta de embarque (orden sin embarques)                         */
/* ------------------------------------------------------------------ */

export interface PropuestaEmbarque {
  datos: {
    blAwb: string | null;
    contenedor: string | null;
    naviera: string | null;
    puertoOrigen: string | null;
    puertoDestino: string | null;
    fechaEmbarque: string | null;
    fechaLlegadaEstimada: string | null;
  };
  evidencias: Record<string, string | null>;
  /** Datos obligatorios para crear un embarque que no se encontraron. */
  faltantes: string[];
  /** Datos con valores distintos o inválidos: no se proponen. */
  conflictos: CampoEnRevision[];
}

const OBLIGATORIOS_EMBARQUE = ["blAwb", "puertoOrigen", "puertoDestino"] as const;

/**
 * Arma lo que los documentos permiten PROPONER para un embarque nuevo. Nunca
 * crea nada: una persona revisa, completa lo que falte y confirma.
 */
export function proponerEmbarque(hallazgos: Hallazgo[]): PropuestaEmbarque {
  const datos: PropuestaEmbarque["datos"] = {
    blAwb: null,
    contenedor: null,
    naviera: null,
    puertoOrigen: null,
    puertoDestino: null,
    fechaEmbarque: null,
    fechaLlegadaEstimada: null,
  };
  const evidencias: Record<string, string | null> = {};
  const conflictos: CampoEnRevision[] = [];

  const tomar = (
    destino: keyof PropuestaEmbarque["datos"],
    campos: string[],
    normalizar: (v: string) => string,
    convertir: (v: string) => string | null = (v) => v,
    validar?: (v: string) => boolean,
    /** Varios valores distintos son legítimos (ej. varios contenedores de un mismo BL): propone el primero. */
    admiteVarios = false,
  ) => {
    for (const campo of campos) {
      const candidatos = distintos(hallazgos, campo, normalizar);
      if (candidatos.length === 0) continue;
      const valores = candidatos
        .map((c) => convertir(c.valor))
        .filter((v): v is string => Boolean(v));
      if (valores.length === 0) continue;
      if (candidatos.length > 1 && admiteVarios && valores.every((v) => !validar || validar(v))) {
        datos[destino] = valores[0];
        evidencias[destino] = `Contenedores en los documentos: ${valores.join(", ")}`.slice(
          0,
          LARGO_MAX_EVIDENCIA,
        );
        return;
      }
      if (candidatos.length > 1) {
        conflictos.push({
          campo: destino,
          valores,
          motivo: "Los documentos traen valores distintos.",
        });
        return;
      }
      if (validar && !validar(valores[0])) {
        conflictos.push({
          campo: destino,
          valores,
          motivo: "El valor no tiene un formato válido.",
        });
        return;
      }
      datos[destino] = valores[0];
      evidencias[destino] = candidatos[0].evidencia
        ? candidatos[0].evidencia.slice(0, LARGO_MAX_EVIDENCIA)
        : null;
      return;
    }
  };

  tomar("blAwb", ["bl", "awb"], normalizarBl);
  tomar(
    "contenedor",
    ["contenedor"],
    (v) => v.toUpperCase().replace(/\s/g, ""),
    (v) => v.toUpperCase().replace(/\s/g, ""),
    (v) => PATRON_CONTENEDOR.test(v),
    true,
  );
  tomar("naviera", ["naviera"], (v) => v.toLowerCase());
  tomar("puertoOrigen", ["puertoOrigen"], (v) => v.split(",")[0].trim().toLowerCase());
  tomar("puertoDestino", ["puertoDestino"], (v) => v.split(",")[0].trim().toLowerCase());
  tomar("fechaEmbarque", ["etd"], (v) => v.toLowerCase(), fechaEnTexto);
  tomar("fechaLlegadaEstimada", ["eta"], (v) => v.toLowerCase(), fechaEnTexto);

  return {
    datos,
    evidencias,
    faltantes: OBLIGATORIOS_EMBARQUE.filter((c) => !datos[c]),
    conflictos,
  };
}

/* ------------------------------------------------------------------ */
/* Acceso a datos (siempre acotado por tenantId)                       */
/* ------------------------------------------------------------------ */

type Fallo = { ok: false; status: number; message: string };

export async function cargarOrdenYResponsable(tenantId: string, ordenId: string) {
  const orden = await prisma.ordenCompraIntl.findFirst({
    where: { id: ordenId, tenantId, eliminado: false },
    select: {
      id: true,
      estado: true,
      codigo: true,
      numeroOrden: true,
      fechaOrden: true,
      proveedorExtranjero: true,
      items: {
        select: { descripcion: true, referencia: true, referenciaProveedor: true },
        take: 20,
      },
      observaciones: true,
      correoSeguimiento: true,
      responsableUsuario: { select: { nombre: true, email: true } },
    },
  });
  return orden;
}

type OrdenConResponsable = NonNullable<Awaited<ReturnType<typeof cargarOrdenYResponsable>>>;

/** Correo con el que se busca: el elegido en la orden o, si no hay, el del responsable. */
export function correoEfectivo(orden: OrdenConResponsable): string | null {
  const elegido = orden.correoSeguimiento?.trim();
  return elegido || orden.responsableUsuario?.email?.trim() || null;
}

export interface OpcionCorreo {
  correo: string;
  etiqueta: string;
}

export interface OpcionesCorreoSeguimiento {
  seleccionado: string | null;
  /** Correo que se usaría hoy (el elegido o el del responsable). */
  efectivo: string | null;
  opciones: OpcionCorreo[];
}

const ESTADOS_BUZON_SELECCIONABLES = ["APROBADO", "ACTIVO", "PAUSADO"];

async function listarOpcionesCorreo(
  tenantId: string,
  orden: OrdenConResponsable,
): Promise<OpcionCorreo[]> {
  const buzones = await prisma.buzonImportaciones.findMany({
    where: { tenantId, estado: { in: ESTADOS_BUZON_SELECCIONABLES } },
    select: { direccion: true },
    orderBy: { direccion: "asc" },
  });
  const opciones = new Map<string, OpcionCorreo>();
  const email = orden.responsableUsuario?.email?.trim();
  if (email) {
    opciones.set(email.toLowerCase(), {
      correo: email,
      etiqueta: `Responsable: ${orden.responsableUsuario?.nombre ?? email}`,
    });
  }
  for (const b of buzones) {
    const clave = b.direccion.toLowerCase();
    if (!opciones.has(clave))
      opciones.set(clave, { correo: b.direccion, etiqueta: "Buzón de Importaciones" });
  }
  return [...opciones.values()];
}

export async function obtenerOpcionesCorreoSeguimiento(
  tenantId: string,
  ordenId: string,
): Promise<OpcionesCorreoSeguimiento | null> {
  const orden = await cargarOrdenYResponsable(tenantId, ordenId);
  if (!orden) return null;
  return {
    seleccionado: orden.correoSeguimiento?.trim() || null,
    efectivo: correoEfectivo(orden),
    opciones: await listarOpcionesCorreo(tenantId, orden),
  };
}

/** Elige (o quita, con null) el correo de seguimiento. Solo valores de la lista de opciones. */
export async function fijarCorreoSeguimiento(
  tenantId: string,
  ordenId: string,
  usuarioId: string,
  correo: string | null,
): Promise<{ ok: true } | Fallo> {
  const orden = await cargarOrdenYResponsable(tenantId, ordenId);
  if (!orden) return { ok: false, status: 404, message: "Orden no encontrada." };
  if (orden.estado === "Anulada") {
    return { ok: false, status: 409, message: "La orden está anulada." };
  }
  let valor: string | null = null;
  if (correo) {
    const opcion = (await listarOpcionesCorreo(tenantId, orden)).find(
      (o) => o.correo.toLowerCase() === correo.trim().toLowerCase(),
    );
    if (!opcion) {
      return {
        ok: false,
        status: 400,
        message: "El correo no es el del responsable ni un buzón registrado de Importaciones.",
      };
    }
    valor = opcion.correo;
  }
  if ((orden.correoSeguimiento ?? null) === valor) return { ok: true };

  const resultado = await prisma.$transaction(async (tx) => {
    if (!(await bloquearOrdenVigente(tx, tenantId, ordenId))) return false;
    const cambio = await tx.ordenCompraIntl.updateMany({
      where: { id: ordenId, tenantId },
      data: { correoSeguimiento: valor },
    });
    if (cambio.count !== 1) return false;
    await tx.auditoria.create({
      data: {
        tenantId,
        usuarioId,
        accion: "IMPORTACION_ORDEN_CORREO_SEGUIMIENTO",
        entidadTipo: "OrdenCompraIntl",
        entidadId: ordenId,
        detalle: valor
          ? "Correo de seguimiento de la orden actualizado."
          : "Correo de seguimiento de la orden retirado.",
        datosAnteriores: JSON.stringify({ correoSeguimiento: orden.correoSeguimiento ?? null }),
        datosNuevos: JSON.stringify({ correoSeguimiento: valor }),
      },
    });
    return true;
  });
  return resultado
    ? { ok: true }
    : { ok: false, status: 409, message: "La orden ya no está vigente." };
}

function participaResponsable(correoResponsable: string) {
  return [
    { origenes: { some: { buzon: { direccion: correoResponsable } } } },
    { remitente: { contains: correoResponsable } },
    { destinatarios: { contains: correoResponsable } },
  ];
}

async function cargarHallazgos(tenantId: string, ordenId: string, correoResponsable: string) {
  const correos = await prisma.importacionCorreo.findMany({
    where: {
      tenantId,
      ordenCompraId: ordenId,
      OR: participaResponsable(correoResponsable),
    },
    select: {
      adjuntos: {
        select: {
          extracciones: {
            where: { campo: { in: CAMPOS_LEIDOS } },
            select: { campo: true, valorExtraido: true, evidencia: true },
          },
        },
      },
    },
    orderBy: { fechaRecibido: "desc" },
    take: MAX_CORREOS,
  });
  const hallazgos: Hallazgo[] = correos.flatMap((c) =>
    c.adjuntos.flatMap((a) =>
      a.extracciones.map((e) => ({
        campo: e.campo,
        valor: e.valorExtraido,
        evidencia: e.evidencia,
      })),
    ),
  );
  return { correosRevisados: correos.length, hallazgos };
}

export interface CorreoVisible {
  id: string;
  fecha: string;
  remitente: string;
  asunto: string;
  adjuntos: number;
}

export interface ContextoDocumentacion {
  responsable: { nombre: string; email: string } | null;
  correosVinculados: number;
  /** Solo con permiso para ver correos de la Bandeja; si no, null. */
  correos: CorreoVisible[] | null;
  /** true si el correo es un buzón aprobado por Sistemas: se busca en todo el buzón, no solo en lo ya ingerido. */
  busquedaGeneralDisponible: boolean;
  /** Correos del responsable que NINGUNA orden tiene vinculados (no se usan para aplicar). */
  sinVincular: { total: number; correos: CorreoVisible[] | null };
}

const LIMITE_CORREOS_VISIBLES = 10;

const SELECT_CORREO_VISIBLE = {
  id: true,
  fechaRecibido: true,
  remitente: true,
  asunto: true,
  _count: { select: { adjuntos: true } },
} as const;

function aVisible(c: {
  id: string;
  fechaRecibido: Date;
  remitente: string;
  asunto: string;
  _count: { adjuntos: number };
}): CorreoVisible {
  return {
    id: c.id,
    fecha: c.fechaRecibido.toISOString(),
    remitente: c.remitente,
    asunto: c.asunto,
    adjuntos: c._count.adjuntos,
  };
}

/** Datos para que la persona confirme el correo del responsable. Solo lectura. */
export async function obtenerContextoDocumentacion(
  tenantId: string,
  ordenId: string,
  opciones: { verCorreos: boolean } = { verCorreos: false },
): Promise<ContextoDocumentacion | null> {
  const orden = await cargarOrdenYResponsable(tenantId, ordenId);
  if (!orden) return null;
  const correo = correoEfectivo(orden);
  if (!correo) {
    return {
      responsable: null,
      correosVinculados: 0,
      correos: null,
      busquedaGeneralDisponible: false,
      sinVincular: { total: 0, correos: null },
    };
  }
  const participa = participaResponsable(correo);
  const dondeVinculados = { tenantId, ordenCompraId: ordenId, OR: participa };
  const dondeSinVincular = { tenantId, ordenCompraId: null, OR: participa };

  const [totalVinculados, totalSinVincular, vinculados, sinVincular, buzon] = await Promise.all([
    prisma.importacionCorreo.count({ where: dondeVinculados }),
    prisma.importacionCorreo.count({ where: dondeSinVincular }),
    opciones.verCorreos
      ? prisma.importacionCorreo.findMany({
          where: dondeVinculados,
          select: SELECT_CORREO_VISIBLE,
          orderBy: { fechaRecibido: "desc" },
          take: LIMITE_CORREOS_VISIBLES,
        })
      : Promise.resolve(null),
    opciones.verCorreos
      ? prisma.importacionCorreo.findMany({
          where: dondeSinVincular,
          select: SELECT_CORREO_VISIBLE,
          orderBy: { fechaRecibido: "desc" },
          take: LIMITE_CORREOS_VISIBLES,
        })
      : Promise.resolve(null),
    buscarBuzonAprobado(tenantId, correo),
  ]);
  return {
    responsable: { nombre: orden.responsableUsuario?.nombre ?? "Sin responsable", email: correo },
    correosVinculados: totalVinculados,
    correos: vinculados ? vinculados.map(aVisible) : null,
    busquedaGeneralDisponible: Boolean(buzon),
    sinVincular: {
      total: totalSinVincular,
      correos: sinVincular ? sinVincular.map(aVisible) : null,
    },
  };
}

const ESTADOS_BUZON_BUSQUEDA = ["APROBADO", "ACTIVO"];

export function buscarBuzonAprobado(tenantId: string, direccion: string) {
  return prisma.buzonImportaciones.findFirst({
    where: { tenantId, direccion, estado: { in: ESTADOS_BUZON_BUSQUEDA } },
    select: { direccion: true },
  });
}

export interface BusquedaGeneral {
  realizada: boolean;
  motivo: string | null;
  consulta: string | null;
  mensajes: MensajeRevisado[];
}

export type BuscarEnGmail = (
  buzon: string,
  orden: OrdenParaBusqueda,
  lotes: Array<{ blAwb: string; contenedor: string | null; booking: string | null }>,
) => Promise<ResultadoBusquedaGmail | null>;

/** Busca en todo el buzón elegido solo si Sistemas lo aprobó; deja auditoría del acceso. */
async function ejecutarBusquedaGeneral(
  tenantId: string,
  usuarioId: string | null,
  orden: OrdenConResponsable,
  correo: string,
  lotes: Array<{ id: string; blAwb: string; contenedor: string | null; booking: string | null }>,
  buscar: BuscarEnGmail,
): Promise<{
  resumen: BusquedaGeneral;
  hallazgos: Hallazgo[];
  grupos: GrupoHallazgos[];
  adjuntos: AdjuntoCandidato[];
  omitidos: AdjuntoOmitido[];
  tablas: FilaConFecha[];
}> {
  const vacio = (motivo: string) => ({
    resumen: { realizada: false, motivo, consulta: null, mensajes: [] } as BusquedaGeneral,
    hallazgos: [] as Hallazgo[],
    grupos: [] as GrupoHallazgos[],
    adjuntos: [] as AdjuntoCandidato[],
    omitidos: [] as AdjuntoOmitido[],
    tablas: [] as FilaConFecha[],
  });
  const buzon = await buscarBuzonAprobado(tenantId, correo);
  if (!buzon) {
    return vacio(
      "El correo no es un buzón aprobado por Sistemas: solo se revisaron los correos ya vinculados a la orden.",
    );
  }
  let resultado: ResultadoBusquedaGmail | null = null;
  let fallo = false;
  try {
    resultado = await buscar(
      buzon.direccion,
      {
        codigo: orden.codigo,
        numeroOrden: orden.numeroOrden,
        fechaOrden: orden.fechaOrden,
        proveedorExtranjero: orden.proveedorExtranjero,
        items: orden.items,
        referencias: extraerReferenciasObservaciones(orden.observaciones),
      },
      lotes,
    );
  } catch {
    fallo = true;
  }
  try {
    await prisma.auditoria.create({
      data: {
        tenantId,
        usuarioId,
        accion: "IMPORTACION_ORDEN_BUSQUEDA_CORREO",
        entidadTipo: "OrdenCompraIntl",
        entidadId: orden.id,
        detalle: fallo
          ? `Búsqueda general en el buzón ${buzon.direccion} falló.`
          : `Búsqueda general en el buzón ${buzon.direccion}: ${resultado?.mensajes.length ?? 0} mensaje(s) revisados.`,
        datosNuevos: JSON.stringify({
          buzon: buzon.direccion,
          consulta: resultado?.consulta ?? null,
        }),
      },
    });
  } catch {
    // La auditoría de lectura no debe impedir consultar el estado.
  }
  if (fallo) return vacio("No fue posible buscar en Gmail en este momento.");
  if (!resultado) return vacio("La orden no tiene identificadores para armar la búsqueda.");
  return {
    resumen: {
      realizada: true,
      motivo: null,
      consulta: resultado.consulta,
      mensajes: resultado.mensajes,
    },
    hallazgos: resultado.hallazgos,
    grupos: resultado.grupos,
    adjuntos: resultado.adjuntos ?? [],
    omitidos: resultado.omitidos ?? [],
    tablas: resultado.tablas ?? [],
  };
}

/**
 * Completa una propuesta con lo que dicen las notas de Siesa, SOLO en campos que
 * quedaron vacíos y cuando el BL de la propuesta coincide con el de las notas
 * (o la propuesta no tiene BL y las notas traen exactamente uno). Nunca pisa
 * datos de los correos.
 */
export function completarPropuestaConNotas(
  propuesta: PropuestaEmbarque,
  refs: ReferenciasObservaciones,
): PropuestaEmbarque {
  const datos = { ...propuesta.datos };
  const evidencias = { ...propuesta.evidencias };
  const fuente = "Observaciones de la orden (Siesa)";
  if (!datos.blAwb && refs.bls.length === 1) {
    datos.blAwb = refs.bls[0];
    evidencias.blAwb = `${fuente}: BL ${refs.bls[0]}`;
  }
  const mismoBl =
    datos.blAwb !== null && refs.bls.some((b) => normalizarBl(b) === normalizarBl(datos.blAwb!));
  if (mismoBl && !datos.contenedor && refs.contenedores.length > 0) {
    datos.contenedor = refs.contenedores[0];
    evidencias.contenedor =
      `${fuente}: contenedores ${[...refs.contenedores, ...refs.contenedoresInvalidos].join(", ")}`.slice(
        0,
        LARGO_MAX_EVIDENCIA,
      );
  }
  return {
    ...propuesta,
    datos,
    evidencias,
    faltantes: OBLIGATORIOS_EMBARQUE.filter((c) => !datos[c]),
  };
}

export interface CandidatoEmbarque {
  fecha: string;
  remitente: string;
  asunto: string;
  propuesta: PropuestaEmbarque;
}

/** Un candidato por correo que trae un BL/AWB; sin duplicar el mismo BL. */
export function candidatosDeGrupos(grupos: GrupoHallazgos[]): CandidatoEmbarque[] {
  const vistos = new Set<string>();
  const candidatos: CandidatoEmbarque[] = [];
  for (const g of grupos) {
    const propuesta = proponerEmbarque(g.hallazgos);
    const bl = propuesta.datos.blAwb;
    if (!bl) continue;
    const clave = normalizarBl(bl);
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    candidatos.push({ fecha: g.fecha, remitente: g.remitente, asunto: g.asunto, propuesta });
  }
  return candidatos;
}

export interface ResultadoDocumentacion extends Omit<DecisionDocumentacion, "aplicar"> {
  aplicados: AplicacionCampo[];
  busquedaGeneral: BusquedaGeneral;
  /** Solo cuando la orden no tiene embarques. */
  propuestaEmbarque: PropuestaEmbarque | null;
  /** Varios embarques posibles (uno por correo): la persona elige cuál es. */
  candidatosEmbarque: CandidatoEmbarque[];
  correosRevisados: number;
  noAplicados: number;
  /** true si los documentos actualizaron fechas, hitos, pagos o expediente (la pantalla debe recargar). */
  estadosActualizados: boolean;
  /** Documentos de los correos que pertenecen a la importación (adjuntados / ya existentes / omitidos). */
  documentos: ResultadoAdjuntos & {
    /** Hacia dónde se llevaron los documentos y qué estados/fechas se actualizaron. */
    distribucion: ResultadoDistribucion;
  };
}

export async function aplicarDocumentacionOrden(
  tenantId: string,
  ordenId: string,
  /** null = ejecución automática del sistema (sin persona). */
  usuarioId: string | null,
  correoConfirmado: string,
  opciones: {
    buscarEnGmail?: BuscarEnGmail;
    /** Con permiso IMPORTACIONES_CREAR: guarda en la orden los documentos de los correos. Sin esto solo se informan. */
    adjuntar?: {
      actorNombre: string;
      /** IMPORTACIONES_GESTIONAR_TRANSITO: expediente, documentos del embarque, hitos y fechas. */
      transito?: boolean;
      /** IMPORTACIONES_LIQUIDAR: pagos. */
      pagos?: boolean;
    } | null;
    guardarAdjuntos?: typeof adjuntarDocumentosDeCorreo;
    distribuirDocumentos?: typeof distribuirDocumentosDeCorreo;
  } = {},
): Promise<({ ok: true } & ResultadoDocumentacion) | Fallo> {
  const orden = await cargarOrdenYResponsable(tenantId, ordenId);
  if (!orden) return { ok: false, status: 404, message: "Orden no encontrada." };
  if (orden.estado === "Anulada") {
    return { ok: false, status: 409, message: "La orden está anulada." };
  }
  const email = correoEfectivo(orden);
  if (!email) {
    return {
      ok: false,
      status: 409,
      message: "Elige un correo de seguimiento o asigna un responsable con correo a la orden.",
    };
  }
  if (email.trim().toLowerCase() !== correoConfirmado.trim().toLowerCase()) {
    return {
      ok: false,
      status: 409,
      message: "El correo confirmado no coincide con el correo de seguimiento de la orden.",
    };
  }

  const [{ correosRevisados, hallazgos }, lotes] = await Promise.all([
    cargarHallazgos(tenantId, ordenId, email),
    prisma.loteImportacion.findMany({
      where: { ordenCompraId: ordenId, tenantId },
      select: { id: true, blAwb: true, contenedor: true, naviera: true, booking: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const general = await ejecutarBusquedaGeneral(
    tenantId,
    usuarioId,
    orden,
    email,
    lotes,
    opciones.buscarEnGmail ?? buscarHallazgosEnGmail,
  );
  const todos = [...hallazgos, ...general.hallazgos];
  const decision = decidirDatosEmbarque(lotes, todos);
  const refsNotas = extraerReferenciasObservaciones(orden.observaciones);
  const candidatosEmbarque =
    lotes.length === 0
      ? candidatosDeGrupos(general.grupos).map((c) => ({
          ...c,
          propuesta: completarPropuestaConNotas(c.propuesta, refsNotas),
        }))
      : [];
  // Con un único candidato se propone directo; con varios, la persona elige.
  const propuestaEmbarque =
    lotes.length > 0
      ? null
      : candidatosEmbarque.length === 1
        ? candidatosEmbarque[0].propuesta
        : candidatosEmbarque.length > 1
          ? null
          : completarPropuestaConNotas(proponerEmbarque(hallazgos), refsNotas);
  const aplicadas: AplicacionCampo[] = [];
  const revision = [...decision.revision];

  // La tabla del correo del proveedor (por BL) es más precisa que el asunto: va primero.
  // Exige el mismo permiso que editar el embarque.
  let tablaConCambios = false;
  if (opciones.adjuntar?.transito && general.tablas.length > 0) {
    try {
      const tabla = await aplicarTablaProveedor(tenantId, ordenId, general.tablas, {
        id: usuarioId,
        nombre: opciones.adjuntar.actorNombre,
      });
      tablaConCambios = tabla.cambios.length > 0;
      decision.aplicar = decision.aplicar.filter(
        (a) => !tabla.completados.has(`${a.loteId}:${a.campo}`),
      );
    } catch (error) {
      console.error("Error al aplicar la tabla del correo:", error);
    }
  }

  if (decision.aplicar.length > 0) {
    const vigente = await prisma.$transaction(async (tx) => {
      if (!(await bloquearOrdenVigente(tx, tenantId, ordenId))) return false;
      for (const a of decision.aplicar) {
        // Reclamo condicional: solo si el campo sigue vacío (nunca sobrescribe).
        const cambio = await tx.loteImportacion.updateMany({
          where: { id: a.loteId, tenantId, OR: [{ [a.campo]: null }, { [a.campo]: "" }] },
          data: { [a.campo]: a.valor },
        });
        if (cambio.count === 1) {
          aplicadas.push(a);
        } else {
          revision.push({
            campo: a.campo,
            valores: [a.valor],
            motivo: "El embarque cambió mientras se consultaba; no se aplicó.",
          });
        }
      }
      for (const loteId of new Set(aplicadas.map((a) => a.loteId))) {
        const delLote = aplicadas.filter((a) => a.loteId === loteId);
        await tx.auditoria.create({
          data: {
            tenantId,
            usuarioId,
            accion: "IMPORTACION_LOTE_DATOS_CORREO_APLICADOS",
            entidadTipo: "LoteImportacion",
            entidadId: loteId,
            detalle: `Datos de tracking aplicados desde correos de la orden: ${delLote
              .map((a) => a.campo)
              .join(", ")}.`,
            datosNuevos: JSON.stringify(
              delLote.map((a) => ({ campo: a.campo, valor: a.valor, evidencia: a.evidencia })),
            ),
          },
        });
      }
      return true;
    });
    if (!vigente) {
      return { ok: false, status: 409, message: "La orden ya no está vigente." };
    }
  }

  // Documentos de los correos que pertenecen a la importación.
  let estadosActualizados = tablaConCambios;
  let documentos: ResultadoAdjuntos & { distribucion: ResultadoDistribucion } = {
    adjuntados: [],
    yaExistian: [],
    omitidos: [...general.omitidos],
    distribucion: { movimientos: [], estados: [], pendientes: [] },
  };
  if (general.adjuntos.length > 0) {
    if (opciones.adjuntar) {
      try {
        const guardado = await (opciones.guardarAdjuntos ?? adjuntarDocumentosDeCorreo)({
          tenantId,
          ordenId,
          actorId: usuarioId,
          actorNombre: opciones.adjuntar.actorNombre,
          candidatos: general.adjuntos,
        });
        documentos = {
          ...guardado,
          omitidos: [...general.omitidos, ...guardado.omitidos],
          distribucion: documentos.distribucion,
        };
        // Lleva cada documento a su lugar (expediente, embarque, pagos) y alimenta fechas/hitos.
        try {
          documentos.distribucion = await (
            opciones.distribuirDocumentos ?? distribuirDocumentosDeCorreo
          )({
            tenantId,
            ordenId,
            actorId: usuarioId,
            actorNombre: opciones.adjuntar.actorNombre,
            candidatos: general.adjuntos,
            capacidades: {
              transito: Boolean(opciones.adjuntar.transito),
              pagos: Boolean(opciones.adjuntar.pagos),
            },
          });
          if (documentos.distribucion.estados.length > 0) estadosActualizados = true;
        } catch (error) {
          console.error("Error al distribuir documentos de correo:", error);
        }
      } catch (error) {
        console.error("Error al adjuntar documentos de correo a la orden:", error);
        documentos.omitidos.push({
          nombre: "(varios)",
          asunto: "",
          remitente: "",
          motivo: "No fue posible guardar los documentos de los correos.",
        });
      }
    } else {
      for (const a of general.adjuntos) {
        documentos.omitidos.push({
          nombre: a.nombre,
          asunto: a.asunto,
          remitente: a.remitente,
          motivo: "No tienes permiso para adjuntar documentos a la importación.",
        });
      }
    }
  }

  return {
    ok: true,
    documentos,
    estadosActualizados,
    aplicados: aplicadas,
    busquedaGeneral: general.resumen,
    propuestaEmbarque,
    candidatosEmbarque,
    revision,
    informativos: decision.informativos,
    sinEmbarque: decision.sinEmbarque,
    correosRevisados,
    noAplicados: revision.length,
  };
}

/**
 * Revisión automática (job): para cada orden vigente de cada empresa, hace lo mismo
 * que el panel de estado — leer el buzón aprobado, adjuntar documentos, distribuirlos
 * y actualizar estados — actuando como "Sistema" (sin usuario). Es idempotente: lo ya
 * procesado no se repite. Una orden que falla no frena a las demás.
 */
export interface ResultadoRevisionCorreos {
  ordenes: number;
  conCambios: number;
  omitidas: number;
  errores: number;
}

const MAX_CORREOS_IA_POR_CICLO = 15;
const unicos = (xs: Array<string | null>) => [...new Set(xs.filter((x): x is string => !!x))];

export async function revisarCorreosImportaciones(): Promise<ResultadoRevisionCorreos> {
  const resultado: ResultadoRevisionCorreos = {
    ordenes: 0,
    conCambios: 0,
    omitidas: 0,
    errores: 0,
  };
  // Extractor IA opcional: apagado por defecto (null => solo reglas, sin cambios de comportamiento).
  const configIa = leerConfigExtractorIa();
  const extractorIa = crearExtractorIa(configIa);
  const presupuestoIa = { restantes: configIa.maxDocumentosPorCiclo };
  const lectorCorreo = crearLectorCorreoIa(configIa);
  const presupuestoCorreos = { restantes: MAX_CORREOS_IA_POR_CICLO };
  const ordenes = await prisma.ordenCompraIntl.findMany({
    where: { eliminado: false, estado: "Confirmada" },
    select: { id: true, tenantId: true },
    orderBy: { fechaOrden: "desc" },
    take: 200,
  });
  for (const o of ordenes) {
    resultado.ordenes += 1;
    try {
      const orden = await cargarOrdenYResponsable(o.tenantId, o.id);
      const email = orden ? correoEfectivo(orden) : null;
      if (!orden || !email) {
        resultado.omitidas += 1;
        continue;
      }
      let textos: TextoCorreo[] = [];
      let contexto: ContextoCorreo | undefined;
      const r = await aplicarDocumentacionOrden(o.tenantId, o.id, null, email, {
        buscarEnGmail: async (buzon, datos, lotes) => {
          const hallado = await buscarHallazgosEnGmail(buzon, datos, lotes, {
            limites: LIMITES_REVISION_COMPLETA,
          });
          textos = hallado?.textos ?? [];
          contexto = {
            proveedor: datos.proveedorExtranjero,
            pedidos: datos.referencias?.pedidos,
            bls: unicos([...(datos.referencias?.bls ?? []), ...lotes.map((l) => l.blAwb)]),
            contenedores: unicos([
              ...(datos.referencias?.contenedores ?? []),
              ...lotes.map((l) => l.contenedor),
            ]),
          };
          return hallado;
        },
        adjuntar: { actorNombre: "Sistema", transito: true, pagos: true },
      });
      if (!r.ok) {
        resultado.omitidas += 1;
        continue;
      }
      if (extractorIa && presupuestoIa.restantes > 0) {
        await enriquecerDocumentosConIa(o.tenantId, o.id, {
          extractor: extractorIa,
          maxIntentos: configIa.maxIntentos,
          presupuesto: presupuestoIa,
        });
      }
      if (lectorCorreo) {
        await leerAvisosDeCorreos(o.tenantId, o.id, textos, {
          lector: lectorCorreo,
          presupuesto: presupuestoCorreos,
          contexto,
        });
      }
      await reconocerDocumentosGuardados(o.tenantId, o.id);
      await conciliarAduana(o.tenantId, o.id);
      // Independiente del presupuesto de IA: usa lecturas ya guardadas y la fecha de levante vigente.
      await registrarHitoTransitoDesdeIa(o.tenantId, o.id);
      if (r.documentos.adjuntados.length > 0 || r.estadosActualizados || r.aplicados.length > 0) {
        resultado.conCambios += 1;
      }
    } catch (error) {
      resultado.errores += 1;
      console.error("[importaciones-correos] Error revisando la orden:", o.id, error);
    }
  }
  return resultado;
}
