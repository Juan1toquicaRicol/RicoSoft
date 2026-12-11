import { deflateRawSync } from "node:zlib";

/**
 * Generador mínimo de archivos .xlsx (un ZIP de XML), sin dependencias externas.
 * Solo cubre lo que usan los reportes: varias hojas, anchos de columna, estilos
 * fijos, encabezado inmovilizado y autofiltro. Los textos se escriben como
 * cadenas en línea, así que Excel nunca los interpreta como fórmulas.
 */

export type Estilo =
  | "titulo"
  | "encabezado"
  | "texto"
  | "numero"
  | "fecha"
  | "hora"
  | "duracion"
  | "textoDeuda"
  | "duracionDeuda"
  | "textoRevisar"
  | "totalTexto"
  | "totalNumero"
  | "totalDuracion";

export type Celda = { valor: string | number | null; estilo?: Estilo } | null;

export interface Hoja {
  nombre: string;
  /** Ancho de cada columna, en caracteres. */
  anchos: number[];
  filas: Celda[][];
  /** Número (desde 1) de la fila de encabezados: se inmoviliza y lleva autofiltro. */
  filaEncabezado?: number;
}

const ORDEN_ESTILOS: Estilo[] = [
  "titulo",
  "encabezado",
  "texto",
  "numero",
  "fecha",
  "hora",
  "duracion",
  "textoDeuda",
  "duracionDeuda",
  "textoRevisar",
  "totalTexto",
  "totalNumero",
  "totalDuracion",
];

// [numFmtId, fontId, fillId, borderId]
const FORMATOS: Record<Estilo, [number, number, number, number]> = {
  titulo: [0, 2, 0, 0],
  encabezado: [0, 3, 2, 1],
  texto: [0, 0, 0, 1],
  numero: [1, 0, 0, 1],
  fecha: [164, 0, 0, 1],
  hora: [165, 0, 0, 1],
  duracion: [166, 0, 0, 1],
  textoDeuda: [0, 4, 3, 1],
  duracionDeuda: [166, 4, 3, 1],
  textoRevisar: [0, 0, 4, 1],
  totalTexto: [0, 1, 5, 1],
  totalNumero: [1, 1, 5, 1],
  totalDuracion: [166, 1, 5, 1],
};

const relleno = (rgb: string) =>
  `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;

const BORDE = ["left", "right", "top", "bottom"]
  .map((lado) => `<${lado} style="thin"><color rgb="FFD0D5DD"/></${lado}>`)
  .join("");

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

function estilosXml(): string {
  const xfs = ORDEN_ESTILOS.map((nombre) => {
    const [num, font, fill, border] = FORMATOS[nombre];
    return `<xf numFmtId="${num}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>`;
  });
  const fuente = (extra: string, tam = 10) =>
    `<font>${extra}<sz val="${tam}"/><name val="Calibri"/></font>`;
  return (
    `${XML}<styleSheet xmlns="${NS}">` +
    `<numFmts count="3"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="hh:mm"/><numFmt numFmtId="166" formatCode="[h]:mm"/></numFmts>` +
    `<fonts count="5">${fuente("")}${fuente("<b/>")}${fuente("<b/>", 14)}${fuente('<b/><color rgb="FFFFFFFF"/>')}${fuente('<b/><color rgb="FF9B1C1C"/>')}</fonts>` +
    `<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${relleno("FF111827")}${relleno("FFFDE2E2")}${relleno("FFFEF3C7")}${relleno("FFE5E7EB")}</fills>` +
    `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${BORDE}<diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="${xfs.length + 1}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${xfs.join("")}</cellXfs>` +
    `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
    `</styleSheet>`
  );
}

function escapar(texto: string): string {
  return (
    texto
      // Caracteres de control que XML 1.0 no admite.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
  );
}

export function nombreColumna(indice: number): string {
  let n = indice + 1;
  let nombre = "";
  while (n > 0) {
    const resto = (n - 1) % 26;
    nombre = String.fromCharCode(65 + resto) + nombre;
    n = Math.floor((n - 1) / 26);
  }
  return nombre;
}

function celdaXml(celda: Celda, referencia: string): string {
  if (!celda) return "";
  const s = celda.estilo ? ORDEN_ESTILOS.indexOf(celda.estilo) + 1 : 0;
  if (celda.valor === null || celda.valor === "") return `<c r="${referencia}" s="${s}"/>`;
  if (typeof celda.valor === "number") {
    return `<c r="${referencia}" s="${s}"><v>${celda.valor}</v></c>`;
  }
  return `<c r="${referencia}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${escapar(celda.valor)}</t></is></c>`;
}

function hojaXml(hoja: Hoja): string {
  const filas = hoja.filas
    .map((fila, i) => {
      const celdas = fila.map((c, j) => celdaXml(c, `${nombreColumna(j)}${i + 1}`)).join("");
      return `<row r="${i + 1}">${celdas}</row>`;
    })
    .join("");
  const columnas = hoja.anchos
    .map((ancho, i) => `<col min="${i + 1}" max="${i + 1}" width="${ancho}" customWidth="1"/>`)
    .join("");
  const enc = hoja.filaEncabezado;
  const vista = enc
    ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${enc}" topLeftCell="A${enc + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    : "";
  const filtro =
    enc && hoja.filas.length > enc
      ? `<autoFilter ref="A${enc}:${nombreColumna(hoja.anchos.length - 1)}${hoja.filas.length}"/>`
      : "";
  return (
    `${XML}<worksheet xmlns="${NS}">${vista}<cols>${columnas}</cols><sheetData>${filas}</sheetData>${filtro}` +
    `<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>` +
    `<pageSetup orientation="landscape" fitToHeight="0"/></worksheet>`
  );
}

const TABLA_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(datos: Buffer): number {
  let c = 0xffffffff;
  for (const byte of datos) c = TABLA_CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(archivos: { ruta: string; contenido: string }[]): Buffer {
  const locales: Buffer[] = [];
  const centrales: Buffer[] = [];
  let desplazamiento = 0;
  for (const archivo of archivos) {
    const nombre = Buffer.from(archivo.ruta, "utf8");
    const datos = Buffer.from(archivo.contenido, "utf8");
    const comprimido = deflateRawSync(datos);
    // Campos comunes: versión, flags, método deflate, hora, fecha (1980-01-01), crc, tamaños.
    const comun = Buffer.alloc(26);
    comun.writeUInt16LE(20, 0);
    comun.writeUInt16LE(0, 2);
    comun.writeUInt16LE(8, 4);
    comun.writeUInt16LE(0, 6);
    comun.writeUInt16LE(0x21, 8);
    comun.writeUInt32LE(crc32(datos), 10);
    comun.writeUInt32LE(comprimido.length, 14);
    comun.writeUInt32LE(datos.length, 18);
    comun.writeUInt16LE(nombre.length, 22);
    comun.writeUInt16LE(0, 24);

    const firmaLocal = Buffer.alloc(4);
    firmaLocal.writeUInt32LE(0x04034b50);
    const local = Buffer.concat([firmaLocal, comun, nombre, comprimido]);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    comun.copy(central, 6);
    central.writeUInt32LE(desplazamiento, 42);
    centrales.push(Buffer.concat([central, nombre]));

    locales.push(local);
    desplazamiento += local.length;
  }
  const directorio = Buffer.concat(centrales);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(archivos.length, 8);
  fin.writeUInt16LE(archivos.length, 10);
  fin.writeUInt32LE(directorio.length, 12);
  fin.writeUInt32LE(desplazamiento, 16);
  return Buffer.concat([...locales, directorio, fin]);
}

export function crearXlsx(hojas: Hoja[]): Buffer {
  const tipo = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const indices = hojas.map((_, i) => i + 1);
  return zip([
    {
      ruta: "[Content_Types].xml",
      contenido:
        `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="${tipo}.sheet.main+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="${tipo}.styles+xml"/>` +
        indices
          .map(
            (i) =>
              `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="${tipo}.worksheet+xml"/>`,
          )
          .join("") +
        `</Types>`,
    },
    {
      ruta: "_rels/.rels",
      contenido: `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      ruta: "xl/workbook.xml",
      contenido:
        `${XML}<workbook xmlns="${NS}" xmlns:r="${NS_REL}"><sheets>` +
        hojas
          .map(
            (h, i) =>
              `<sheet name="${escapar(h.nombre.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
          )
          .join("") +
        `</sheets></workbook>`,
    },
    {
      ruta: "xl/_rels/workbook.xml.rels",
      contenido:
        `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        indices
          .map(
            (i) =>
              `<Relationship Id="rId${i}" Type="${NS_REL}/worksheet" Target="worksheets/sheet${i}.xml"/>`,
          )
          .join("") +
        `<Relationship Id="rId${hojas.length + 1}" Type="${NS_REL}/styles" Target="styles.xml"/></Relationships>`,
    },
    { ruta: "xl/styles.xml", contenido: estilosXml() },
    ...hojas.map((h, i) => ({ ruta: `xl/worksheets/sheet${i + 1}.xml`, contenido: hojaXml(h) })),
  ]);
}
