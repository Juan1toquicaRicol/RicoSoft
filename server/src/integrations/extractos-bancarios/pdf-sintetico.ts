/**
 * Genera un PDF mínimo con texto posicionado, SOLO para pruebas. No hay extractos
 * bancarios reales en el repositorio: esto permite probar la extracción de
 * posiciones con un PDF de verdad (parseado por pdf.js) en vez de solo con
 * fragmentos simulados. No es un extracto de ningún banco.
 */
export interface TextoPosicionado {
  x: number;
  y: number;
  texto: string;
}

/** Anchos Helvetica (por mil de em) de los caracteres que aparecen en importes. */
const ANCHO_HELVETICA: Record<string, number> = {
  ",": 278,
  ".": 278,
  " ": 278,
  "-": 333,
  "(": 333,
  ")": 333,
  $: 556,
  C: 722,
  R: 722,
  D: 722,
  B: 667,
};

/** Ancho aproximado (unidades PDF) de un texto en Helvetica; los dígitos miden 556. */
export function anchoAproximado(texto: string, tamano = 10): number {
  let milesimas = 0;
  for (const c of texto) milesimas += ANCHO_HELVETICA[c] ?? 556;
  return (milesimas / 1000) * tamano;
}

const escapar = (t: string) => t.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

export function crearPdfSintetico(paginas: TextoPosicionado[][]): Buffer {
  const objetos: string[] = [];
  const nPaginas = paginas.length;
  const kids = paginas.map((_, i) => `${4 + i * 2} 0 R`).join(" ");
  objetos[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objetos[2] = `<< /Type /Pages /Kids [${kids}] /Count ${nPaginas} >>`;
  objetos[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  paginas.forEach((items, i) => {
    const idPagina = 4 + i * 2;
    const idContenido = idPagina + 1;
    const contenido = items
      .map((it) => `BT /F1 10 Tf ${it.x} ${it.y} Td (${escapar(it.texto)}) Tj ET`)
      .join("\n");
    objetos[idPagina] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${idContenido} 0 R >>`;
    objetos[idContenido] =
      `<< /Length ${Buffer.byteLength(contenido, "latin1")} >>\nstream\n${contenido}\nendstream`;
  });

  const partes: Buffer[] = [Buffer.from("%PDF-1.4\n", "latin1")];
  const offsets: number[] = [];
  let posicion = partes[0].length;
  for (let id = 1; id < objetos.length; id += 1) {
    offsets[id] = posicion;
    const bloque = Buffer.from(`${id} 0 obj\n${objetos[id]}\nendobj\n`, "latin1");
    partes.push(bloque);
    posicion += bloque.length;
  }
  const inicioXref = posicion;
  let xref = `xref\n0 ${objetos.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objetos.length; id += 1) {
    xref += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objetos.length} /Root 1 0 R >>\nstartxref\n${inicioXref}\n%%EOF\n`;
  partes.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(partes);
}
