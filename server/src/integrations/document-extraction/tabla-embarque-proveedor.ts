/**
 * Lee la tabla de embarques que algunos proveedores (p. ej. Tricon, "Aviso de arribo") escriben
 * en el CUERPO del correo. En texto plano llega como una celda por línea: primero los
 * encabezados (… ETD, ETA, SEA LINE, BOOKING, FREE TIME, VESSEL) y luego las filas en el mismo
 * orden. Lectura por reglas, sin IA: se ancla en el BL del embarque (columna BOOKING) y solo
 * devuelve datos si las celdas vecinas tienen la forma esperada.
 *
 * Solo se lee el texto NUEVO del mensaje: lo citado de correos anteriores es información vieja.
 */
export interface FilaEmbarqueProveedor {
  blAwb: string;
  /** AAAA-MM-DD */
  eta: string;
  etd: string | null;
  naviera: string | null;
  buque: string | null;
}

const MESES: Record<string, number> = {
  ene: 1,
  jan: 1,
  feb: 2,
  mar: 3,
  abr: 4,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  ago: 8,
  aug: 8,
  sep: 9,
  set: 9,
  oct: 10,
  nov: 11,
  dic: 12,
  dec: 12,
};

const normalizar = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Líneas no vacías del texto propio del mensaje (se corta donde empieza lo citado). */
function lineasPropias(texto: string): string[] {
  const salida: string[] = [];
  for (const cruda of texto.split(/\r?\n/)) {
    const l = cruda.replace(/\*/g, "").trim();
    if (/^(>|De:\s|From:\s|-{3,}\s*(Original|Mensaje))/i.test(l)) break;
    if (/^(El|On)\s.+(escribi[oó]|wrote):?$/i.test(l)) break;
    if (l) salida.push(l);
  }
  return salida;
}

/** "17-dic" (sin año): el año que deja la fecha más cerca de la fecha del correo. */
function fechaSinAnio(celda: string, referencia: Date): string | null {
  const m = /^(\d{1,2})[-/ ]([a-záéíóú]{3})[a-z]*\.?$/i.exec(celda);
  if (!m) return null;
  const dia = Number(m[1]);
  const mes = MESES[m[2].toLowerCase()];
  if (!mes) return null;
  const base = referencia.getUTCFullYear();
  let mejor: Date | null = null;
  for (const anio of [base - 1, base, base + 1]) {
    const d = new Date(Date.UTC(anio, mes - 1, dia));
    if (d.getUTCDate() !== dia) continue; // 31-nov no existe
    if (
      !mejor ||
      Math.abs(d.getTime() - referencia.getTime()) <
        Math.abs(mejor.getTime() - referencia.getTime())
    ) {
      mejor = d;
    }
  }
  return mejor ? mejor.toISOString().slice(0, 10) : null;
}

export function leerTablaEmbarqueProveedor(
  texto: string,
  blAwb: string,
  fechaCorreo: Date,
): FilaEmbarqueProveedor | null {
  const bl = normalizar(blAwb);
  if (bl.length < 6) return null;
  const lineas = lineasPropias(texto);
  const columna = (nombre: RegExp, desde: number, hasta: number) => {
    for (let i = Math.max(0, desde); i < Math.min(lineas.length, hasta); i++) {
      if (nombre.test(lineas[i])) return i;
    }
    return -1;
  };

  const booking = columna(/^BOOKING$/i, 0, lineas.length);
  if (booking < 0) return null;
  const eta = columna(/^ETA$/i, booking - 6, booking);
  const etd = columna(/^ETD$/i, booking - 6, booking);
  const naviera = columna(/^(SEA ?LINE|SHIPPING LINE|NAVIERA)$/i, booking - 4, booking);
  const buque = columna(/^(VESSEL|MOTONAVE|BUQUE)$/i, booking + 1, booking + 5);
  if (eta < 0) return null;

  for (let i = booking + 1; i < lineas.length; i++) {
    if (normalizar(lineas[i]) !== bl) continue;
    const celda = (encabezado: number) =>
      encabezado < 0 ? null : (lineas[i + (encabezado - booking)] ?? null);
    const fechaEta = fechaSinAnio(celda(eta) ?? "", fechaCorreo);
    if (!fechaEta) continue;
    const textoCorto = (v: string | null) => (v && v.length <= 80 && /[A-Za-z]/.test(v) ? v : null);
    return {
      blAwb,
      eta: fechaEta,
      etd: fechaSinAnio(celda(etd) ?? "", fechaCorreo),
      naviera: textoCorto(celda(naviera)),
      buque: textoCorto(celda(buque)),
    };
  }
  return null;
}
