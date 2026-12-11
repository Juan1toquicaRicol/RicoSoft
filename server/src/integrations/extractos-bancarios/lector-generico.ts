import type { ItemTexto, PaginaItems } from "./pdf-items";

/**
 * Lector GENÉRICO de extractos bancarios (función PURA sobre fragmentos de texto
 * con posición). NO conoce el formato de ningún banco: su diseño es no adivinar.
 *
 * Qué hace:
 *  1. Agrupa los fragmentos en líneas por posición vertical.
 *  2. Reconoce una fila de ENCABEZADOS (Fecha + Débito/Crédito/Valor...) y de ella
 *     deduce las columnas por su posición horizontal. Sin encabezado reconocido no
 *     se interpreta ninguna línea.
 *  3. Cada línea que empieza con una fecha completa es un movimiento; sus
 *     importes se asignan a la columna más cercana (la de saldo se ignora).
 *
 * Cuándo afirma que algo es un ABONO (la única forma de "ABONO_CIERTO"):
 *  - el importe cae en una columna cuyo encabezado es de CRÉDITO/ABONO, o
 *  - lleva la marca explícita "CR" (y no contradice su columna).
 * Débito: columna de DÉBITO/CARGO, marca "DB" o importe NEGATIVO en una columna
 * única de valor. Cualquier otro caso (p. ej. un importe positivo en una columna
 * única de "Valor" sin marca) es NO_CLASIFICABLE y una persona debe verificarlo.
 *
 * Excepción por banco (`positivoEsAbono`): en el extracto de Bancolombia los
 * egresos vienen con signo negativo, así que un importe positivo es un pago
 * recibido (verificado con un extracto real, 2026-12-11).
 *
 * Límite honesto: validado SOLO con extractos sintéticos. El comportamiento con
 * los formatos reales de cada banco NO ESTÁ VERIFICADO; por eso ante cualquier
 * ambigüedad prefiere NO_CLASIFICABLE o contar la línea como no interpretada.
 */

export type ClasificacionLectura = "ABONO_CIERTO" | "DEBITO" | "NO_CLASIFICABLE";

export interface MovimientoLeido {
  orden: number;
  pagina: number;
  fecha: Date;
  descripcion: string;
  /** Siempre positivo: el signo no se guarda. */
  valorAbs: number;
  clasificacion: ClasificacionLectura;
  /** Por qué se clasificó así, para mostrarlo a la persona. */
  motivo: string;
}

export interface ResultadoLectura {
  movimientos: MovimientoLeido[];
  /** Líneas con fecha que no se pudieron interpretar con seguridad. */
  lineasNoInterpretadas: number;
  /** Había texto en el PDF (si no, está escaneado: no hay OCR). */
  hayTexto: boolean;
  /** Se reconoció al menos una fila de encabezados de columnas. */
  encabezadosReconocidos: boolean;
}

// ---------------------------------------------------------------------------
// Importes
// ---------------------------------------------------------------------------

export interface MontoLeido {
  valor: number;
  negativo: boolean;
  /** Marca explícita al final del importe: CR (crédito) o DB (débito). */
  marca: "CR" | "DB" | null;
}

/**
 * Interpreta un importe como lo escribe un banco colombiano o anglosajón
 * (1.234.567,89 | 1,234,567.89 | 1234567.89 | (1.000) | -1.000 | 1.000,00 CR).
 * Devuelve null ante cualquier ambigüedad o formato inválido: nunca adivina.
 */
export function parsearMonto(textoOriginal: string): MontoLeido | null {
  let t = textoOriginal.trim();
  let marca: "CR" | "DB" | null = null;
  const conMarca = t.match(/^(.*?)\s*(CR|DB)$/i);
  if (conMarca) {
    t = conMarca[1].trim();
    marca = conMarca[2].toUpperCase() as "CR" | "DB";
  }

  let negativo = false;
  if (/^\(.*\)$/.test(t)) {
    negativo = true;
    t = t.slice(1, -1).trim();
  }
  if (t.startsWith("-")) {
    negativo = true;
    t = t.slice(1).trim();
  }
  if (t.endsWith("-")) {
    negativo = true;
    t = t.slice(0, -1).trim();
  }
  t = t.replace(/^\$\s*/, "");
  // Un espacio dentro del número ("12 34", "1 234") es ambiguo: no se funde en silencio.
  if (!/^\d[\d.,]*$/.test(t)) return null;

  const puntos = (t.match(/\./g) ?? []).length;
  const comas = (t.match(/,/g) ?? []).length;
  let enteros: string;
  let decimales = "";

  const dividir = (separadorDecimal: "." | ",") => {
    const i = t.lastIndexOf(separadorDecimal);
    return [t.slice(0, i), t.slice(i + 1)] as const;
  };
  const gruposValidos = (parte: string, sep: string) => {
    const grupos = parte.split(sep);
    return /^\d{1,3}$/.test(grupos[0]) && grupos.slice(1).every((g) => /^\d{3}$/.test(g));
  };

  if (puntos > 0 && comas > 0) {
    // Ambos: el último que aparece es el decimal.
    const decimalEsComa = t.lastIndexOf(",") > t.lastIndexOf(".");
    const [izq, der] = dividir(decimalEsComa ? "," : ".");
    if (!/^\d{1,2}$/.test(der)) return null;
    const separadorMiles = decimalEsComa ? "." : ",";
    if (izq.includes(decimalEsComa ? "," : ".")) return null;
    if (!gruposValidos(izq, separadorMiles)) return null;
    enteros = izq.split(separadorMiles).join("");
    decimales = der;
  } else if (puntos > 0 || comas > 0) {
    const sep = puntos > 0 ? "." : ",";
    const cantidad = puntos > 0 ? puntos : comas;
    if (cantidad > 1) {
      // Varias veces el mismo separador: solo puede ser de miles.
      if (!gruposValidos(t, sep)) return null;
      enteros = t.split(sep).join("");
    } else {
      const [izq, der] = dividir(sep);
      if (/^\d{3}$/.test(der) && /^\d{1,3}$/.test(izq)) {
        enteros = izq + der; // 1.234 → 1234 (miles)
      } else if (/^\d{1,2}$/.test(der) && /^\d+$/.test(izq)) {
        enteros = izq;
        decimales = der; // 1234,5 / 1234,56 (decimal)
      } else {
        return null;
      }
    }
  } else {
    enteros = t;
  }

  const valor = Number(`${enteros}${decimales ? "." + decimales : ""}`);
  if (!Number.isFinite(valor)) return null;
  return { valor, negativo, marca };
}

// ---------------------------------------------------------------------------
// Fechas
// ---------------------------------------------------------------------------

interface FechaCruda {
  /** yyyy-mm-dd explícito, o dd/mm vs mm/dd por decidir. */
  formato: "ymd" | "ab";
  a: number;
  b: number;
  y: number;
  /** Texto de la fecha (para quitarlo de la descripción). */
  texto: string;
}

function fechaAlInicio(texto: string): FechaCruda | null {
  let m = texto.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})(?!\d)/);
  if (m) return { formato: "ymd", y: Number(m[1]), a: Number(m[2]), b: Number(m[3]), texto: m[0] };
  m = texto.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})(?!\d)/);
  if (m) return { formato: "ab", a: Number(m[1]), b: Number(m[2]), y: Number(m[3]), texto: m[0] };
  return null;
}

function construirFecha(y: number, mes: number, dia: number): Date | null {
  if (y < 1990 || y > 2100 || mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  const f = new Date(Date.UTC(y, mes - 1, dia));
  return f.getUTCMonth() === mes - 1 && f.getUTCDate() === dia ? f : null;
}

// ---------------------------------------------------------------------------
// Encabezados y columnas
// ---------------------------------------------------------------------------

type TipoColumna = "fecha" | "descripcion" | "debito" | "credito" | "valor" | "saldo" | "ambigua";

interface Columna {
  tipo: TipoColumna;
  izquierda: number;
  derecha: number;
  centro: number;
}

const sinTildes = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

/**
 * Descripciones que por su texto son egresos ("PAGO A ..." y nómina). Solo se usa
 * cuando el importe no trae indicador de crédito/débito; nunca contradice una columna.
 */
export function esDescripcionDeEgreso(descripcion: string): boolean {
  const t = sinTildes(descripcion)
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
  return /^PAGO A\b/.test(t) || /\bNOMINA\b/.test(t);
}

function tipoDeEncabezado(texto: string): TipoColumna | null {
  const t = sinTildes(texto);
  const debito = /(DEBITO|CARGO|RETIRO|EGRESO)/.test(t);
  const credito = /(CREDITO|ABONO|DEPOSITO|INGRESO)/.test(t);
  if (debito && credito) return "ambigua";
  if (debito) return "debito";
  if (credito) return "credito";
  if (/SALDO/.test(t)) return "saldo";
  if (/\bFECHA\b/.test(t)) return "fecha";
  if (/(VALOR|MONTO|IMPORTE)/.test(t)) return "valor";
  if (/(DESCRIPCION|DETALLE|CONCEPTO|TRANSACCION|MOVIMIENTO)/.test(t)) return "descripcion";
  return null;
}

function columnasDeEncabezado(linea: ItemTexto[]): Columna[] | null {
  const columnas: Columna[] = [];
  for (const it of linea) {
    const tipo = tipoDeEncabezado(it.texto);
    if (!tipo) continue;
    columnas.push({
      tipo,
      izquierda: it.x,
      derecha: it.x + it.ancho,
      centro: it.x + it.ancho / 2,
    });
  }
  const tieneFecha = columnas.some((c) => c.tipo === "fecha");
  const tieneImporte = columnas.some((c) =>
    ["debito", "credito", "valor", "ambigua"].includes(c.tipo),
  );
  return tieneFecha && tieneImporte ? columnas : null;
}

const TOLERANCIA_LINEA = 3;
const TOLERANCIA_COLUMNA = 35;
const MARGEN_AMBIGUEDAD = 6;

function agruparEnLineas(items: ItemTexto[]): ItemTexto[][] {
  const ordenados = [...items].sort((p, q) => q.y - p.y || p.x - q.x);
  const lineas: ItemTexto[][] = [];
  let yActual = Number.POSITIVE_INFINITY;
  for (const it of ordenados) {
    if (lineas.length === 0 || Math.abs(it.y - yActual) > TOLERANCIA_LINEA) {
      lineas.push([it]);
      yActual = it.y;
    } else {
      lineas[lineas.length - 1].push(it);
    }
  }
  return lineas.map((l) => l.sort((p, q) => p.x - q.x));
}

interface Asignacion {
  tipo: TipoColumna;
  item: ItemTexto;
  monto: MontoLeido;
}

/** Columna de importe más cercana; null si no hay ninguna lo bastante cerca o si empatan. */
function columnaDeImporte(
  item: ItemTexto,
  columnas: Columna[],
): { columna: Columna; ambiguo: boolean } | null {
  const candidatas = columnas
    .filter((c) => ["debito", "credito", "valor", "saldo", "ambigua"].includes(c.tipo))
    .map((c) => ({
      c,
      d: Math.min(
        Math.abs(item.x + item.ancho - c.derecha),
        Math.abs(item.x + item.ancho / 2 - c.centro),
      ),
    }))
    .sort((p, q) => p.d - q.d);
  if (candidatas.length === 0 || candidatas[0].d > TOLERANCIA_COLUMNA) return null;
  const ambiguo =
    candidatas.length > 1 &&
    candidatas[1].d <= TOLERANCIA_COLUMNA &&
    candidatas[1].d - candidatas[0].d < MARGEN_AMBIGUEDAD;
  return { columna: candidatas[0].c, ambiguo };
}

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------

interface Borrador {
  pagina: number;
  fecha: FechaCruda;
  descripcion: string;
  valorAbs: number;
  clasificacion: ClasificacionLectura;
  motivo: string;
}

export interface OpcionesLectura {
  /** El banco marca los egresos con signo negativo: lo positivo es un abono. */
  positivoEsAbono?: boolean;
}

export function leerExtracto(
  paginas: PaginaItems[],
  opciones: OpcionesLectura = {},
): ResultadoLectura {
  const hayTexto = paginas.some((p) => p.items.length > 0);
  const borradores: Borrador[] = [];
  let lineasNoInterpretadas = 0;
  let columnas: Columna[] | null = null;
  let encabezadosReconocidos = false;

  for (const pagina of paginas) {
    let ultimo: Borrador | null = null;
    for (const linea of agruparEnLineas(pagina.items)) {
      const encabezado = columnasDeEncabezado(linea);
      if (encabezado) {
        columnas = encabezado;
        encabezadosReconocidos = true;
        ultimo = null;
        continue;
      }

      // ¿Empieza con una fecha completa?
      const primero = linea[0];
      const fecha = primero ? fechaAlInicio(primero.texto) : null;

      if (!fecha) {
        // Línea de continuación de la descripción (sin fecha ni importes).
        if (ultimo && columnas) {
          const conImporte = linea.some((it) => {
            const m = parsearMonto(it.texto);
            return m !== null && columnaDeImporte(it, columnas!) !== null;
          });
          if (!conImporte) {
            ultimo.descripcion = `${ultimo.descripcion} ${linea.map((i) => i.texto).join(" ")}`
              .replace(/\s+/g, " ")
              .trim();
          }
        }
        continue;
      }

      // Línea con fecha: sin encabezado de columnas no se puede interpretar.
      if (!columnas) {
        lineasNoInterpretadas += 1;
        continue;
      }

      const asignaciones: Asignacion[] = [];
      const textos: string[] = [];
      let ambigua = false;
      linea.forEach((it, i) => {
        // El primer fragmento puede traer la fecha pegada a la descripción.
        const texto = i === 0 ? it.texto.slice(fecha.texto.length).trim() : it.texto;
        if (!texto) return;
        const monto = parsearMonto(texto);
        const col = monto ? columnaDeImporte(it, columnas!) : null;
        if (monto && col) {
          if (col.ambiguo) ambigua = true;
          asignaciones.push({ tipo: col.columna.tipo, item: it, monto });
        } else {
          textos.push(texto);
        }
      });

      const descripcion = textos.join(" ").replace(/\s+/g, " ").trim();
      const importes = asignaciones.filter((a) => a.tipo !== "saldo");

      if (ambigua || importes.some((a) => a.tipo === "ambigua")) {
        lineasNoInterpretadas += 1;
        continue;
      }
      // Importes en cero (p. ej. "0,00" en la columna que no aplica) no cuentan.
      const conValor = importes.filter((a) => a.monto.valor > 0);
      if (conValor.length === 0) {
        if (importes.length === 0) lineasNoInterpretadas += 1;
        continue;
      }

      const creditos = conValor.filter((a) => a.tipo === "credito");
      const debitos = conValor.filter((a) => a.tipo === "debito");
      const unicos = conValor.filter((a) => a.tipo === "valor");

      let borrador: Borrador | null = null;
      const nuevo = (
        valorAbs: number,
        clasificacion: ClasificacionLectura,
        motivo: string,
      ): Borrador => ({
        pagina: pagina.pagina,
        fecha,
        descripcion,
        valorAbs,
        clasificacion,
        motivo,
      });

      if (creditos.length + debitos.length + unicos.length === 1) {
        const a = conValor[0];
        if (a.tipo === "credito") {
          // Una marca DB en la columna de crédito se contradice: no se afirma nada.
          borrador =
            a.monto.marca === "DB" || a.monto.negativo
              ? null
              : nuevo(a.monto.valor, "ABONO_CIERTO", "Columna de crédito");
        } else if (a.tipo === "debito") {
          borrador =
            a.monto.marca === "CR" ? null : nuevo(a.monto.valor, "DEBITO", "Columna de débito");
        } else if (a.monto.marca === "CR") {
          borrador = nuevo(a.monto.valor, "ABONO_CIERTO", "Marca CR");
        } else if (a.monto.marca === "DB") {
          borrador = nuevo(a.monto.valor, "DEBITO", "Marca DB");
        } else if (a.monto.negativo) {
          borrador = nuevo(a.monto.valor, "DEBITO", "Importe negativo");
        } else if (esDescripcionDeEgreso(descripcion)) {
          borrador = nuevo(a.monto.valor, "DEBITO", "Descripción de egreso (PAGO A / NÓMINA)");
        } else if (opciones.positivoEsAbono) {
          borrador = nuevo(
            a.monto.valor,
            "ABONO_CIERTO",
            "Valor positivo (este banco marca los egresos en negativo)",
          );
        } else {
          borrador = nuevo(
            a.monto.valor,
            "NO_CLASIFICABLE",
            "Columna única de valor sin indicador de crédito o débito",
          );
        }
      }

      if (!borrador) {
        lineasNoInterpretadas += 1;
        ultimo = null;
        continue;
      }
      borradores.push(borrador);
      ultimo = borrador;
    }
  }

  // Orden de la fecha dd/mm vs mm/dd: evidencia del propio extracto; por
  // defecto día primero (convención colombiana).
  const ab = borradores.filter((b) => b.fecha.formato === "ab");
  const diaPrimeroImposible = ab.some((b) => b.fecha.a > 12); // 1.er número no puede ser mes
  const mesPrimeroImposible = ab.some((b) => b.fecha.b > 12); // 2.º número no puede ser mes
  // Si el 2.º número supera 12 en alguna fecha, ese 2.º es el día → mes primero.
  const usarMesPrimero = mesPrimeroImposible && !diaPrimeroImposible;

  const movimientos: MovimientoLeido[] = [];
  for (const b of borradores) {
    let fecha: Date | null;
    if (b.fecha.formato === "ymd") fecha = construirFecha(b.fecha.y, b.fecha.a, b.fecha.b);
    else if (usarMesPrimero) fecha = construirFecha(b.fecha.y, b.fecha.a, b.fecha.b);
    else fecha = construirFecha(b.fecha.y, b.fecha.b, b.fecha.a);
    if (!fecha) {
      lineasNoInterpretadas += 1;
      continue;
    }
    movimientos.push({
      orden: movimientos.length + 1,
      pagina: b.pagina,
      fecha,
      descripcion: b.descripcion.slice(0, 500),
      valorAbs: b.valorAbs,
      clasificacion: b.clasificacion,
      motivo: b.motivo,
    });
  }

  return { movimientos, lineasNoInterpretadas, hayTexto, encabezadosReconocidos };
}
