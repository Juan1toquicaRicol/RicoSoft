import { htmlATexto } from "../../integrations/email/html-a-texto";
import type { TextoCorreo } from "./importaciones-avisos-correo";
import { createHash } from "crypto";
import { pedidosMencionados, type ReferenciasObservaciones } from "./importaciones-observaciones";
import type { EmailMessage } from "../../integrations/email/email-provider";
import { GoogleWorkspaceEmailProvider } from "../../integrations/email/google-workspace-email-provider";
import type {
  CampoExtraido,
  DocumentExtractionProvider,
} from "../../integrations/document-extraction/extraction-provider";
import {
  analizarDocumentoImportacion,
  type AnalisisDocumento,
} from "../../integrations/document-extraction/analizador-documentos-importacion";
import { extraerTextoPdf } from "../../integrations/document-extraction/pdf-text";
import { leerTablaEmbarqueProveedor } from "../../integrations/document-extraction/tabla-embarque-proveedor";
import type { FilaConFecha } from "./importaciones-tabla-proveedor";
import { RegexDocumentExtractionProvider } from "../../integrations/document-extraction/regex-extraction-provider";

/**
 * Búsqueda GENERAL (sin filtrar por etiqueta) en el buzón elegido en la orden,
 * para encontrar la documentación con la que se puede hacer tracking.
 *
 * Salvaguardas:
 * - la consulta de Gmail se arma solo con identificadores de la orden (código,
 *   número, BL, booking, contenedor y proveedor); nunca navega el buzón libremente;
 * - el llamador solo la invoca para buzones APROBADOS/ACTIVOS por Sistemas;
 * - solo lectura del buzón. Los adjuntos que pertenecen a la importación se
 *   DEVUELVEN como candidatos (con su análisis); quien llama decide guardarlos;
 * - un documento solo aporta datos si CONCUERDA con la orden (ver
 *   `documentoConcuerda`); los demás se descartan;
 * - topes de mensajes, adjuntos, tamaño y tiempo.
 */

export const MAX_MENSAJES_BUSQUEDA = 30;
const MAX_ADJUNTOS_BUSQUEDA = 30;
/** Mismo tope que la subida manual de documentos (upload.middleware). */
const MAX_BYTES_ADJUNTO = 10 * 1024 * 1024;
const MAX_BYTES_TOTAL_CANDIDATOS = 40 * 1024 * 1024;
/** Imágenes más pequeñas suelen ser firmas/logos de correo, no documentos. */
const MIN_BYTES_IMAGEN_DOCUMENTO = 80 * 1024;
const MIMES_IMAGEN = new Set(["image/png", "image/jpeg", "image/webp"]);
const MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const MIME_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
/** Excel/Word (.xlsx/.docx): se adjuntan sin análisis de contenido; el contenido real se valida al guardar. */
const mimeOffice = (mimeType: string, nombre: string): string | null =>
  /\.xlsx$/i.test(nombre) || mimeType === MIME_XLSX
    ? MIME_XLSX
    : /\.docx$/i.test(nombre) || mimeType === MIME_DOCX
      ? MIME_DOCX
      : null;
const TIMEOUT_BUSQUEDA_MS = 60_000;
const DIAS_ANTES_DE_LA_ORDEN = 30;
/** Con identificadores exactos se mira más atrás: la orden suele registrarse después del embarque. */
const DIAS_ANTES_CON_IDENTIFICADORES = 180;
const LARGO_MIN_REFERENCIA = 6;
const LARGO_MAX_EVIDENCIA = 200;

const CAMPOS_UTILES = new Set([
  "bl",
  "awb",
  "contenedor",
  "naviera",
  "eta",
  "etd",
  "puertoOrigen",
  "puertoDestino",
]);

export interface OrdenParaBusqueda {
  codigo: string | null;
  numeroOrden: string;
  fechaOrden: Date;
  proveedorExtranjero: string;
  /** Ítems de la orden: sus códigos ayudan a reconocer los documentos de ESTA compra. */
  items?: ItemParaBusqueda[];
  /** Referencias (BL, contenedores, factura, "IMP Pnnn") leídas de las observaciones de Siesa. */
  referencias?: ReferenciasObservaciones;
}

export interface ItemParaBusqueda {
  descripcion: string;
  referencia: string | null;
  referenciaProveedor: string | null;
}

export interface LoteParaBusqueda {
  blAwb: string;
  contenedor: string | null;
  booking: string | null;
}

export interface HallazgoGmail {
  campo: string;
  valor: string;
  evidencia: string | null;
}

export interface MensajeRevisado {
  fecha: string;
  remitente: string;
  asunto: string;
  adjuntos: number;
  concuerda: boolean;
}

export interface GrupoHallazgos {
  fecha: string;
  remitente: string;
  asunto: string;
  hallazgos: HallazgoGmail[];
}

/** Adjunto de un correo que pertenece a la importación y puede guardarse en ella. */
export interface AdjuntoCandidato {
  /** Message-ID RFC 5322 del correo de origen. */
  mensajeId: string;
  remitente: string;
  asunto: string;
  fecha: string;
  nombre: string;
  mime: string;
  contenido: Buffer;
  sha256: string;
  /** null en imágenes (no hay texto que leer sin OCR). */
  analisis: AnalisisDocumento | null;
  /** El correo (incluido lo que cita) enumera varios pedidos: un pago suyo no es solo de este. */
  pagoCompartido?: boolean;
}

const REF_PEDIDO = String.raw`(?:P\d{3,4}(?:-\d+)?|(?!20\d\d\b)\d{4}(?:-\d+)?\b)`;
const LISTA_DE_PEDIDOS = new RegExp(
  String.raw`\bIMP(?:TA)?\b[\s>:]*${REF_PEDIDO}(?:(?:[\s>,/]|\by\b|-(?=\s))+${REF_PEDIDO})+`,
  "i",
);

/** "IMP P452 P451-4 P451-3" o "IMP 1637 1638": el texto trata varios pedidos juntos. */
export function enumeraVariosPedidos(texto: string): boolean {
  return LISTA_DE_PEDIDOS.test(texto);
}

export interface AdjuntoOmitido {
  nombre: string;
  asunto: string;
  remitente: string;
  motivo: string;
}

export interface ResultadoBusquedaGmail {
  consulta: string;
  mensajes: MensajeRevisado[];
  /** Adjuntos que pertenecen a la importación (PDF/imagen), sin duplicar el mismo contenido. */
  adjuntos: AdjuntoCandidato[];
  /** Adjuntos de correos relacionados que NO se tomaron, con el motivo. */
  omitidos: AdjuntoOmitido[];
  hallazgos: HallazgoGmail[];
  /** Hallazgos de cada correo que concuerda, para ofrecer un candidato por correo. */
  grupos: GrupoHallazgos[];
  /** Filas de tablas de embarque escritas en el cuerpo de los correos, por BL de la orden. */
  tablas?: FilaConFecha[];
  /** Texto propio de cada correo de ESTA orden, para leer sus novedades con IA. No se guarda. */
  textos?: TextoCorreo[];
}

const normalizar = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");
/** Solo caracteres seguros en una consulta de Gmail (sin operadores ni comillas). */
const saneaTermino = (v: string) =>
  v
    .replace(/[^A-Za-z0-9._\-/ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function fechaGmail(fecha: Date): string {
  const y = fecha.getUTCFullYear();
  const m = String(fecha.getUTCMonth() + 1).padStart(2, "0");
  const d = String(fecha.getUTCDate()).padStart(2, "0");
  return `${y}/${m}/${d}`;
}

const PATRON_CODIGO = /[A-Za-z]+\d+[A-Za-z0-9]*|\d+[A-Za-z]+[A-Za-z0-9]*/g;

/** Códigos que identifican los ítems (referencias y tokens alfanuméricos de la descripción, ej. LLB1918). */
export function codigosDeItems(items: ItemParaBusqueda[] = []): string[] {
  const codigos = new Map<string, string>();
  const agregar = (crudo: string | null | undefined) => {
    const limpio = crudo ? saneaTermino(crudo) : "";
    if (normalizar(limpio).length >= 5) codigos.set(normalizar(limpio), limpio);
  };
  for (const item of items) {
    agregar(item.referencia);
    agregar(item.referenciaProveedor);
    for (const t of item.descripcion.match(PATRON_CODIGO) ?? []) agregar(t);
  }
  return [...codigos.values()];
}

/** Identificadores de las notas de Siesa útiles para buscar y reconocer correos. */
function referenciasDeNotas(r?: ReferenciasObservaciones): string[] {
  if (!r) return [];
  const pedidos = r.pedidos.map((p) => `IMP ${p}`);
  return [...r.bls, ...r.contenedores, ...r.facturas, ...r.referenciasImp, ...pedidos];
}

/** true si el texto nombra pedidos y ninguno es el de esta orden: es de otra importación. */
export function esDeOtroPedido(texto: string, referencias?: ReferenciasObservaciones): boolean {
  const propios = referencias?.pedidos ?? [];
  if (propios.length === 0) return false;
  const mencionados = pedidosMencionados(texto);
  return mencionados.length > 0 && !mencionados.some((p) => propios.includes(p));
}

/** La orden trae identificadores propios de Siesa con los que reconocer sus correos. */
function tieneIdentificadores(r?: ReferenciasObservaciones): boolean {
  return Boolean(
    r && (r.pedidos.length || r.bls.length || r.contenedores.length || r.facturas.length),
  );
}

/** Compara BL ignorando el prefijo de naviera ("MAEU200000046" = "200000046"). */
export function mismoBl(a: string, b: string): boolean {
  const [x, y] = [normalizar(a), normalizar(b)];
  return x === y || (Math.min(x.length, y.length) >= 8 && (x.endsWith(y) || y.endsWith(x)));
}

/** Texto escrito en el propio mensaje, sin lo citado de correos anteriores. */
function textoSinCitas(texto: string): string {
  const lineas = texto.split(/\r?\n/);
  const corte = lineas.findIndex((l) =>
    /^\s*(>|De:\s|From:\s|(El|On)\s.+(escribi[oó]|wrote):)/i.test(l),
  );
  return (corte < 0 ? lineas : lineas.slice(0, corte)).join("\n");
}

/** Consulta de Gmail acotada a la orden; null si no hay identificadores útiles. */
export function construirConsultaGmail(
  orden: OrdenParaBusqueda,
  lotes: LoteParaBusqueda[],
): string | null {
  // Con identificadores de Siesa se busca solo por ellos: el proveedor y el producto traen los
  // correos de otros pedidos y agotan el tope de mensajes antes de llegar a los de este.
  const genericos = tieneIdentificadores(orden.referencias)
    ? []
    : [orden.proveedorExtranjero.slice(0, 40), ...codigosDeItems(orden.items)];
  const crudos = [
    orden.codigo,
    orden.numeroOrden,
    ...genericos,
    ...lotes.flatMap((l) => [l.blAwb, l.booking, l.contenedor]),
    ...referenciasDeNotas(orden.referencias),
  ];
  const terminos = new Map<string, string>();
  for (const crudo of crudos) {
    const limpio = crudo ? saneaTermino(crudo) : "";
    if (limpio.length < 4) continue;
    terminos.set(limpio.toLowerCase(), limpio);
  }
  if (terminos.size === 0) return null;
  const dias = tieneIdentificadores(orden.referencias)
    ? DIAS_ANTES_CON_IDENTIFICADORES
    : DIAS_ANTES_DE_LA_ORDEN;
  const desde = new Date(orden.fechaOrden.getTime() - dias * 86_400_000);
  const oR = [...terminos.values()].map((t) => `"${t}"`).join(" OR ");
  return `(${oR}) after:${fechaGmail(desde)}`;
}

/**
 * Un documento concuerda con la orden si trae el BL/booking/contenedor de uno de
 * sus embarques o menciona el código/número de la orden. El proveedor solo sirve
 * para encontrar correos; por sí solo NO basta para aplicar datos.
 */
export function documentoConcuerda(
  campos: Array<Pick<CampoExtraido, "campo" | "valor">>,
  texto: string,
  orden: Pick<OrdenParaBusqueda, "codigo" | "numeroOrden" | "referencias"> & {
    proveedorExtranjero?: string;
  },
  lotes: LoteParaBusqueda[],
  opciones: { aceptarProveedor?: boolean; codigosItems?: string[] } = {},
): boolean {
  // Un texto que nombra otro pedido no es de esta orden, aunque comparta proveedor o producto.
  if (esDeOtroPedido(texto, orden.referencias)) return false;
  const pedidosPropios = orden.referencias?.pedidos ?? [];
  if (pedidosMencionados(texto).some((p) => pedidosPropios.includes(p))) return true;

  const refsLote = lotes
    .flatMap((l) => [l.blAwb, l.booking, l.contenedor])
    .map((v) => (v ? normalizar(v) : ""))
    .filter((v) => v.length >= LARGO_MIN_REFERENCIA);
  const refsOrden = [orden.codigo, orden.numeroOrden]
    .map((v) => (v ? normalizar(v) : ""))
    .filter((v) => v.length >= LARGO_MIN_REFERENCIA);

  // Referencias de las notas de Siesa: BL, contenedores y "IMP Pnnn" (identificadores
  // propios de esta orden). La factura exige coincidencia exacta de token (es numérica).
  const notas = orden.referencias;
  const refsNotas = notas
    ? [...notas.bls, ...notas.contenedores, ...notas.referenciasImp]
        .map(normalizar)
        .filter((v) => v.length >= LARGO_MIN_REFERENCIA)
    : [];
  refsLote.push(...refsNotas);
  const textoMayus = texto.toUpperCase();
  const facturaPresente = (notas?.facturas ?? []).some((f) =>
    new RegExp(`(?<![A-Z0-9])${f.replace(/[^A-Z0-9-]/g, "")}(?![A-Z0-9])`).test(textoMayus),
  );
  if (facturaPresente) return true;

  const valoresIdentificadores = campos
    .filter((c) => c.campo === "bl" || c.campo === "awb" || c.campo === "contenedor")
    .map((c) => normalizar(c.valor));
  if (valoresIdentificadores.some((v) => refsLote.includes(v))) return true;

  const textoNorm = normalizar(texto);
  if ([...refsLote, ...refsOrden].some((ref) => textoNorm.includes(ref))) return true;

  // Con identificadores de Siesa, ser del mismo proveedor y producto NO basta: el proveedor
  // despacha varios pedidos parecidos a la vez.
  if (tieneIdentificadores(orden.referencias)) return false;

  // Solo para PROPONER un embarque cuando la orden aún no tiene ninguno (una
  // persona elige y confirma): el documento debe ser del proveedor Y, si la orden
  // tiene códigos de ítem, mencionar alguno (el proveedor suele enviar varios
  // embarques; el producto ayuda a reconocer los de esta compra).
  if (opciones.aceptarProveedor && orden.proveedorExtranjero) {
    const palabras = orden.proveedorExtranjero.split(/\s+/).map(normalizar).filter(Boolean);
    const marca = palabras.find((w) => w.length >= 5) ?? null;
    const completo = normalizar(orden.proveedorExtranjero);
    const esDelProveedor =
      (completo.length >= LARGO_MIN_REFERENCIA && textoNorm.includes(completo)) ||
      (marca !== null && textoNorm.includes(marca)) ||
      campos.some((c) => {
        if (c.campo !== "nombreProveedor") return false;
        const v = normalizar(c.valor);
        return v.length >= LARGO_MIN_REFERENCIA && (v.includes(completo) || completo.includes(v));
      });
    if (!esDelProveedor) return false;
    const codigos = (opciones.codigosItems ?? []).map(normalizar).filter((c) => c.length >= 5);
    return codigos.length === 0 || codigos.some((c) => textoNorm.includes(c));
  }
  return false;
}

/** Identificadores estrictos a partir de texto libre (asunto/cuerpo): evita basura. */
const CAMPOS_TEXTO_LIBRE = new Set(["bl", "awb", "contenedor", "eta", "etd"]);

function filtrarCampos(campos: CampoExtraido[], textoLibre: boolean): CampoExtraido[] {
  return campos.filter((c) => {
    if (!CAMPOS_UTILES.has(c.campo)) return false;
    if (textoLibre && !CAMPOS_TEXTO_LIBRE.has(c.campo)) return false;
    // Un BL/AWB real lleva al menos un dígito ("cuenta", "COLOMBIA" no lo son).
    if ((c.campo === "bl" || c.campo === "awb") && !/\d/.test(c.valor)) return false;
    return true;
  });
}

export interface OpcionesBusquedaGmail {
  crearProveedor?: (
    buzon: string,
  ) => Pick<GoogleWorkspaceEmailProvider, "buscarMensajes" | "getAttachmentContent">;
  extractor?: DocumentExtractionProvider;
  /** Texto de un PDF, solo para comprobar concordancia (ej. un código de ítem). */
  leerTextoPdf?: (contenido: Buffer) => Promise<string>;
  /** Reemplaza los topes por defecto (mensajes, adjuntos, tamaño total y tiempo). */
  limites?: Partial<LimitesBusqueda>;
}

export interface LimitesBusqueda {
  mensajes: number;
  adjuntos: number;
  bytesTotales: number;
  tiempoMs: number;
}

/**
 * Topes de la revisión automática, que corre sin nadie esperando: un pedido real puede
 * tener cerca de 200 correos entre proveedor, agencia de aduanas y puerto. La consulta
 * desde la pantalla conserva los topes cortos para responder rápido.
 */
export const LIMITES_REVISION_COMPLETA: LimitesBusqueda = {
  mensajes: 200,
  adjuntos: 300,
  bytesTotales: 100 * 1024 * 1024,
  tiempoMs: 300_000,
};

const LARGO_MAX_TEXTO_PDF = 30_000;
const textoDePdf = async (contenido: Buffer) =>
  (await extraerTextoPdf(contenido)).textoCompleto.slice(0, LARGO_MAX_TEXTO_PDF);

export async function buscarHallazgosEnGmail(
  buzon: string,
  orden: OrdenParaBusqueda,
  lotes: LoteParaBusqueda[],
  opciones: OpcionesBusquedaGmail = {},
): Promise<ResultadoBusquedaGmail | null> {
  const consulta = construirConsultaGmail(orden, lotes);
  if (!consulta) return null;

  const proveedor = (opciones.crearProveedor ?? ((b) => new GoogleWorkspaceEmailProvider(b)))(
    buzon,
  );
  const extractor = opciones.extractor ?? new RegexDocumentExtractionProvider();
  const limites: LimitesBusqueda = {
    mensajes: MAX_MENSAJES_BUSQUEDA,
    adjuntos: MAX_ADJUNTOS_BUSQUEDA,
    bytesTotales: MAX_BYTES_TOTAL_CANDIDATOS,
    tiempoMs: TIMEOUT_BUSQUEDA_MS,
    ...opciones.limites,
  };
  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), limites.tiempoMs);

  try {
    const mensajes: EmailMessage[] = await proveedor.buscarMensajes(
      consulta,
      limites.mensajes,
      controlador.signal,
    );
    const revisados: MensajeRevisado[] = [];
    const hallazgos: HallazgoGmail[] = [];
    let adjuntosLeidos = 0;

    const codigosItems = codigosDeItems(orden.items);
    const leerTextoPdf = opciones.leerTextoPdf ?? textoDePdf;
    const grupos: GrupoHallazgos[] = [];
    const tablas: FilaConFecha[] = [];
    const textos: TextoCorreo[] = [];

    const adjuntos: AdjuntoCandidato[] = [];
    const omitidos: AdjuntoOmitido[] = [];
    const hashesVistos = new Set<string>();
    // Al responder o reenviar, los hilos repiten los mismos archivos: se descargan una sola vez.
    const archivosTomados = new Set<string>();
    let bytesCandidatos = 0;

    for (const msg of mensajes) {
      for (const lote of lotes) {
        const fila = leerTablaEmbarqueProveedor(msg.bodyText ?? "", lote.blAwb, msg.date);
        if (fila) tablas.push({ ...fila, fechaCorreo: msg.date.toISOString() });
      }
      const campos: CampoExtraido[] = [];
      const camposTexto: CampoExtraido[] = [];
      let textoDocumentos = "";
      const libre = `${msg.subject}\n${(msg.bodyText ?? "").slice(0, 6000)}`;
      if (extractor.puedeProcesar("text/plain")) {
        const r = await extractor.extraer(Buffer.from(libre, "utf-8"), "text/plain");
        camposTexto.push(...filtrarCampos(r.campos, true));
        campos.push(...camposTexto);
      }
      // Concordancia ESTRICTA del correo (sin aceptar solo al proveedor): decide qué
      // adjuntos se guardan en la importación.
      // Lo que el correo dice de sí mismo manda sobre lo que cita: un aviso de otro pedido
      // puede arrastrar abajo una tabla de itinerarios donde también aparece este.
      const textoPropio = `${msg.subject}\n${textoSinCitas(msg.bodyText ?? "")}`;
      const concuerdaMensaje =
        !esDeOtroPedido(textoPropio, orden.referencias) &&
        documentoConcuerda(
          camposTexto.map((c) => ({ campo: c.campo, valor: c.valor })),
          `${msg.from}\n${libre}`,
          orden,
          lotes,
        );
      // Un correo que reporta varios pedidos a la vez no dice de cuál es cada adjunto.
      const variosPedidos = pedidosMencionados(textoPropio).length > 1;
      if (concuerdaMensaje && !variosPedidos) {
        textos.push({
          mensajeId: msg.providerMessageId,
          fecha: msg.date,
          asunto: msg.subject,
          texto: textoSinCitas(
            msg.bodyText?.trim() ? msg.bodyText : htmlATexto(msg.bodyHtml ?? ""),
          ),
        });
      }
      const pagoCompartido = enumeraVariosPedidos(`${msg.subject}\n${msg.bodyText ?? ""}`);
      const omitir = (nombre: string, motivo: string) => {
        if (concuerdaMensaje) {
          omitidos.push({ nombre, asunto: msg.subject, remitente: msg.from, motivo });
        }
      };
      const pendientes: Array<{ adj: EmailMessage["attachments"][number]; esPdf: boolean }> = [];

      for (const adj of msg.attachments) {
        const nombre = adj.filename || "adjunto";
        const esPdf = adj.mimeType === "application/pdf" || /\.pdf$/i.test(nombre);
        const esImagen = MIMES_IMAGEN.has(adj.mimeType);
        const esOffice = !esPdf && !esImagen && mimeOffice(adj.mimeType, nombre) !== null;
        if (!esPdf && !esImagen && !esOffice) {
          omitir(
            nombre,
            "Tipo de archivo no permitido en documentos (solo PDF, PNG, JPG, WEBP, Excel y Word).",
          );
          continue;
        }
        if (esImagen && (adj.size < MIN_BYTES_IMAGEN_DOCUMENTO || /^image\d+\./i.test(nombre))) {
          continue; // firma/logo del correo: ni se lista
        }
        if (adj.size > MAX_BYTES_ADJUNTO) {
          omitir(nombre, "Supera el tamaño máximo de 10 MB.");
          continue;
        }
        if (archivosTomados.has(`${nombre}|${adj.size}`)) continue;
        if (adjuntosLeidos >= limites.adjuntos) {
          omitir(nombre, "Se alcanzó el tope de adjuntos revisados en una consulta.");
          continue;
        }
        pendientes.push({ adj, esPdf: esPdf && !esImagen });
      }

      for (const { adj, esPdf } of pendientes) {
        const nombre = adj.filename || "adjunto";
        adjuntosLeidos++;
        let contenido: Buffer;
        try {
          contenido = await proveedor.getAttachmentContent(
            msg.providerMessageId,
            adj.providerAttachmentId,
            controlador.signal,
          );
        } catch {
          omitir(nombre, "No fue posible descargarlo del correo.");
          continue;
        }
        let analisis: AnalisisDocumento | null = null;
        let camposAdj: CampoExtraido[] = [];
        let textoAdj = "";
        let pdfValido = true;
        if (esPdf) {
          pdfValido = contenido.subarray(0, 5).toString("latin1") === "%PDF-";
          try {
            textoAdj = await leerTextoPdf(contenido);
          } catch {
            textoAdj = "";
          }
          analisis = analizarDocumentoImportacion(textoAdj);
          try {
            camposAdj = filtrarCampos(
              (await extractor.extraer(contenido, "application/pdf")).campos,
              false,
            );
          } catch {
            camposAdj = [];
          }
          for (const h of analisis.hallazgos) {
            if (!CAMPOS_UTILES.has(h.campo)) continue;
            if (
              camposAdj.some(
                (c) => c.campo === h.campo && normalizar(c.valor) === normalizar(h.valor),
              )
            )
              continue;
            camposAdj.push({
              campo: h.campo,
              valor: h.valor,
              evidencia: h.evidencia,
            } as CampoExtraido);
          }
          campos.push(...camposAdj);
          textoDocumentos += `\n${textoAdj}`;
        }
        // Un adjunto pertenece a la importación si el correo la menciona o si el propio
        // documento (nombre/contenido) trae sus identificadores.
        const concuerdaAdjunto =
          esPdf &&
          documentoConcuerda(
            camposAdj.map((c) => ({ campo: c.campo, valor: c.valor })),
            `${nombre}\n${textoAdj}`,
            orden,
            lotes,
          );
        const blDocumento =
          analisis?.datos["BL"] ?? analisis?.datos["Documento de transporte (BL)"];
        const blsOrden = [...(orden.referencias?.bls ?? []), ...lotes.map((l) => l.blAwb)];
        const esAjeno =
          esDeOtroPedido(`${nombre}\n${textoAdj}`, orden.referencias) ||
          Boolean(blDocumento && blsOrden.length && !blsOrden.some((b) => mismoBl(b, blDocumento)));
        if (esAjeno) {
          omitidos.push({
            nombre,
            asunto: msg.subject,
            remitente: msg.from,
            motivo: "Es de otro pedido o embarque.",
          });
          continue;
        }
        if (!concuerdaAdjunto && (!concuerdaMensaje || variosPedidos)) {
          // El correo apareció en la búsqueda pero este archivo no menciona la importación.
          omitidos.push({
            nombre,
            asunto: msg.subject,
            remitente: msg.from,
            motivo: "No menciona esta importación (puede ser de otra).",
          });
          continue;
        }
        if (!pdfValido) {
          omitidos.push({
            nombre,
            asunto: msg.subject,
            remitente: msg.from,
            motivo: "El archivo no es un PDF válido.",
          });
          continue;
        }
        // Un PDF sin texto legible igualmente se adjunta (su análisis indica que requiere OCR).
        const sha256 = createHash("sha256").update(contenido).digest("hex");
        if (hashesVistos.has(sha256)) continue;
        if (bytesCandidatos + contenido.length > limites.bytesTotales) {
          omitidos.push({
            nombre,
            asunto: msg.subject,
            remitente: msg.from,
            motivo: "Se alcanzó el tope de tamaño total por consulta; vuelve a consultar.",
          });
          continue;
        }
        hashesVistos.add(sha256);
        archivosTomados.add(`${nombre}|${adj.size}`);
        bytesCandidatos += contenido.length;
        adjuntos.push({
          mensajeId: msg.messageId,
          remitente: msg.from,
          asunto: msg.subject,
          fecha: msg.date.toISOString(),
          nombre,
          mime: esPdf ? "application/pdf" : (mimeOffice(adj.mimeType, nombre) ?? adj.mimeType),
          contenido,
          sha256,
          analisis,
          ...(pagoCompartido ? { pagoCompartido } : {}),
        });
      }

      const concuerda = documentoConcuerda(
        campos.map((c) => ({ campo: c.campo, valor: c.valor })),
        `${msg.from}\n${libre}\n${textoDocumentos}`,
        orden,
        lotes,
        { aceptarProveedor: lotes.length === 0, codigosItems },
      );
      revisados.push({
        fecha: msg.date.toISOString(),
        remitente: msg.from,
        asunto: msg.subject,
        adjuntos: msg.attachments.length,
        concuerda,
      });
      if (!concuerda) continue;
      const delMensaje: HallazgoGmail[] = campos.map((c) => ({
        campo: c.campo,
        valor: c.valor,
        evidencia: c.evidencia ? c.evidencia.slice(0, LARGO_MAX_EVIDENCIA) : null,
      }));
      hallazgos.push(...delMensaje);
      grupos.push({
        fecha: msg.date.toISOString(),
        remitente: msg.from,
        asunto: msg.subject,
        hallazgos: delMensaje,
      });
    }
    return {
      consulta,
      mensajes: revisados,
      adjuntos,
      omitidos,
      hallazgos,
      grupos,
      tablas,
      textos,
    };
  } finally {
    clearTimeout(temporizador);
  }
}
