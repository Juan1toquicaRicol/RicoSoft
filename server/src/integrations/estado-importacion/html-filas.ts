/**
 * Extrae filas de tabla de un HTML como texto plano. Sin dependencias: es un
 * parser deliberadamente simple (tr/td/th, etiquetas eliminadas, entidades
 * básicas decodificadas). No interpreta JavaScript ni páginas renderizadas
 * en cliente: si una página no trae su tabla en el HTML inicial, la fuente
 * devolverá cero filas (no es un error de seguridad, es una limitación).
 */

const MAX_FILAS = 200;

const ENTIDADES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
};

function decodificar(texto: string): string {
  return texto
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (entidad) => {
      const nombrada = ENTIDADES[entidad.toLowerCase()];
      if (nombrada !== undefined) return nombrada;
      const numerica = /^&#(x?)([0-9a-f]+);$/i.exec(entidad);
      if (numerica) {
        const codigo = parseInt(numerica[2], numerica[1] ? 16 : 10);
        if (codigo > 0 && codigo <= 0x10ffff) return String.fromCodePoint(codigo);
      }
      return entidad;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Filas con datos (al menos una <td>, sin contar encabezados); cada fila es la
 * lista de celdas como texto. Respeta tablas anidadas y etiquetas de cierre omitidas.
 */
export function extraerFilasTabla(html: string): string[][] {
  const limpio = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");

  type Marco =
    | { tipo: "table" }
    | { tipo: "tr"; celdas: string[]; tieneDatos: boolean; anidada: boolean }
    | { tipo: "cell"; esTd: boolean; inicio: number };

  const pila: Marco[] = [];
  const filas: string[][] = [];

  const filaActual = () => {
    for (let i = pila.length - 1; i >= 0; i--) {
      const marco = pila[i];
      if (marco.tipo === "tr") return marco;
    }
    return null;
  };
  const cerrarCelda = (fin: number) => {
    const marco = pila[pila.length - 1];
    if (marco?.tipo !== "cell") return;
    pila.pop();
    const fila = filaActual();
    if (!fila) return;
    if (marco.esTd) fila.tieneDatos = true;
    const texto = decodificar(limpio.slice(marco.inicio, fin).replace(/<[^>]*>/g, " "));
    if (texto) fila.celdas.push(texto);
  };
  const cerrarFila = (fin: number) => {
    cerrarCelda(fin);
    const marco = pila[pila.length - 1];
    if (marco?.tipo !== "tr") return;
    pila.pop();
    // Una fila que contiene otra tabla es solo un contenedor: sus datos están
    // en las filas internas, que ya se emitieron por separado.
    if (!marco.anidada && marco.tieneDatos && marco.celdas.length > 0) filas.push(marco.celdas);
  };

  for (const m of limpio.matchAll(/<(\/?)(table|tr|td|th)\b[^>]*>/gi)) {
    if (filas.length >= MAX_FILAS) break;
    const cierra = m[1] === "/";
    const etiqueta = m[2].toLowerCase();
    const inicio = m.index ?? 0;
    const fin = inicio + m[0].length;
    if (etiqueta === "table") {
      if (cierra) {
        while (pila.length > 0 && pila[pila.length - 1].tipo !== "table") {
          if (pila[pila.length - 1].tipo === "cell") cerrarCelda(inicio);
          else cerrarFila(inicio);
        }
        pila.pop();
      } else {
        const fila = filaActual();
        if (fila) fila.anidada = true;
        pila.push({ tipo: "table" });
      }
    } else if (etiqueta === "tr") {
      if (cierra) cerrarFila(inicio);
      else {
        cerrarFila(inicio); // </tr> omitido de la fila anterior
        pila.push({ tipo: "tr", celdas: [], tieneDatos: false, anidada: false });
      }
    } else if (cierra) {
      cerrarCelda(inicio);
    } else {
      cerrarCelda(inicio); // </td> omitido de la celda anterior
      pila.push({ tipo: "cell", esTd: etiqueta === "td", inicio: fin });
    }
  }
  return filas.slice(0, MAX_FILAS);
}

/** Primera fecha reconocible (dd/mm/yyyy o yyyy-mm-dd) como yyyy-mm-dd, o null. */
export function fechaEnTexto(texto: string): string | null {
  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(texto);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const latina = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec(texto);
  if (latina) {
    const [, d, m, a] = latina;
    const dia = Number(d);
    const mes = Number(m);
    if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
    return `${a}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
  }
  return null;
}
