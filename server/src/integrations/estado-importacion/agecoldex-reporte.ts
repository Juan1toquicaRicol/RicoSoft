import { leerPrimeraHojaXlsx, serieExcelAFecha } from "./xlsx-minimo";

/**
 * Reporte automático "Estado de DOrden" que Agecoldex (agencia de aduanas) envía
 * por correo como XLSX. Columnas observadas en un correo real: ETAPA,
 * ADUANA_DESADUANAMIENTO, DORET, NUM_DOCTRANS (BL), PEDIDO, PROVEEDOR, ETA,
 * FECHA_ETD, ULTIMAS_ACTIVIDADES, OBS_ANALISIS. Se lee por NOMBRE de columna,
 * nunca por posición.
 */
export interface FilaAgecoldex {
  etapa: string;
  aduana: string;
  doret: string;
  blAwb: string;
  pedido: string;
  proveedor: string;
  eta: string | null;
  etd: string | null;
  actividades: string[];
  observaciones: string;
}

export const normalizarClave = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");

export function parsearReporteAgecoldex(xlsx: Buffer): FilaAgecoldex[] {
  const [cabecera, ...datos] = leerPrimeraHojaXlsx(xlsx);
  if (!cabecera) return [];
  const idx = new Map(cabecera.map((c, i) => [normalizarClave(c), i]));
  // Sin NUM_DOCTRANS no hay cómo cruzar de forma segura: formato no reconocido.
  if (!idx.has("NUMDOCTRANS") || !idx.has("ETAPA")) return [];
  const col = (fila: string[], nombre: string) => (fila[idx.get(nombre) ?? -1] ?? "").trim();
  return datos
    .map((fila) => ({
      etapa: col(fila, "ETAPA"),
      aduana: col(fila, "ADUANADESADUANAMIENTO"),
      doret: col(fila, "DORET"),
      blAwb: col(fila, "NUMDOCTRANS"),
      pedido: col(fila, "PEDIDO"),
      proveedor: col(fila, "PROVEEDOR"),
      eta: serieExcelAFecha(col(fila, "ETA")),
      etd: serieExcelAFecha(col(fila, "FECHAETD")),
      actividades: col(fila, "ULTIMASACTIVIDADES")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
      observaciones: col(fila, "OBSANALISIS"),
    }))
    .filter((f) => f.blAwb);
}

/** Fila cuyo BL coincide EXACTAMENTE (normalizado) con el del embarque. */
export function filaPorBl(filas: FilaAgecoldex[], bl: string): FilaAgecoldex | null {
  const clave = normalizarClave(bl);
  if (clave.length < 5) return null;
  return filas.find((f) => normalizarClave(f.blAwb) === clave) ?? null;
}

/** Filas del mismo proveedor (≥2 palabras significativas en común) que NO cruzaron por BL: solo para revisión. */
export function filasPorProveedor(
  filas: FilaAgecoldex[],
  proveedor: string,
  blsConocidos: string[],
): FilaAgecoldex[] {
  const palabras = (s: string) =>
    new Set(
      s
        .toUpperCase()
        .split(/[^A-Z0-9]+/)
        .filter((p) => p.length >= 4 && !["LTD", "LLC", "INC", "CORP", "CO"].includes(p)),
    );
  const objetivo = palabras(proveedor);
  if (objetivo.size === 0) return [];
  const conocidos = new Set(blsConocidos.map(normalizarClave));
  return filas.filter((f) => {
    if (conocidos.has(normalizarClave(f.blAwb))) return false;
    const comunes = [...palabras(f.proveedor)].filter((p) => objetivo.has(p));
    return comunes.length >= Math.min(2, objetivo.size);
  });
}

/** Eventos legibles de una fila (misma forma que los de las demás fuentes). */
export function eventosDeFila(fila: FilaAgecoldex): Array<{ fecha: string | null; texto: string }> {
  const eventos: Array<{ fecha: string | null; texto: string }> = [
    {
      fecha: null,
      texto: `Etapa Agecoldex: ${fila.etapa}${fila.aduana ? ` · ${fila.aduana}` : ""}`,
    },
  ];
  if (fila.eta) eventos.push({ fecha: fila.eta, texto: "ETA informada por Agecoldex" });
  if (fila.etd) eventos.push({ fecha: fila.etd, texto: "ETD informada por Agecoldex" });
  for (const act of fila.actividades) {
    const m = /^(.*?),?\s*(\d{2})\/(\d{2})\/(\d{4})\s+\d{1,2}:\d{2}\s*(?:am|pm)?$/i.exec(act);
    eventos.push({ fecha: m ? `${m[4]}-${m[3]}-${m[2]}` : null, texto: m ? m[1].trim() : act });
  }
  return eventos;
}
