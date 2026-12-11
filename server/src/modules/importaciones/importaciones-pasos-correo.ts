import type { ExtractorIa } from "../../integrations/document-extraction/extractor-ia-schema";
import type {
  ContextoCorreo,
  LectorCorreoIa,
} from "../../integrations/document-extraction/gemini-lector-correo";
import { leerAvisosDeCorreos, type TextoCorreo } from "./importaciones-avisos-correo";
import { conciliarAduana } from "./importaciones-conciliacion-aduana";
import {
  buscarHallazgosEnGmail,
  type LimitesBusqueda,
  type LoteParaBusqueda,
  type OrdenParaBusqueda,
} from "./importaciones-documentacion-gmail";
import { registrarHitoTransitoDesdeIa } from "./importaciones-hito-transito-ia";
import { enriquecerDocumentosConIa } from "./importaciones-ia-enriquecimiento";
import { reconocerDocumentosGuardados } from "./importaciones-reconocer-guardados";

/**
 * Lo que pasa con una orden DESPUÉS de buscar en sus correos. La tarea automática y el botón
 * "Consultar estado" usan esta misma secuencia; cada uno pide solo los pasos para los que
 * tiene permiso. Un paso que falla no frena a los demás.
 */
export interface PasosTrasCorreos {
  /** Lectura con IA de los documentos pendientes. */
  ia?: { extractor: ExtractorIa; maxIntentos: number; presupuesto: { restantes: number } } | null;
  /** Novedades escritas en el texto de los correos. */
  avisos?: {
    lector: LectorCorreoIa;
    presupuesto: { restantes: number };
    textos: TextoCorreo[];
    contexto?: ContextoCorreo;
  } | null;
  /** Permiso sobre documentos: reconocer los guardados y registrar el hito que se lee de ellos. */
  documentos?: boolean;
  /** Permiso de tránsito: dejar la aduana coherente con el levante. */
  transito?: boolean;
}

export type PasoCorreo = "ia" | "avisos" | "reconocer" | "aduana" | "hito";

export interface ResultadoPasos {
  /** null si la IA no se ejecutó o falló. */
  ia: Awaited<ReturnType<typeof enriquecerDocumentosConIa>> | null;
  fallidos: PasoCorreo[];
}

export async function completarOrdenTrasCorreos(
  tenantId: string,
  ordenId: string,
  pasos: PasosTrasCorreos,
): Promise<ResultadoPasos> {
  const resultado: ResultadoPasos = { ia: null, fallidos: [] };
  const intentar = async (paso: PasoCorreo, accion: () => Promise<unknown>) => {
    try {
      await accion();
    } catch (error) {
      resultado.fallidos.push(paso);
      console.error(
        `[importaciones-correos] Paso "${paso}" fallido:`,
        ordenId,
        error instanceof Error ? error.name : "error",
      );
    }
  };
  const { ia, avisos, documentos, transito } = pasos;

  if (ia && ia.presupuesto.restantes > 0) {
    await intentar("ia", async () => {
      resultado.ia = await enriquecerDocumentosConIa(tenantId, ordenId, ia);
    });
  }
  if (avisos) {
    await intentar("avisos", () => leerAvisosDeCorreos(tenantId, ordenId, avisos.textos, avisos));
  }
  if (documentos) {
    await intentar("reconocer", () => reconocerDocumentosGuardados(tenantId, ordenId));
  }
  if (transito) {
    await intentar("aduana", () => conciliarAduana(tenantId, ordenId));
  }
  // Va al final: usa las lecturas ya guardadas y la fecha de levante vigente.
  if (documentos) {
    await intentar("hito", () => registrarHitoTransitoDesdeIa(tenantId, ordenId));
  }
  return resultado;
}

const unicos = (xs: Array<string | null>) => [...new Set(xs.filter((x): x is string => !!x))];

/**
 * Buscador de Gmail que además conserva el texto de los correos y los datos de la orden,
 * para leer después sus novedades. Los textos no se guardan.
 */
export function capturarCorreos(limites?: Partial<LimitesBusqueda>) {
  let textos: TextoCorreo[] = [];
  let contexto: ContextoCorreo | undefined;
  return {
    buscarEnGmail: async (buzon: string, orden: OrdenParaBusqueda, lotes: LoteParaBusqueda[]) => {
      const hallado = await buscarHallazgosEnGmail(buzon, orden, lotes, { limites });
      textos = hallado?.textos ?? [];
      contexto = {
        proveedor: orden.proveedorExtranjero,
        pedidos: orden.referencias?.pedidos,
        bls: unicos([...(orden.referencias?.bls ?? []), ...lotes.map((l) => l.blAwb)]),
        contenedores: unicos([
          ...(orden.referencias?.contenedores ?? []),
          ...lotes.map((l) => l.contenedor),
        ]),
      };
      return hallado;
    },
    leidos: () => ({ textos, contexto }),
  };
}
