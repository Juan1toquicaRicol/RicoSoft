// Import directo a lib/pdf-parse.js (no al índice del paquete) por el mismo
// motivo documentado en document-extraction/pdf-text.ts: el index.js de
// pdf-parse@1 trae un bloque de "modo debug" que falla bajo Vitest.
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import "../document-extraction/pdf-sin-avisos";

/**
 * Un fragmento de texto del PDF con su POSICIÓN. A diferencia de
 * `extraerTextoPdf` (que une cada línea con espacios y descarta las
 * coordenadas), aquí se conservan x/y/ancho: sin ellos no se puede saber en qué
 * columna (débito, crédito, saldo) cae cada importe de un extracto.
 */
export interface ItemTexto {
  /** Borde izquierdo (unidades PDF). */
  x: number;
  /** Línea base vertical; crece hacia ARRIBA en la página. */
  y: number;
  ancho: number;
  texto: string;
}

export interface PaginaItems {
  pagina: number;
  items: ItemTexto[];
}

/**
 * Extrae los fragmentos de texto de un PDF nativo (con capa de texto). Un PDF
 * escaneado devuelve páginas sin items (V1 no tiene OCR: el llamador lo informa).
 * Lanza si el PDF está dañado o protegido con contraseña.
 */
export async function extraerItemsPdf(buffer: Buffer): Promise<PaginaItems[]> {
  const paginas: PaginaItems[] = [];
  // pdf.js lee `data.buffer` ignorando `byteOffset`: se copia a un Uint8Array
  // propio (mismo motivo que en pdf-text.ts).
  await pdfParse(new Uint8Array(buffer) as unknown as Buffer, {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    pagerender: async (pageData: any) => {
      const contenido = await pageData.getTextContent();
      const items: ItemTexto[] = [];
      for (const it of contenido.items as {
        str: string;
        transform?: number[];
        width?: number;
      }[]) {
        const texto = it.str?.trim();
        if (!texto) continue;
        items.push({
          x: it.transform?.[4] ?? 0,
          y: it.transform?.[5] ?? 0,
          ancho: it.width ?? 0,
          texto,
        });
      }
      paginas.push({ pagina: paginas.length + 1, items });
      return "";
    },
  });
  return paginas;
}
