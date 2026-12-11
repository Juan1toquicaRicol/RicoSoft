/**
 * Motor de archivos planos de longitud fija para la importación de Siesa UnoEE.
 * Funciones puras: no leen Siesa ni la base de datos, y RicoSoft nunca importa
 * el archivo; lo carga una persona en Siesa.
 */

export type TipoCampo = "numerico" | "alfa" | "moneda" | "fecha";

export interface Campo {
  /** Nombre exacto de la columna en la plantilla de Siesa. */
  nombre: string;
  /** Posición inicial, contando desde 1 (como en la plantilla). */
  inicio: number;
  tamano: number;
  tipo: TipoCampo;
  obligatorio: boolean;
  /** Valor que no depende de los datos del usuario. */
  fijo?: string | number;
}

export interface Layout {
  descripcion: string;
  longitud: number;
  campos: readonly Campo[];
}

export type Valores = Record<string, string | number | null | undefined>;

export class ErrorPlano extends Error {}

export const LARGO_MONEDA = 21;

/** Signo + 15 enteros + punto + 4 decimales: `+000000000000000.0000`. */
export function fmtMoneda(valor: number): string {
  if (!Number.isFinite(valor)) throw new ErrorPlano("El valor monetario no es un número.");
  const [enteros, decimales] = Math.abs(valor).toFixed(4).split(".");
  if (enteros.length > 15) throw new ErrorPlano("El valor monetario supera 15 dígitos enteros.");
  const esCero = /^0+$/.test(enteros + decimales);
  return `${valor < 0 && !esCero ? "-" : "+"}${enteros.padStart(15, "0")}.${decimales}`;
}

/** Solo dígitos, con ceros a la izquierda. Nunca recorta: un número cortado sería otro número. */
export function fmtNumerico(valor: string | number, tamano: number): string {
  const texto = String(valor).trim();
  if (!/^\d*$/.test(texto)) {
    throw new ErrorPlano(`"${texto}" debe contener solo dígitos.`);
  }
  if (texto.length > tamano) {
    throw new ErrorPlano(`"${texto}" tiene más de ${tamano} dígitos.`);
  }
  return texto.padStart(tamano, "0");
}

/**
 * Texto sin tildes ni caracteres de control (un carácter = un byte, para no
 * correr las columnas), con espacios a la derecha y recortado si excede.
 */
export function fmtAlfa(valor: string, tamano: number): string {
  const limpio = valor
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .replace(/[^\x20-\x7e]/g, "")
    .trim();
  return limpio.slice(0, tamano).padEnd(tamano, " ");
}

/** AAAAMMDD a partir de AAAA-MM-DD o AAAAMMDD, rechazando fechas que no existen. */
export function fmtFecha(valor: string): string {
  const m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(valor.trim());
  if (m) {
    const iso = `${m[1]}-${m[2]}-${m[3]}`;
    const fecha = new Date(`${iso}T00:00:00Z`);
    if (!Number.isNaN(fecha.getTime()) && fecha.toISOString().startsWith(iso)) {
      return `${m[1]}${m[2]}${m[3]}`;
    }
  }
  throw new ErrorPlano(`"${valor}" no es una fecha válida.`);
}

function formatear(campo: Campo, valor: string | number): string {
  switch (campo.tipo) {
    case "moneda":
      if (campo.tamano !== LARGO_MONEDA) throw new ErrorPlano("Un campo de moneda mide 21.");
      return fmtMoneda(Number(valor));
    case "numerico":
      return fmtNumerico(valor, campo.tamano);
    case "fecha":
      return fmtFecha(String(valor));
    case "alfa":
      return fmtAlfa(String(valor), campo.tamano);
  }
}

/** Arma una línea y verifica que cada campo caiga en su posición y que el largo total cuadre. */
export function construirLinea(layout: Layout, valores: Valores): string {
  let linea = "";
  for (const campo of layout.campos) {
    const donde = `${layout.descripcion}, campo ${campo.nombre}`;
    if (campo.inicio !== linea.length + 1) {
      throw new ErrorPlano(`${donde}: debería empezar en la posición ${campo.inicio}.`);
    }
    const valor = campo.fijo ?? valores[campo.nombre];
    const vacio = valor === null || valor === undefined || String(valor).trim() === "";
    if (vacio) {
      if (campo.obligatorio) throw new ErrorPlano(`${donde}: es obligatorio.`);
      // Opcional sin dato: ceros si es numérico, espacios en los demás.
      linea += (campo.tipo === "numerico" ? "0" : " ").repeat(campo.tamano);
      continue;
    }
    let formateado: string;
    try {
      formateado = formatear(campo, valor);
    } catch (error) {
      throw new ErrorPlano(`${donde}: ${(error as Error).message}`);
    }
    if (campo.obligatorio && formateado.trim() === "") {
      throw new ErrorPlano(`${donde}: es obligatorio.`);
    }
    if (formateado.length !== campo.tamano) {
      throw new ErrorPlano(`${donde}: mide ${formateado.length} y debe medir ${campo.tamano}.`);
    }
    linea += formateado;
  }
  validarLongitud(layout, linea);
  return linea;
}

export function validarLongitud(layout: Layout, linea: string): void {
  if (linea.length !== layout.longitud) {
    throw new ErrorPlano(
      `${layout.descripcion}: la línea mide ${linea.length} caracteres y debe medir ${layout.longitud}.`,
    );
  }
}

export interface Registro {
  layout: Layout;
  valores: Valores;
}

export interface LineaGenerada {
  numero: number;
  descripcion: string;
  longitud: number;
  texto: string;
}

/**
 * Numera los registros (F_NUMERO_REG), arma las líneas y las une con CRLF, sin
 * BOM. Si cualquier línea no cumple, no se entrega ningún archivo.
 */
export function generarTxt(registros: Registro[]): {
  contenido: string;
  lineas: LineaGenerada[];
} {
  const lineas = registros.map(({ layout, valores }, i) => {
    const texto = construirLinea(layout, { ...valores, F_NUMERO_REG: i + 1 });
    return { numero: i + 1, descripcion: layout.descripcion, longitud: texto.length, texto };
  });
  return { contenido: lineas.map((l) => `${l.texto}\r\n`).join(""), lineas };
}
