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
  | "Comodato de contenedor"
  | "Certificado de análisis (COA)"
  | "Lista de empaque"
  | "Certificado de seguro"
  | "Certificación de precios"
  | "Certificado de origen"
  | "Factura de naviera"
  | "Soporte de pago a terceros"
  | "Certificación de pagos a terceros"
  | "Solicitud de anticipo"
  | "Borrador de declaración"
  | "Reserva de naviera (booking)"
  | "Certificación bancaria"
  | "Documento de correo"
  | "Documento ilegible (OCR)";

export interface HallazgoDocumento {
  campo: string; // mismos nombres que la extracción de correos: bl, contenedor, naviera, eta, etd, puertoOrigen, puertoDestino
  valor: string;
  evidencia: string | null;
}

/** Pago leído de un comprobante bancario (COP) o de un giro al exterior (SWIFT, USD). */
export interface PagoLeido {
  valor: number;
  moneda: "COP" | "USD";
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
  // Constancia del levante que la DIAN adjunta a la DIM: "Datos del levante otorgado ... Número : N Fecha : AAAA-MM-DD hh:mm:ss".
  const levante =
    /Datos del levante otorgado[\s\S]{0,120}?N[uú]mero\s*:\s*(\d{6,})\s+Fecha\s*:\s*(\d{4}-\d{2}-\d{2})/i.exec(
      t,
    );
  if (levante) {
    poner("Número de levante", levante[1]);
    poner("Fecha de levante", levante[2]);
  }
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

/**
 * Algunas navieras (p. ej. Maersk) numeran el BL solo con dígitos ("B/L: 280785177"). Para no
 * confundir otros números, solo se acepta en el FORMULARIO propio de un BL (título de transporte
 * más casillas Shipper y Consignee) y con la etiqueta "B/L:" o "B/L No.:" seguida de dos puntos.
 */
const FORMULARIO_BL =
  /(BILL OF LADING FOR (OCEAN|COMBINED|MULTIMODAL)|NON-NEGOTIABLE (SEA )?WAYBILL)/i;
const NUMERO_BL_NUMERICO = /\bB\/L(?:\s*No\.?)?\s*:\s*(\d{9,12})\b/i;

function numeroBlValido(texto: string): string | null {
  const n = NUMERO_BL.exec(texto)?.[1]?.toUpperCase() ?? null;
  if (n && /[A-Z]/.test(n) && /\d/.test(n)) return n;
  if (FORMULARIO_BL.test(texto) && /\bShipper\b/i.test(texto) && /\bConsignee\b/i.test(texto)) {
    return NUMERO_BL_NUMERICO.exec(texto)?.[1] ?? null;
  }
  return null;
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

/** Giro al exterior (mensaje SWIFT MT103): así se paga al proveedor extranjero. */
function analizarSwift(t: string, textoCrudo: string): AnalisisDocumento {
  const datos: Record<string, string> = {};
  const poner = (k: string, v: string | null) => v && (datos[k] = v);
  const moneda = tomar(t, /Currency\s*:\s*(USD|COP)\b/i)?.toUpperCase() as
    PagoLeido["moneda"] | undefined;
  // Formato europeo del mensaje: "#43.147,50#".
  const monto = tomar(t, /Amount\s*:\s*#\s*(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?)\s*#/i);
  const valor = monto ? Number(monto.replace(/\./g, "").replace(",", ".")) : null;
  const fechaTxt = tomar(t, /\bDate\s*:\s*(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})/i);
  const fecha = fechaTxt ? fechaIso(fechaTxt) : null;
  const destinatario =
    /Beneficiary Customer[^\n]*\n\s*\/\S+[^\S\n]*\n\s*([^\n]+)/i.exec(textoCrudo)?.[1].trim() ??
    null;
  // Con al menos un dígito: el rótulo suele venir repetido antes del número.
  const referencia = tomar(t, /Sender.{0,3}s Reference\s+((?=[A-Z]*\d)[A-Z0-9]{6,})/i);
  poner("Valor", monto && moneda ? `${moneda} ${monto}` : null);
  poner("Destinatario", destinatario);
  poner("Fecha del pago", fecha);
  poner("Comprobante No.", referencia);
  return {
    clasificacion: "Comprobante de pago",
    datos,
    hallazgos: [],
    legible: true,
    ...(moneda && valor && valor > 0
      ? { pago: { valor, moneda, fecha, destinatario, referencia } }
      : {}),
  };
}

/**
 * Sello de la entidad recaudadora en el recibo oficial de pago de la DIAN: número de
 * transacción y fecha/hora con los dígitos separados. Solo lo trae el recibo YA pagado.
 */
const SELLO_BANCO =
  /([\d,]{4,})\s+(\d{13,14})\s+((?:\d\s*){4}-\s*(?:\d\s*){2}-\s*(?:\d\s*){2})\/\s*(?:\d\s*){2}:/;

function analizarReciboDian(t: string, sello: RegExpExecArray): AnalisisDocumento {
  const datos: Record<string, string> = {};
  const poner = (k: string, v: string | null) => v && (datos[k] = v);
  const valor = Number(sello[1].replace(/,/g, ""));
  const fecha = sello[3].replace(/\s+/g, "");
  const destinatario = "DIAN (impuestos de importación)";
  const referencia = tomar(t, /\b(35\d{14})\b/);
  poner("Valor (COP)", sello[1]);
  poner("Destinatario", destinatario);
  poner("Fecha del pago", fecha);
  poner("Comprobante No.", referencia);
  return {
    clasificacion: "Comprobante de pago",
    datos,
    hallazgos: [],
    legible: true,
    ...(valor > 0
      ? { pago: { valor, moneda: "COP" as const, fecha, destinatario, referencia } }
      : {}),
  };
}

/**
 * Contrato comodato de elementos de transporte (la naviera/depósito presta el contenedor para
 * llevarlo del puerto a la planta). Que exista indica que el contenedor se retira del puerto.
 * Fecha del contrato en formato dd-mm-aaaa ("FECHA 07-12-2026"). Solo texto legible: un
 * comodato escaneado sigue cayendo en "Documento ilegible (OCR)".
 */
function analizarComodato(t: string): AnalisisDocumento {
  const datos: Record<string, string> = {};
  const poner = (k: string, v: string | null) => v && (datos[k] = v);
  const bl = tomar(t, /\bBL\s*No\.?\s*:?\s*([A-Z0-9]{8,20})\b/i);
  const contenedor = tomar(t, /CONTENEDOR\s*No\.?\s*:?\s*([A-Z]{4}\d{7})\b/i);
  const f = /\bFECHA\s+(\d{1,2})-(\d{1,2})-(\d{4})\b/.exec(t);
  const fecha = f ? `${f[3]}-${f[2].padStart(2, "0")}-${f[1].padStart(2, "0")}` : null;
  poner("BL", bl);
  poner("Contenedor", contenedor);
  poner("Fecha del comodato", fecha);
  const hallazgos: HallazgoDocumento[] = [];
  if (bl) hallazgos.push({ campo: "bl", valor: bl, evidencia: evid(t, bl) });
  if (contenedor)
    hallazgos.push({ campo: "contenedor", valor: contenedor, evidencia: evid(t, contenedor) });
  return { clasificacion: "Comodato de contenedor", datos, hallazgos, legible: true };
}

/*
 * Soportes del proveedor extranjero. Sus PDF suelen partir las palabras ("CERTIFICA TE",
 * "diciem bre"), así que los títulos se comparan sin espacios y solo cerca del inicio.
 */
const sinEspacios = (t: string) => t.replace(/\s+/g, "");
const encabezado = (t: string) => sinEspacios(t).slice(0, 600).toUpperCase();

/** "25.358,73" y "25,358.73" → "25,358.73" (un solo formato para los montos en USD). */
function montoUsd(v: string | null): string | null {
  if (!v) return null;
  const m = /^([\d.,]*\d)[.,](\d{2})$/.exec(v);
  if (!m) return v;
  const entero = m[1].replace(/[.,]/g, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${entero}.${m[2]}`;
}

function analizarCoa(t: string): AnalisisDocumento {
  const datos: Record<string, string> = {};
  const poner = (k: string, v: string | null) => v && (datos[k] = v);
  poner("Producto", tomar(t, /COMMODITY\s*:\s*(.+?)\s+(?:\S+\s+REFERENCE|LOT\s*NO)/i));
  poner("Lote del fabricante", tomar(t, /LOT\s*NO\.?\s*:\s*([A-Z0-9-]{5,})/i));
  const f = /DATE\s*:\s*(\d{1,2})\s+([A-Z][A-Z ]{2,14}?)\s+(\d{4})\b/i.exec(t);
  const mes = f ? MESES[sinEspacios(f[2]).toLowerCase()] : undefined;
  if (f && mes) datos["Fecha"] = `${f[3]}-${mes}-${f[1].padStart(2, "0")}`;
  return { clasificacion: "Certificado de análisis (COA)", datos, hallazgos: [], legible: true };
}

/** Factura de venta del proveedor extranjero ("INVOICE" con Bill To, importe e incoterm). */
function esFacturaProveedor(t: string): boolean {
  const inicio = encabezado(t);
  return (
    inicio.includes("INVOICE") &&
    !/PRO-?FORMA/.test(inicio) &&
    /Invoice\s+(?:Number|No\.?)\s*:\s*\S+/i.test(t) &&
    /Bill\s+To\s*:/i.test(t) &&
    /(Invoice|Total)\s+Amount/i.test(t) &&
    /\b(CIF|CFR|FOB|CIP|FCA|EXW|DAP)\b/.test(t)
  );
}

function analizarFacturaProveedor(t: string): AnalisisDocumento {
  const datos: Record<string, string> = {};
  const poner = (k: string, v: string | null) => v && (datos[k] = v);
  const fecha = (re: RegExp) => {
    const f = tomar(t, re);
    return f ? fechaIso(f) : null;
  };
  poner("Factura No.", tomar(t, /Invoice\s+(?:Number|No\.?)\s*:\s*([A-Z0-9/-]+)/i));
  poner("Fecha", fecha(/Invoice\s+Date\s*:\s*(\d{1,2}\s+[A-Za-z]+\s+\d{4})/i));
  poner("Vence", fecha(/DUE\s+DATE\s*:\s*(\d{1,2}\s+[A-Za-z]+\s+\d{4})/i));
  poner("Total (USD)", montoUsd(tomar(t, /Invoice\s+Amount\s*:\s*\$?\s*([\d.,]*\d)/i)));
  poner("FOB (USD)", montoUsd(tomar(t, /FOB\s+VALUE\s*:\s*([\d.,]*\d)/i)));
  poner("Flete (USD)", montoUsd(tomar(t, /FREIGHT\s+VALUE\s*:\s*([\d.,]*\d)/i)));
  poner("Seguro (USD)", montoUsd(tomar(t, /INSURANCE\s+VALUE\s*:\s*([\d.,]*\d)/i)));
  poner("Condición de pago", tomar(t, /(\d+\s+days\s+from\s+B\/L\s+date)/i));
  return { clasificacion: "Factura comercial", datos, hallazgos: [], legible: true };
}

function analizarListaEmpaque(t: string): AnalisisDocumento {
  const datos: Record<string, string> = {};
  const hallazgos: HallazgoDocumento[] = [];
  const contenedores = [...new Set(t.match(/\b[A-Z]{4}\d{7}\b/g) ?? [])];
  if (contenedores.length) {
    datos["Contenedores"] = contenedores.join(", ");
    for (const c of contenedores)
      hallazgos.push({ campo: "contenedor", valor: c, evidencia: evid(t, c) });
  }
  const lotes = [...new Set(t.match(/\b\d{14}\b/g) ?? [])];
  if (lotes.length) datos["Lotes del fabricante"] = lotes.join(", ");
  return { clasificacion: "Lista de empaque", datos, hallazgos, legible: true };
}

function analizarSeguro(t: string): AnalisisDocumento {
  const datos: Record<string, string> = {};
  const ref = tomar(t, /Certificate of Insurance Reference No\.?\s*:?\s*([A-Z0-9-]{6,})/i);
  if (ref) datos["Certificado No."] = ref;
  return { clasificacion: "Certificado de seguro", datos, hallazgos: [], legible: true };
}

/** Carta del proveedor a la DIAN sobre el precio negociado: trae BL, factura y arribo. */
function analizarCertificacionPrecios(t: string): AnalisisDocumento {
  const datos: Record<string, string> = {};
  const hallazgos: HallazgoDocumento[] = [];
  const s = sinEspacios(t);
  const bl = /conelBL(?:No\.?)?([A-Z0-9]{8,20}?)[,.;]/i.exec(s)?.[1]?.toUpperCase();
  if (bl) {
    datos["BL"] = bl;
    hallazgos.push({ campo: "bl", valor: bl, evidencia: null });
  }
  const factura = /FacturaNo\.?(\d{3,15})/i.exec(s)?.[1];
  if (factura) datos["Factura No."] = factura;
  const a = /fechadearribo.{0,40}?el(\d{1,2})de([a-z]+?)de(\d{4})/i.exec(s);
  const mes = a ? MESES[a[2].toLowerCase()] : undefined;
  if (a && mes) {
    const eta = `${a[3]}-${mes}-${a[1].padStart(2, "0")}`;
    datos["Arribo estimado"] = eta;
    hallazgos.push({ campo: "eta", valor: eta, evidencia: null });
  }
  return { clasificacion: "Certificación de precios", datos, hallazgos, legible: true };
}

function analizarSoporteProveedor(t: string): AnalisisDocumento | null {
  const inicio = encabezado(t);
  const todo = sinEspacios(t).toUpperCase();
  if (inicio.includes("CERTIFICATEOFANALYSIS")) return analizarCoa(t);
  if (inicio.includes("CERTIFICATEOFORIGIN") || inicio.includes("CERTIFICADODEORIGEN"))
    return { clasificacion: "Certificado de origen", datos: {}, hallazgos: [], legible: true };
  if (inicio.includes("INSURANCECERTIFICATE") || inicio.includes("CERTIFICATEOFINSURANCE"))
    return analizarSeguro(t);
  if (todo.includes("HACEMOSCONSTAR") && todo.includes("NEGOCIACI") && todo.includes("DIAN"))
    return analizarCertificacionPrecios(t);
  if (esFacturaProveedor(t)) return analizarFacturaProveedor(t);
  if (todo.includes("PACKINGLIST") && todo.includes("NETWEIGHT") && todo.includes("GROSS"))
    return analizarListaEmpaque(t);
  return null;
}

/*
 * Formatos recurrentes de la naviera, el banco, la agencia de aduanas y la reserva. Solo se
 * identifican y se muestran sus datos: no crean pagos, hitos ni fechas.
 */
const identificado = (
  clasificacion: ClasificacionDocumento,
  datos: Record<string, string | null>,
): AnalisisDocumento => ({
  clasificacion,
  datos: Object.fromEntries(Object.entries(datos).filter((e): e is [string, string] => !!e[1])),
  hallazgos: [],
  legible: true,
});

function analizarOtrosFormatos(t: string): AnalisisDocumento | null {
  // Factura de cargos de la línea naviera (formato Maersk).
  if (/Numero de Factura \d+/i.test(t) && /Service provider/i.test(t) && /N[uú]mero de BL/i.test(t))
    return identificado("Factura de naviera", {
      "Factura No.": tomar(t, /Numero de Factura (\d+)/i),
      BL: tomar(t, /N[uú]mero de BL ([A-Z0-9]{8,20})\b/i),
      "Total a pagar (COP)": tomar(t, /Total a pagar COP ([\d,]+)/i),
      Contenedores: [...new Set(t.match(/\b[A-Z]{4}\d{7}\b/g) ?? [])].join(", ") || null,
    });
  // Pago por lotes consultado en la banca empresarial.
  if (/Pago Proveedores por Lotes/i.test(t) && /Valor total del Lote/i.test(t)) {
    const lote = /\b(VALIDADO|EJECUT ?ADO) OK ([\d,]+\.\d{2})/i.exec(t);
    return identificado("Soporte de pago a terceros", {
      "Valor (COP)": lote?.[2] ?? null,
      Destinatario: tomar(t, /Cuenta de (?:Ahorros|Corriente) (.+?) Traslados/i),
      "Estado en el banco": lote ? lote[1].replace(" ", "").toUpperCase() : null,
    });
  }
  // Comprobante PSE de un pago al terminal portuario u otro proveedor.
  if (/Valor Pagado ?: ?\$/i.test(t) && /[UÚ]nico de Seguimiento/i.test(t))
    return identificado("Soporte de pago a terceros", {
      "Valor (COP)": tomar(t, /Valor Pagado ?: ?\$ ?([\d,]+\.\d{2})/i),
      Destinatario: tomar(t, /Empresa ?: (.+?) Factura No/i),
    });
  if (/Certificaci[oó]n de Pagos a Terceros/i.test(t))
    return identificado("Certificación de pagos a terceros", {
      "Factura No.": tomar(t, /Factura: (\d+)/i),
      DO: tomar(t, /\bDO: (\d{8}-\d)/),
      "Total (COP)": tomar(t, /([\d,]+\.\d{2}) Total general/i),
    });
  if (/SOLICITUD DE ANTICIPO/i.test(t) && /TOTAL ANTICIPO/i.test(t))
    return identificado("Solicitud de anticipo", {
      BL: tomar(t, /DCTO DE TRANSPORTE: ([A-Z0-9]{8,20})\b/i),
      "Total anticipo (COP)": tomar(t, /\$ ?([\d.]+) ?TOTAL ANTICIPO/i),
    });
  const borrador = /\bDO: (\d{8}-\d) DI: (\d+) DAV: \d+/.exec(t);
  if (borrador)
    return identificado("Borrador de declaración", { DO: borrador[1], DI: borrador[2] });
  if (/BOOKING CONFIRMATION/i.test(t) && /Booking Number/i.test(t)) {
    const dia = (f: string | null) =>
      f ? `${f.slice(0, 4)}-${f.slice(4, 6)}-${f.slice(6)}` : null;
    return identificado("Reserva de naviera (booking)", {
      Reserva: tomar(t, /Booking Number ?: ([A-Z0-9]{6,})/i),
      "Zarpe previsto": dia(tomar(t, /ETD ?: (\d{8})/i)),
      "Arribo previsto en la reserva": dia(tomar(t, /ETA ?: (\d{8})/i)),
    });
  }
  // Datos de una cuenta para pagar. No se copian números de cuenta a los datos visibles.
  if (/account number/i.test(t) && /routing number|SWIFT/i.test(t) && /This letter/i.test(t))
    return identificado("Certificación bancaria", {
      Banco: tomar(t, /Bank name and address: ([^,]+),/i),
    });
  return null;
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
  if (/CONTRATO\s+COMODATO/i.test(texto) && /ELEMENTOS\s+DE\s+TRANSPORTE/i.test(texto))
    return analizarComodato(texto);
  if (
    /(Comprobante|Pago exitoso|N[uú]mero del registro|Valor del Pago)/i.test(texto) &&
    /(Pago exitoso|Exitoso)/i.test(texto)
  )
    return analizarPago(texto);
  if (/Single Customer Cre?dt Transfer|FIN\s+103\b/i.test(texto) && /32A\s*:/.test(texto))
    return analizarSwift(texto, textoCrudo);
  const sello = /Fecha efectiva de la transacci[oó]n/i.test(texto) ? SELLO_BANCO.exec(texto) : null;
  if (sello) return analizarReciboDian(texto, sello);
  const soporte = analizarSoporteProveedor(texto);
  if (soporte) return soporte;
  const otro = analizarOtrosFormatos(texto);
  if (otro) return otro;
  return { clasificacion: "Documento de correo", datos: {}, hallazgos: [], legible: true };
}
