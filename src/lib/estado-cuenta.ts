import type { DocumentoCarteraSiesa } from "@/hooks/use-creditos";
import { money } from "@/lib/data";

/** Estado de cuenta de un cliente tal como lo devuelve GET /creditos/clientes/:id/cupo. */
export interface EstadoCuentaCliente {
  nombre?: string | null;
  nit?: string | null;
  cupoCredito: number;
  carteraTotal: number;
  carteraVencida: number;
  carteraDocumentos: number;
  pedidosPendientes: { cantidad: number; valor: number };
  cupoDisponible: number;
  bloqueadoCupo?: boolean;
  bloqueadoMora?: boolean;
  bloqueadoEstado?: boolean;
  documentos: DocumentoCarteraSiesa[];
}

const fechaCorta = (iso: string | null | undefined) =>
  // Las fechas de Siesa llegan a medianoche UTC: sin timeZone se verían un día antes.
  iso ? new Date(iso).toLocaleDateString("es-CO", { timeZone: "UTC" }) : "—";

export function numeroDocumentoCartera(d: DocumentoCarteraSiesa): string {
  const partes = [d.prefijo, d.consecutivo !== null ? String(d.consecutivo) : null].filter(Boolean);
  const base = partes.length > 0 ? partes.join("-") : "—";
  return (d.nroCuota ?? 0) > 1 ? `${base} (cuota ${d.nroCuota})` : base;
}

/** Filas de la tabla de documentos abiertos del estado de cuenta. */
export function filasDocumentosEstadoCuenta(documentos: DocumentoCarteraSiesa[]): string[][] {
  return documentos.map((d) => [
    d.tipoDocto ?? "—",
    numeroDocumentoCartera(d),
    fechaCorta(d.fecha),
    fechaCorta(d.vence),
    money(d.saldo),
    d.diasMora > 0 ? String(d.diasMora) : "—",
    d.estado,
  ]);
}

/** Parámetros que se pueden incluir en el estado de cartera descargado. */
export const PARAMETROS_ESTADO_CUENTA = [
  { clave: "cupoTotal", etiqueta: "Cupo total" },
  { clave: "carteraAbierta", etiqueta: "Cartera abierta" },
  { clave: "carteraVencida", etiqueta: "Cartera vencida" },
  { clave: "pedidosPendientes", etiqueta: "Pedidos pendientes" },
  { clave: "cupoDisponible", etiqueta: "Cupo disponible" },
  { clave: "bloqueos", etiqueta: "Bloqueos (cupo y mora)" },
  { clave: "documentos", etiqueta: "Detalle de documentos abiertos" },
] as const;

export type ParametroEstadoCuenta = (typeof PARAMETROS_ESTADO_CUENTA)[number]["clave"];
export type SeleccionEstadoCuenta = Record<ParametroEstadoCuenta, boolean>;

/** Por defecto se incluye todo. */
export const SELECCION_COMPLETA: SeleccionEstadoCuenta = {
  cupoTotal: true,
  carteraAbierta: true,
  carteraVencida: true,
  pedidosPendientes: true,
  cupoDisponible: true,
  bloqueos: true,
  documentos: true,
};

/** Título del PDF: ESTADO DE CARTERA {NOMBRE DEL CLIENTE}. */
export function tituloEstadoCuenta(e: Pick<EstadoCuentaCliente, "nombre">): string {
  return `ESTADO DE CARTERA ${(e.nombre ?? "CLIENTE").trim()}`.toUpperCase();
}

/** Resumen (etiqueta, valor) del estado de cartera, solo con los parámetros elegidos. */
export function resumenEstadoCuenta(
  e: EstadoCuentaCliente,
  seleccion: SeleccionEstadoCuenta = SELECCION_COMPLETA,
): [string, string][] {
  const si = (v?: boolean) => (v ? "Sí" : "No");
  const filas: [ParametroEstadoCuenta, string, string][] = [
    ["cupoTotal", "Cupo total", money(e.cupoCredito)],
    [
      "carteraAbierta",
      `Cartera abierta (${e.carteraDocumentos} documentos)`,
      money(e.carteraTotal),
    ],
    ["carteraVencida", "Cartera vencida", money(e.carteraVencida)],
    [
      "pedidosPendientes",
      `Pedidos pendientes (${e.pedidosPendientes.cantidad})`,
      money(e.pedidosPendientes.valor),
    ],
    ["cupoDisponible", "Cupo disponible", money(e.cupoDisponible)],
    ["bloqueos", "Bloqueado por cupo", si(e.bloqueadoCupo)],
    ["bloqueos", "Bloqueado por mora", si(e.bloqueadoMora)],
  ];
  return filas
    .filter(([clave]) => seleccion[clave])
    .map(([, etiqueta, valor]) => [etiqueta, valor]);
}

export function nombreArchivoEstadoCuenta(e: EstadoCuentaCliente, hoy = new Date()): string {
  const base = (e.nit || e.nombre || "cliente")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");
  return `estado-de-cartera-${base}-${hoy.toISOString().slice(0, 10)}.pdf`;
}

/** Genera y descarga el PDF del estado de cuenta (jsPDF, ya usado en las proformas). */
export async function descargarEstadoCuentaPdf(
  e: EstadoCuentaCliente,
  seleccion: SeleccionEstadoCuenta = SELECCION_COMPLETA,
): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const ancho = doc.internal.pageSize.getWidth();
  const alto = doc.internal.pageSize.getHeight();
  const margen = 40;
  let y = margen;

  doc.setFont("helvetica", "bold").setFontSize(16);
  const titulo = doc.splitTextToSize(tituloEstadoCuenta(e), ancho - margen * 2) as string[];
  doc.text(titulo, margen, y);
  y += 20 * titulo.length;
  doc.setFont("helvetica", "normal").setFontSize(10);
  if (e.nit) {
    doc.text(`NIT ${e.nit}`, margen, y);
    y += 14;
  }
  doc
    .setTextColor(100)
    .text(`Generado el ${new Date().toLocaleString("es-CO")} · Fuente: Siesa`, margen, y);
  doc.setTextColor(0);
  y += 22;

  for (const [etiqueta, valor] of resumenEstadoCuenta(e, seleccion)) {
    doc.setFont("helvetica", "normal").text(etiqueta, margen, y);
    doc.setFont("helvetica", "bold").text(valor, ancho - margen, y, { align: "right" });
    y += 15;
  }
  y += 12;

  const columnas = [
    { t: "Tipo", x: margen, a: "left" as const },
    { t: "Número", x: margen + 40, a: "left" as const },
    { t: "Fecha", x: margen + 150, a: "left" as const },
    { t: "Vence", x: margen + 215, a: "left" as const },
    { t: "Saldo", x: margen + 360, a: "right" as const },
    { t: "Mora", x: margen + 410, a: "right" as const },
    { t: "Estado", x: margen + 425, a: "left" as const },
  ];
  const encabezado = () => {
    doc.setFont("helvetica", "bold").setFontSize(9);
    for (const c of columnas) doc.text(c.t, c.x, y, { align: c.a });
    y += 4;
    doc.line(margen, y, ancho - margen, y);
    y += 12;
    doc.setFont("helvetica", "normal");
  };
  if (seleccion.documentos) {
    doc.setFont("helvetica", "bold").setFontSize(11).text("Documentos abiertos", margen, y);
    y += 16;
    encabezado();
    for (const fila of filasDocumentosEstadoCuenta(e.documentos)) {
      if (y > alto - margen) {
        doc.addPage();
        y = margen;
        encabezado();
      }
      fila.forEach((celda, i) => doc.text(celda, columnas[i].x, y, { align: columnas[i].a }));
      y += 13;
    }
    if (e.documentos.length === 0) doc.text("Sin documentos abiertos.", margen, y);
  }

  doc.save(nombreArchivoEstadoCuenta(e));
}
