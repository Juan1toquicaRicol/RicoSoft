import { getSiesaPool } from "../../config/siesa";

/**
 * Datos de la factura electrónica que Siesa guarda al certificarla ante la DIAN
 * (t305_co_cfd, ligada a la factura por f305_rowid_docto + f305_id_cia). La columna
 * f305_xml_cfd es la respuesta corta del certificador (<Certificado .../>): CUFE, el
 * texto del QR, estado y mensaje. NO trae el UBL completo ni el PDF.
 * Verificado en vivo (compañía 2, factura 805251). Solo lectura.
 */
export interface FacturaElectronicaSiesa {
  /** Respuesta del certificador: "EXITO" cuando se aceptó. */
  mensaje: string | null;
  rechazada: boolean;
  motivoRechazo: string | null;
  cufe: string | null;
  /** Número de la factura electrónica, p. ej. "FEV14147". */
  numero: string | null;
  fecha: string | null;
  hora: string | null;
  nitEmisor: string | null;
  nitAdquirente: string | null;
  valorFactura: number | null;
  valorIva: number | null;
  valorOtrosImpuestos: number | null;
  valorTotal: number | null;
  /** URL de consulta en la DIAN (la misma que codifica el QR). */
  urlQr: string | null;
}

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodificarEntidades(texto: string): string {
  return texto.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (todo, hex, dec, nombre) => {
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    if (dec) return String.fromCodePoint(parseInt(dec, 10));
    return ENTIDADES[nombre.toLowerCase()] ?? todo;
  });
}

function atributo(xml: string, nombre: string): string | null {
  const m = new RegExp(`\\s${nombre}="([^"]*)"`).exec(xml);
  return m ? decodificarEntidades(m[1]) : null;
}

const numero = (v: string | undefined): number | null => {
  if (v === undefined || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Interpreta el <Certificado .../> de t305. Devuelve null si no es un certificado legible. */
export function parsearCertificadoFe(
  xml: string | null | undefined,
): Partial<FacturaElectronicaSiesa> | null {
  if (!xml || !/<Certificado\b/.test(xml)) return null;
  const qr = new Map<string, string>();
  for (const linea of (atributo(xml, "qrdata") ?? "").split(/\r?\n/)) {
    const i = linea.indexOf(":");
    if (i > 0) qr.set(linea.slice(0, i).trim(), linea.slice(i + 1).trim());
  }
  return {
    mensaje: atributo(xml, "mensaje"),
    cufe: qr.get("CUFE") ?? atributo(xml, "UUID"),
    numero: qr.get("NumFac") ?? null,
    fecha: qr.get("FecFac") ?? null,
    hora: qr.get("HorFac") ?? null,
    nitEmisor: qr.get("NitFac") ?? null,
    nitAdquirente: qr.get("DocAdq") ?? null,
    valorFactura: numero(qr.get("ValFac")),
    valorIva: numero(qr.get("ValIva")),
    valorOtrosImpuestos: numero(qr.get("ValOtroIm")),
    valorTotal: numero(qr.get("ValTolFac")),
    urlQr: qr.get("QRCode") ?? null,
  };
}

/**
 * Factura electrónica de UNA factura de venta (por su id interno). La compañía viene del
 * tenant y se exige en la consulta. Null si Siesa no tiene registro de certificación.
 */
export async function leerFacturaElectronicaSiesa(
  ciaId: number,
  docRowId: number,
): Promise<FacturaElectronicaSiesa | null> {
  const pool = await getSiesaPool();
  const { recordset } = await pool.request().input("ciaId", ciaId).input("docRowId", docRowId)
    .query<{ xml: string | null; rechazo: number | null; motivo: string | null }>(`
      SELECT TOP 1 f305_xml_cfd AS xml, f305_ind_rechazo AS rechazo, f305_motivo_rechazo AS motivo
      FROM t305_co_cfd
      WHERE f305_id_cia = @ciaId AND f305_rowid_docto = @docRowId
      ORDER BY f305_rowid DESC
    `);
  const fila = recordset[0];
  const datos = fila ? parsearCertificadoFe(fila.xml) : null;
  if (!fila || !datos) return null;
  return {
    mensaje: null,
    cufe: null,
    numero: null,
    fecha: null,
    hora: null,
    nitEmisor: null,
    nitAdquirente: null,
    valorFactura: null,
    valorIva: null,
    valorOtrosImpuestos: null,
    valorTotal: null,
    urlQr: null,
    ...datos,
    rechazada: (fila.rechazo ?? 0) !== 0,
    motivoRechazo: fila.motivo?.trim() || null,
  };
}
