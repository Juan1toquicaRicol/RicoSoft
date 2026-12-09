import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  eventosDeFila,
  filaPorBl,
  filasPorProveedor,
  parsearReporteAgecoldex,
} from "./agecoldex-reporte";
import { leerPrimeraHojaXlsx, serieExcelAFecha, XlsxInvalidoError } from "./xlsx-minimo";

function zip(archivos: Record<string, string>): Buffer {
  const locales: Buffer[] = [];
  const centrales: Buffer[] = [];
  let offset = 0;
  for (const [nombre, texto] of Object.entries(archivos)) {
    const datos = Buffer.from(texto, "utf8");
    const comp = deflateRawSync(datos);
    const n = Buffer.from(nombre);
    const loc = Buffer.alloc(30);
    loc.writeUInt32LE(0x04034b50, 0);
    loc.writeUInt16LE(8, 8);
    loc.writeUInt32LE(comp.length, 18);
    loc.writeUInt32LE(datos.length, 22);
    loc.writeUInt16LE(n.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(8, 10);
    cen.writeUInt32LE(comp.length, 20);
    cen.writeUInt32LE(datos.length, 24);
    cen.writeUInt16LE(n.length, 28);
    cen.writeUInt32LE(offset, 42);
    locales.push(loc, n, comp);
    centrales.push(cen, n);
    offset += 30 + n.length + comp.length;
  }
  const cd = Buffer.concat(centrales);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(archivos).length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locales, cd, eocd]);
}

const cabeceras = [
  "ETAPA",
  "ADUANA_DESADUANAMIENTO",
  "DORET",
  "NUM_DOCTRANS",
  "PEDIDO",
  "PROVEEDOR",
  "ETA",
  "FECHA_ETD",
  "ULTIMAS_ACTIVIDADES",
  "OBS_ANALISIS",
];
function xlsx(filas: string[][]): Buffer {
  const compartidas: string[] = [];
  const idx = (t: string) => {
    const i = compartidas.indexOf(t);
    if (i >= 0) return i;
    compartidas.push(t);
    return compartidas.length - 1;
  };
  const letra = (i: number) => String.fromCharCode(65 + i);
  const hoja = [cabeceras, ...filas]
    .map(
      (f, r) =>
        `<row r="${r + 1}">${f
          .map((v, c) => (v === "" ? "" : `<c r="${letra(c)}${r + 1}" t="s"><v>${idx(v)}</v></c>`))
          .join("")}</row>`,
    )
    .join("");
  const ss = compartidas
    .map((t) => `<si><t>${t.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</t></si>`)
    .join("");
  return zip({
    "xl/sharedStrings.xml": `<sst>${ss}</sst>`,
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${hoja}</sheetData></worksheet>`,
  });
}

const fila = (o: Partial<Record<string, string>> = {}) => [
  o.etapa ?? "1. Sin LLegar",
  "BUENAVENTURA",
  "02339270-1",
  o.bl ?? "ONEYNKGG25383800",
  "IMP 1646-1",
  o.proveedor ?? "Tricon Dry Chemicals, LLC",
  o.eta ?? "46364.49",
  "",
  o.act ??
    "COMENTARIO DE SEGUIMIENTO, CLIENTE ENVIA FACTURA MANEJO, 04/12/2026 04:30 pm\nLLEGADA, MOTONAVE & CO 27/11/2026, 27/11/2026 08:37 am",
  "",
];

describe("xlsx-minimo", () => {
  it("lee la primera hoja con cadenas compartidas y celdas vacías", () => {
    const filas = leerPrimeraHojaXlsx(xlsx([fila()]));
    expect(filas[0][3]).toBe("NUM_DOCTRANS");
    expect(filas[1][3]).toBe("ONEYNKGG25383800");
    expect(filas[1][7]).toBe(""); // FECHA_ETD vacía
  });
  it("lee XLSX con prefijo de namespace (x:row, x:c), como el reporte real", () => {
    const x = (t: string) => t;
    const buf = zip({
      "xl/sharedStrings.xml": `<x:sst><x:si><x:t>ETAPA</x:t></x:si><x:si><x:t>NUM_DOCTRANS</x:t></x:si><x:si><x:t>1. Sin LLegar</x:t></x:si><x:si><x:t>ABC12345</x:t></x:si></x:sst>`,
      "xl/worksheets/sheet1.xml": x(
        `<x:worksheet><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1" t="s"><x:v>1</x:v></x:c></x:row><x:row r="2"><x:c r="A2" t="s"><x:v>2</x:v></x:c><x:c r="B2" t="s"><x:v>3</x:v></x:c></x:row></x:sheetData></x:worksheet>`,
      ),
    });
    expect(leerPrimeraHojaXlsx(buf)).toEqual([
      ["ETAPA", "NUM_DOCTRANS"],
      ["1. Sin LLegar", "ABC12345"],
    ]);
    expect(parsearReporteAgecoldex(buf)[0].blAwb).toBe("ABC12345");
  });
  it("rechaza archivos que no son XLSX", () => {
    expect(() => leerPrimeraHojaXlsx(Buffer.from("no es un zip"))).toThrow(XlsxInvalidoError);
  });
  it("convierte series de Excel a fecha y descarta valores no fecha", () => {
    expect(serieExcelAFecha("46364.49")).toBe("2026-12-08");
    expect(serieExcelAFecha("12")).toBeNull();
    expect(serieExcelAFecha("abc")).toBeNull();
  });
});

describe("reporte Agecoldex", () => {
  const filas = parsearReporteAgecoldex(
    xlsx([
      fila(),
      fila({ bl: "MEDUAJC52247", proveedor: "BAMBERGER ANGO POLYMERS INTERNATIONAL" }),
    ]),
  );
  it("parsea por nombre de columna", () => {
    expect(filas).toHaveLength(2);
    expect(filas[0]).toMatchObject({
      etapa: "1. Sin LLegar",
      blAwb: "ONEYNKGG25383800",
      eta: "2026-12-08",
    });
    expect(filas[0].actividades).toHaveLength(2);
  });
  it("formato sin NUM_DOCTRANS no se interpreta", () => {
    expect(
      parsearReporteAgecoldex(
        zip({
          "xl/worksheets/sheet1.xml":
            '<worksheet><sheetData><row><c r="A1" t="inlineStr"><is><t>X</t></is></c></row></sheetData></worksheet>',
        }),
      ),
    ).toEqual([]);
  });
  it("cruza por BL exacto (normalizado) y no por aproximación", () => {
    expect(filaPorBl(filas, "oney-nkgg 25383800")?.pedido).toBe("IMP 1646-1");
    expect(filaPorBl(filas, "ONEYNKGG2538")).toBeNull();
    expect(filaPorBl(filas, "")).toBeNull();
  });
  it("propone por proveedor solo filas sin BL conocido", () => {
    expect(filasPorProveedor(filas, "TRICON DRY CHEMICALS LLC", [])).toHaveLength(1);
    expect(filasPorProveedor(filas, "TRICON DRY CHEMICALS LLC", ["ONEYNKGG25383800"])).toHaveLength(
      0,
    );
    expect(filasPorProveedor(filas, "Otro Proveedor SA", [])).toHaveLength(0);
  });
  it("arma eventos con fecha de la bitácora", () => {
    const ev = eventosDeFila(filas[0]);
    expect(ev[0].texto).toContain("Etapa Agecoldex: 1. Sin LLegar");
    expect(ev.some((e) => e.fecha === "2026-12-04")).toBe(true);
  });
});
