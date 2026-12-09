import { inflateRawSync } from "node:zlib";

/**
 * Lector mínimo de .xlsx (solo lectura de la primera hoja) sin dependencias:
 * un XLSX es un ZIP con XML. Usa únicamente `zlib` de Node. Pensado para
 * reportes automáticos pequeños; con topes duros para no inflar memoria
 * con archivos hostiles (zip bombs).
 */

const MAX_ENTRADAS = 200;
const MAX_BYTES_DESCOMPRIMIDOS = 10_000_000;

export class XlsxInvalidoError extends Error {}

interface EntradaZip {
  nombre: string;
  metodo: number;
  tamComprimido: number;
  tamReal: number;
  offsetLocal: number;
}

function leerEntradas(buf: Buffer): EntradaZip[] {
  // Registro "End of central directory" (firma 0x06054b50), se busca desde el final.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65_535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new XlsxInvalidoError("El archivo no es un XLSX válido.");
  const total = buf.readUInt16LE(eocd + 10);
  if (total > MAX_ENTRADAS) throw new XlsxInvalidoError("El XLSX tiene demasiadas entradas.");
  let pos = buf.readUInt32LE(eocd + 16);
  const entradas: EntradaZip[] = [];
  for (let i = 0; i < total; i++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50)
      throw new XlsxInvalidoError("El XLSX está dañado.");
    const largoNombre = buf.readUInt16LE(pos + 28);
    const largoExtra = buf.readUInt16LE(pos + 30);
    const largoComentario = buf.readUInt16LE(pos + 32);
    entradas.push({
      metodo: buf.readUInt16LE(pos + 10),
      tamComprimido: buf.readUInt32LE(pos + 20),
      tamReal: buf.readUInt32LE(pos + 24),
      offsetLocal: buf.readUInt32LE(pos + 42),
      nombre: buf.toString("utf8", pos + 46, pos + 46 + largoNombre),
    });
    pos += 46 + largoNombre + largoExtra + largoComentario;
  }
  return entradas;
}

function extraer(buf: Buffer, e: EntradaZip): string {
  if (e.tamReal > MAX_BYTES_DESCOMPRIMIDOS)
    throw new XlsxInvalidoError("El XLSX es demasiado grande.");
  const o = e.offsetLocal;
  if (o + 30 > buf.length || buf.readUInt32LE(o) !== 0x04034b50)
    throw new XlsxInvalidoError("El XLSX está dañado.");
  const inicio = o + 30 + buf.readUInt16LE(o + 26) + buf.readUInt16LE(o + 28);
  const datos = buf.subarray(inicio, inicio + e.tamComprimido);
  if (e.metodo === 0) return datos.toString("utf8");
  if (e.metodo !== 8) throw new XlsxInvalidoError("Compresión de XLSX no soportada.");
  return inflateRawSync(datos, { maxOutputLength: MAX_BYTES_DESCOMPRIMIDOS }).toString("utf8");
}

const desescapar = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, "&");

const textoDe = (xml: string) =>
  desescapar(
    [...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)]
      .map((m) => m[1])
      .join(""),
  );

function columnaAIndice(ref: string): number {
  const letras = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  let n = 0;
  for (const c of letras) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

/** Devuelve las filas de la primera hoja como matriz de strings (celdas vacías = ""). */
export function leerPrimeraHojaXlsx(buf: Buffer): string[][] {
  const entradas = leerEntradas(buf);
  const porNombre = new Map(entradas.map((e) => [e.nombre, e]));
  const hoja =
    porNombre.get("xl/worksheets/sheet1.xml") ??
    entradas.find((e) => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.nombre));
  if (!hoja) throw new XlsxInvalidoError("El XLSX no contiene hojas.");

  const compartidas: string[] = [];
  const ss = porNombre.get("xl/sharedStrings.xml");
  if (ss) {
    for (const m of extraer(buf, ss).matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g))
      compartidas.push(textoDe(m[1]));
  }

  const filas: string[][] = [];
  for (const fila of extraer(buf, hoja).matchAll(
    /<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g,
  )) {
    const celdas: string[] = [];
    for (const c of fila[1].matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const atributos = c[1];
      const cuerpo = c[2] ?? "";
      const ref = /\br="([A-Z]+\d+)"/.exec(atributos)?.[1] ?? "";
      const tipo = /\bt="(\w+)"/.exec(atributos)?.[1];
      let valor = "";
      if (tipo === "inlineStr") valor = textoDe(cuerpo);
      else {
        const v = /<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/.exec(cuerpo)?.[1] ?? "";
        valor = tipo === "s" ? (compartidas[Number(v)] ?? "") : desescapar(v);
      }
      celdas[columnaAIndice(ref)] = valor;
    }
    filas.push(Array.from(celdas, (v) => v ?? ""));
  }
  return filas;
}

/** Número de serie de Excel (1900) → fecha ISO `YYYY-MM-DD`, o null si no es una fecha plausible. */
export function serieExcelAFecha(valor: string): string | null {
  const n = Number(valor);
  if (!Number.isFinite(n) || n < 20_000 || n > 80_000) return null;
  const ms = Date.UTC(1899, 11, 30) + Math.floor(n) * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}
