/**
 * Análisis de documentos de una importación (texto de PDF ya extraído): clasifica
 * el documento y lee sus datos clave. Se escribió contra documentos reales
 * (DIM de la DIAN, factura comercial con packing list y BL del proveedor,
 * certificado de fletes y nota de cobro de la naviera, comprobantes de pago).
 * Determinístico: sin IA. Todo dato lleva su evidencia; lo que no se reconoce no
 * se inventa. Un PDF sin texto legible (escaneado/codificado) se marca para OCR.
 */

export type ClasificacionDocumento =
  | "Declaración de importación"
  | "Factura comercial"
  | "Certificado de fletes"
  | "Nota de cobro naviera"
  | "Comprobante de pago"
  | "Factura electrónica de venta"
  | "B/L o AWB"
  | "Documento de correo"
  | "Documento ilegible (OCR)";

export interface HallazgoDocumento {
  campo: string; // mismos nombres que la extracción de correos: bl, contenedor, naviera, eta, etd, puertoOrigen, puertoDestino
  valor: string;
  evidencia: string | null;
}

/** Pago leído de un comprobante (solo COP: los comprobantes bancarios colombianos). */
export interface PagoLeido {
  valor: number;
  moneda: "COP";
  fecha: string | null;
  destinatario: string | null;
  referencia: string | null;
}

export interface AnalisisDocumento {
  clasificacion: ClasificacionDocumento;
  /** Solo en comprobantes de pago con valor legible. */
  pago?: PagoLeido;
  /** Datos legibles para mostrar al usuario (etiqueta → valor). */
  datos: Record<string, string>;
  /** Datos que pueden ayudar a proponer el embarque (BL, contenedores, puertos, fechas…). */
  hallazgos: HallazgoDocumento[];
  legible: boolean;
}

const MESES: Record<string, string> = {
  january: "01",
  enero: "01",
  jan: "01",
  february: "02",
  febrero: "02",
  feb: "02",
  march: "03",
  marzo: "03",
  mar: "03",
  april: "04",
  abril: "04",
  apr: "04",
  abr: "04",
  may: "05",
  mayo: "05",
  june: "06",
  junio: "06",
  jun: "06",
  july: "07",
  julio: "07",
  jul: "07",
  august: "08",
  agosto: "08",
  aug: "08",
  ago: "08",
  september: "09",
  septiembre: "09",
  sep: "09",
  october: "10",
  octubre: "10",
  oct: "10",
  november: "11",
  noviembre: "11",
  nov: "11",
  december: "12",
  diciembre: "12",
  dec: "12",
  dic: "12",
};

/** "07 de December de 2026" | "OCT 28 2026" | "2026 - 12 - 06" | "2026/11/27" → "YYYY-MM-DD" o null. */
export function fechaIso(texto: string): string | null {
  const t = texto.trim();
  let m =
    /(\d{4})\s*[-/]\s*(\d{1,2})\s*[-/]\s*(\d{1,2})/.exec(t) ??
    /(\d{4})\s+(\d{2})\s+(\d{2})\b/.exec(t);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = /(\d{1,2})\s+de\s+([A-Za-záéíóú]+)\s+de\s+(\d{4})/i.exec(t);
  if (m && MESES[m[2].toLowerCase()])
    return `${m[3]}-${MESES[m[2].toLowerCase()]}-${m[1].padStart(2, "0")}`;
  m = /([A-Za-z]{3,9})\s+(\d{1,2})\s*,?\s*(\d{4})/.exec(t);
  if (m && MESES[m[1].toLowerCase()])
    return `${m[3]}-${MESES[m[1].toLowerCase()]}-${m[2].padStart(2, "0")}`;
  // "7 Dic 2026" (día, mes abreviado, año) — comprobantes bancarios.
  m = /(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/.exec(t);
  if (m && MESES[m[2].toLowerCase()])
    return `${m[3]}-${MESES[m[2].toLowerCase()]}-${m[1].padStart(2, "0")}`;
  return null;
}

/** "BUENAVENTURA" / "Buenaventura, Colombia" → "Buenaventura" (mismo puerto, un solo valor). */
export function normalizarPuerto(v: string): string {
  const nombre = v.split(",")[0].trim().toLowerCase();
  return nombre.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());
}

const compacto = (s: string) => s.replace(/\s+/g, " ").trim();
const tomar = (texto: string, re: RegExp): string | null => {
  const m = re.exec(texto);
  return m && m[1] ? compacto(m[1]) : null;
};
/** Evidencia corta alrededor de un valor encontrado. */
const evid = (texto: string, valor: string): string | null => {
  const i = texto.indexOf(valor);
  return i < 0
    ? null
    : compacto(texto.slice(Math.max(0, i - 30), i + valor.length + 30)).slice(0, 120);
};

/** Un PDF cuyo texto es basura (fuentes sin mapa de caracteres) no aporta datos legibles. */
export function textoEsLegible(texto: string): boolean {
  const t = texto.trim();
  if (t.length < 40) return false;
  const raros = (t.match(/[^\p{L}\p{N}\s.,:;()/\-$%&@#'"°ºª+*=_¿?¡!<>[\]]/gu) ?? []).length;
  const palabras = (t.match(/\p{L}{3,}/gu) ?? []).length;
  return raros / t.length < 0.08 && palabras >= 8;
}

function analizarDim(t: string): AnalisisDocumento {
  const datos: Record<string, string> = {};
  const poner = (k: string, v: string | null) => v && (datos[k] = v);
  poner(
    "Número de aceptación",
    tomar(t, /132\s*\.\s*No\.\s*Aceptaci[oó]n declaraci[oó]n\s+(\d+)/i),
  );
  poner(
    "Fecha de aceptación",
    (() => {
      const f = tomar(t, /133\s*\.\s*Fe[c]?ha:\s*([\d\sXx-]+)/i);
      return f ? fechaIso(f) : null;
    })(),
  );
  poner(
    "Documento de transporte (BL)",
    tomar(t, /44\s*\.\s*Documento de transporte No\.\s*(\S+)/i),
  );
  poner(
    "Fecha del documento de transporte",
    (() => {
      const f = tomar(t, /45\s*\.\s*A[ñn]o\s*-\s*Mes\s*-\s*D[ií]a\s*([\d\s-]+)/i);
      return f ? fechaIso(f) : null;
    })(),
  );
  poner("Manifiesto de carga", tomar(t, /42\s*\.\s*Manifiesto de carga No\.\s*(\d+)/i));
  poner(
    "Proveedor",
    tomar(t, /46\s*\.\s*Nombre exportador o proveedor en el exterior\s+(.+?)\s+47\s*\./i),
  );
  poner("Factura del proveedor", tomar(t, /51\s*\.\s*No\.\s*de factura\s+(\S+)/i));
  poner("Subpartida arancelaria", tomar(t, /59\s*\.\s*Subpartida arancelaria\s+(\d{6,12})/i));
  poner("Peso bruto (kg)", tomar(t, /71\s*\.\s*Peso bruto kgs\. dcms\.\s+([\d.,]+)/i));
  poner("Peso neto (kg)", tomar(t, /72\s*\.\s*Peso neto kgs\. dcms\.\s+([\d.,]+)/i));
  poner("Valor FOB (USD)", tomar(t, /78\s*\.\s*Valor FOB USD\s+([\d.,]+)/i));
  poner("Fletes (USD)", tomar(t, /79\s*\.\s*Valor fletes USD\s+([\d.,]+)/i));
  poner("Seguros (USD)", tomar(t, /80\s*\.\s*Valor Seguros USD\s+([\d.,]+)/i));
  poner("Valor aduana (USD)", tomar(t, /84\s*\.\s*Valor aduana USD\s+([\d.,]+)/i));
  poner("Tasa de cambio", tomar(t, /58\s*\.\s*Tasa de cambio[^\d]*([\d.,]+)/i));
  poner(
    "Arancel a pagar (COP)",
    tomar(t, /Arancel\s+92\s+[\d.,]+\s+93\s+[\d.,]+\s+94\s+([\d.,]+)/i),
  );
  poner("IVA a pagar (COP)", tomar(t, /I\.V\.A\.\s+97\s+[\d.,]+\s+98\s+[\d.,]+\s+99\s+([\d.,]+)/i));
  poner("Total a pagar (COP)", tomar(t, /Total\s+125\s+([\d.,]+)/i));
  poner("DO de la agencia", tomar(t, /\bDO\s+(\d{5,7}-\d+)/));
  poner(
    "Agencia de aduanas",
    tomar(t, /26\s*\.\s*Raz[oó]n social del declarante autorizado\s+(.+?)\s+27\s*\./i),
  );
  const hallazgos: HallazgoDocumento[] = [];
  const bl = datos["Documento de transporte (BL)"];
  if (bl) hallazgos.push({ campo: "bl", valor: bl, evidencia: evid(t, bl) });
  if (datos["Fecha del documento de transporte"] && bl) {
    // La fecha del BL es la de emisión/embarque a bordo en el BL del proveedor; solo informativa.
  }
  return { clasificacion: "Declaración de importación", datos, hallazgos, legible: true };
}

function analizarFacturaComercial(t: string): AnalisisDocumento {
  const datos: Record<string, string> = {};
  const poner = (k: string, v: string | null) => v && (datos[k] = v);
  poner("Referencia de factura", tomar(t, /Ref No:\s*([A-Z0-9 -]{4,30}?)\s+(?:Unit|Date|Total)/i));
  poner("Factura No.", tomar(t, /\bNo\.\s*(\d{2}-\d{4}\/[A-Z0-9-]+)/));
  poner(
    "Fecha",
    (() => {
      const f = tomar(t, /Date:\s*([A-Za-z]{3,9}\s+\d{1,2}\s*,?\s*\d{4})/);
      return f ? fechaIso(f) : null;
    })(),
  );
  poner("Proveedor", tomar(t, /Shipper:\s*(.+?)\s+(?:No\.|Little|Date:)/i));
  poner("Total (USD)", tomar(t, /Total Amount \(USD\)\s+[\d.,]+\s+([\d.,]+)/i));
  poner("Flete (USD)", tomar(t, /Total Freight:\s*([\d.,]+)\s*USD/i));
  poner("Seguro (USD)", tomar(t, /Insurance:\s*([\d.,]+)\s*USD/i));
  poner("FOB (USD)", tomar(t, /Total FOB:\s*([\d.,]+)\s*USD/i));
  poner("Condición de pago", tomar(t, /Payment term\s*:\s*(.+?)\s+Shipping Term/i));
  poner("Término de envío", tomar(t, /Shipping Term:\s*(.+?)\s+Port of Loading/i));
  poner(
    "Puerto de carga",
    tomar(
      t,
      /Port of Loading:\s*([A-Za-z ]+,\s*[A-Za-z ]+?)(?=\s+(?:Final|Partial|Trans|_|[A-Z][a-z]+:|\())/,
    ),
  );
  poner("Destino final", tomar(t, /Final Destination:\s*([A-Za-z ]+,\s*[A-Za-z]+)/i));
  const hallazgos: HallazgoDocumento[] = [];
  const origen = datos["Puerto de carga"];
  if (origen)
    hallazgos.push({
      campo: "puertoOrigen",
      valor: normalizarPuerto(origen),
      evidencia: evid(t, origen),
    });
  const destino = datos["Destino final"];
  if (destino)
    hallazgos.push({
      campo: "puertoDestino",
      valor: normalizarPuerto(destino),
      evidencia: evid(t, destino),
    });

  // Si el PDF incluye el BL del proveedor (packing list + B/L en el mismo archivo).
  const abordo =
    /LOADED ON\s+M\/V\s+(.+?)\s+VOY:\s*(\S+)\s+AT:\s*(.+?)\s+ON:\s*([A-Za-z]{3,9}\s+\d{1,2}\s+\d{4})/i.exec(
      t,
    );
  if (abordo) {
    datos["Buque"] = `${compacto(abordo[1])} (viaje ${abordo[2]})`;
    const etd = fechaIso(abordo[4]);
    if (etd) {
      datos["Embarque a bordo (ETD)"] = etd;
      hallazgos.push({ campo: "etd", valor: etd, evidencia: evid(t, abordo[4]) });
    }
  }
  const linea = /AGENT FOR THE CARRIER\s+(.+?LINES?)\b/i.exec(t);
  if (linea) {
    const nav = compacto(linea[1]).replace(/\s*\(.*?\)\s*PTE LTD$/i, "");
    datos["Naviera"] = nav;
    hallazgos.push({ campo: "naviera", valor: nav, evidencia: evid(t, linea[1]) });
  }
  return { clasificacion: "Factura comercial", datos, hallazgos, legible: true };
}

function analizarCertificadoFletes(t: string): AnalisisDocumento {
  const datos: Record<string, string> = {};
  const poner = (k: string, v: string | null) => v && (datos[k] = v);
  const bl = tomar(t, /consignatarios en el BL\s+(\S+?),/i);
  poner("BL", bl);
  poner(
    "Arribo estimado",
    (() => {
      const f = tomar(t, /fecha estimada de arribo\s+(.+?)\s*,\s*y fecha real/i);
      return f ? fechaIso(f) : null;
    })(),
  );
  poner(
    "Arribo real",
    (() => {
      const f = tomar(t, /fecha real de arribo\s+(.+?)\s+arribando/i);
      return f ? fechaIso(f) : null;
    })(),
  );
  poner("Puerto de arribo", tomar(t, /arribando a puerto de\s+(.+?)\s+a bordo/i));
  poner(
    "Buque",
    (() => {
      const b = /motonave\s+(.+?)\s+con el viaje\s+(\S+)/i.exec(t);
      return b ? `${compacto(b[1])} (viaje ${b[2]})` : null;
    })(),
  );
  poner("Flete total (USD)", tomar(t, /VND\s+[\d.]+,\s*USD\s+([\d.]+)/i));
  poner("Certifica", tomar(t, /\n?\s*(NAVES S\.A\.S) certifica/i));
  const hallazgos: HallazgoDocumento[] = [];
  if (bl) hallazgos.push({ campo: "bl", valor: bl, evidencia: evid(t, bl) });
  if (datos["Puerto de arribo"])
    hallazgos.push({
      campo: "puertoDestino",
      valor: normalizarPuerto(datos["Puerto de arribo"]),
      evidencia: evid(t, datos["Puerto de arribo"]),
    });
  if (datos["Arribo estimado"])
    hallazgos.push({
      campo: "eta",
      valor: datos["Arribo estimado"],
      evidencia: evid(t, datos["Arribo estimado"]),
    });
  return { clasificacion: "Certificado de fletes", datos, hallazgos, legible: true };
}

/** Título típico de un BL marítimo o guía aérea. Sin número de documento no se clasifica. */
const TITULO_BL = /(BILL OF LADING|SEA WAYBILL|AIR WAYBILL|\bB\/L NO\b)/i;
/** Número de BL/AWB: alfanumérico de 8 a 20 caracteres con letras y dígitos (ej. 100GX21391, MAEU123456). */
const NUMERO_BL = /(?:B\/L|BILL OF LADING|WAYBILL|AWB)[^\n]{0,40}?\b([A-Z0-9]{8,20})\b/i;

function numeroBlValido(texto: string): string | null {
  const n = NUMERO_BL.exec(texto)?.[1]?.toUpperCase() ?? null;
  return n && /[A-Z]/.test(n) && /\d/.test(n) ? n : null;
}

function esBillOfLading(t: string): boolean {
  return TITULO_BL.test(t) && numeroBlValido(t) !== null;
}

/** BL del naviero o guía aérea: solo lee el número; el resto de datos no se inventa. */
function analizarBillOfLading(t: string): AnalisisDocumento {
  const bl = numeroBlValido(t)!;
  return {
    clasificacion: "B/L o AWB",
    datos: { BL: bl },
    hallazgos: [{ campo: "bl", valor: bl, evidencia: evid(t, bl) }],
    legible: true,
  };
}

function analizarNotaCobro(t: string): AnalisisDocumento {
  const datos: Record<string, string> = {};
  const poner = (k: string, v: string | null) => v && (datos[k] = v);
  poner("Nota de cobro No.", tomar(t, /NOTA DE COBRO No\.\s*(\d+)/i));
  const fila =
    /(\S[^\n]*?)\s+(\d{4}\/\d{2}\/\d{2})\s+(\d{4}\/\d{2}\/\d{2})\s+([A-ZÁÉÍÓÚ]+)\s+([A-ZÁÉÍÓÚ]+)\s+([A-Z ]+?(?:LINE|LINES))\s+(\S+)\s+C[OÓ]DIGO/i.exec(
      t,
    );
  const hallazgos: HallazgoDocumento[] = [];
  if (fila) {
    const bl = fila[7];
    poner("Buque", /([A-Z][A-Z ]*\d+\s*-\s*[A-Z0-9]+)$/.exec(compacto(fila[1]))?.[1] ?? null);
    poner("Puerto de descargue", fila[5]);
    poner("Línea", compacto(fila[6]));
    poner("BL", bl);
    hallazgos.push({ campo: "bl", valor: bl, evidencia: evid(t, bl) });
    hallazgos.push({ campo: "naviera", valor: compacto(fila[6]), evidencia: evid(t, fila[6]) });
    hallazgos.push({
      campo: "puertoDestino",
      valor: normalizarPuerto(fila[5]),
      evidencia: evid(t, fila[5]),
    });
  }
  const contenedores = [...t.matchAll(/Cntr:\s*([A-Z]{4}\d{7})/g)].map((m) => m[1]);
  const unicos = [...new Set(contenedores)];
  if (unicos.length) {
    poner("Contenedores", unicos.join(", "));
    for (const c of unicos)
      hallazgos.push({ campo: "contenedor", valor: c, evidencia: evid(t, c) });
  }
  poner(
    "Total a pagar (COP)",
    tomar(t, /VALOR TOTAL A PAGAR COP[\s\S]*?\b([\d]{1,3}(?:,\d{3})+\.\d{2})/) ??
      tomar(t, /SUBTOTAL\s+([\d,]+\.\d{2})/i),
  );
  return { clasificacion: "Nota de cobro naviera", datos, hallazgos, legible: true };
}

function analizarFacturaElectronica(t: string): AnalisisDocumento {
  const datos: Record<string, string> = {};
  const poner = (k: string, v: string | null) => v && (datos[k] = v);
  poner("Factura No.", tomar(t, /Factura Electr[oó]nica de Venta:?\s*N\s*°\s*([A-Z0-9-]+)/i));
  poner("Emisor", tomar(t, /(Naves S\.A\.S)\s+NIT/i));
  poner(
    "Buque",
    tomar(
      t,
      /NOMBRE DEL BUQUE:[\s\S]*?NIT [\d-]+\s+([A-Z][A-Z ]*\d+\s+[A-Z0-9]+)\s+\d{2}\/\d{2}\/\d{4}/,
    ),
  );
  poner(
    "Fecha de factura",
    (() => {
      const f = tomar(t, /(\d{2}\/\d{2}\/\d{4})\s+\d{2}\/\d{2}\/\d{4}\s+C[OÓ]DIGO CLIENTE/i);
      return f ? `${f.slice(6)}-${f.slice(3, 5)}-${f.slice(0, 2)}` : null;
    })(),
  );
  poner("Concepto", tomar(t, /\d{6,}\s+(WHL - [^\d]+?)\s+\d+\.\d{2}\s/));
  // BL que la naviera declara en la factura: sirve para asociarla al embarque; no la convierte en BL.
  poner("BL", tomar(t, /N\s*°\s*BL:?\s*([A-Z0-9]{8,20})\b/i));
  poner("Total (COP)", tomar(t, /\bTOTAL\s+([\d.,]+)\s+Son:/i));
  poner("Total a pagar (USD)", tomar(t, /Total a pagar\s+([\d.,]+)/i));
  return { clasificacion: "Factura electrónica de venta", datos, hallazgos: [], legible: true };
}

/** "48.400.000" | "191.341" (miles con punto) → número; null si no es un monto válido. */
function montoCop(texto: string): number | null {
  const limpio = texto.replace(/\./g, "");
  return /^\d{1,12}$/.test(limpio) ? Number(limpio) : null;
}

function analizarPago(t: string): AnalisisDocumento {
  const datos: Record<string, string> = {};
  const poner = (k: string, v: string | null) => v && (datos[k] = v);
  const valorTxt =
    tomar(t, /Valor COP\s*\$\s*([\d.]+)(?:\s*,\s*\d{2})?/i) ??
    tomar(t, /Valor del Pago[\s\S]{0,60}?\$\s*([\d.]+)/i);
  const valor = valorTxt ? montoCop(valorTxt) : null;
  poner("Valor (COP)", valorTxt);
  poner("Estado", tomar(t, /(Pago exitoso|Exitoso)/i));
  const destinatario =
    tomar(t, /Nombre del destinatario\s+(.+?)\s+Identificaci[oó]n/i) ??
    tomar(t, /Comercio\s+Referencia 1\s+(.+?)\s+\d{1,3}\.\d/i);
  poner("Destinatario", destinatario);
  const fechaTxt =
    tomar(t, /Fecha de aplicaci[oó]n\s+(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})/i) ??
    tomar(t, /Pago PSE\s+(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})/i);
  const fecha = fechaTxt ? fechaIso(fechaTxt) : null;
  poner("Fecha del pago", fecha);
  const referencia = tomar(t, /N[uú]mero de comprobante[\s\S]{0,40}?\b(TR[A-Za-z0-9]{8,})/i);
  poner("Comprobante No.", referencia);
  return {
    clasificacion: "Comprobante de pago",
    datos,
    hallazgos: [],
    legible: true,
    ...(valor !== null && valor > 0
      ? { pago: { valor, moneda: "COP" as const, fecha, destinatario, referencia } }
      : {}),
  };
}

/** Clasifica y analiza el texto de un PDF. */
export function analizarDocumentoImportacion(textoCrudo: string): AnalisisDocumento {
  // Algunos PDF separan las tildes ("Electr ó nica"): se reúnen antes de analizar.
  const texto = compacto(textoCrudo).replace(/(\p{L}) ([áéíóúÁÉÍÓÚñÑ]) (?=\p{L})/gu, "$1$2");
  if (!textoEsLegible(texto)) {
    return { clasificacion: "Documento ilegible (OCR)", datos: {}, hallazgos: [], legible: false };
  }
  if (
    /Declaraci[oó]n de Importaci[oó]n/i.test(texto) &&
    /Aceptaci[oó]n declaraci[oó]n/i.test(texto)
  )
    return analizarDim(texto);
  if (/COMMERCIAL INVOICE/i.test(texto) || (/PACKING LIST/i.test(texto) && /Shipper:/i.test(texto)))
    return analizarFacturaComercial(texto);
  if (/certifica a solicitud/i.test(texto) && /flete/i.test(texto))
    return analizarCertificadoFletes(texto);
  if (/NOTA DE COBRO/i.test(texto)) return analizarNotaCobro(texto);
  if (/Factura Electr[oó]nica de Venta/i.test(texto) && /CUFE/i.test(texto))
    return analizarFacturaElectronica(texto);
  if (esBillOfLading(texto)) return analizarBillOfLading(texto);
  if (
    /(Comprobante|Pago exitoso|N[uú]mero del registro|Valor del Pago)/i.test(texto) &&
    /(Pago exitoso|Exitoso)/i.test(texto)
  )
    return analizarPago(texto);
  return { clasificacion: "Documento de correo", datos: {}, hallazgos: [], legible: true };
}
