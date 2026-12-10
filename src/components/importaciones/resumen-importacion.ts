import type { LoteImportacion, OrdenCompraIntl } from "@/hooks/use-importaciones";
import {
  contenedoresDelEmbarque,
  documentosDelEmbarque,
  fechaHito,
  resumenPagos,
} from "./seguimiento-derivado";

/** Indicadores del resumen de la importación, derivados SOLO de lo ya registrado. */
export interface Indicador {
  etiqueta: string;
  valor: string;
  detalle?: string;
}

const DIA = 24 * 60 * 60 * 1000;
/** Buenaventura → planta de Yumbo: nacionalización (1-3 días) + transporte terrestre (~1 día). Ajustar con datos reales. */
export const DIAS_PUERTO_A_PLANTA = 5;
const dia = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00.000Z`).getTime();
const diasEntre = (desde: string, hasta: string) => Math.round((dia(hasta) - dia(desde)) / DIA);
const plural = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`;

export function indicadoresImportacion(orden: OrdenCompraIntl, ahora: Date): Indicador[] {
  const hoy = ahora.toISOString().slice(0, 10);
  const lotes = orden.lotes;
  const r: Indicador[] = [];

  r.push({
    etiqueta: "Días desde la orden",
    valor: String(Math.max(diasEntre(orden.fechaOrden, hoy), 0)),
    detalle: orden.fechaRequeridaLlegada
      ? `Requerida: ${new Date(`${orden.fechaRequeridaLlegada.slice(0, 10)}T00:00:00Z`).toLocaleDateString("es-CO", { timeZone: "UTC" })}`
      : undefined,
  });

  // Tránsito: del embarque real a la llegada (o a hoy si aún navega).
  const transitos = lotes
    .map((l) => {
      const e = fechaHito(l, "EMBARQUE_REAL") ?? l.fechaEmbarque;
      if (!e) return null;
      const ll = fechaHito(l, "LLEGADA_PUERTO");
      return { dias: Math.max(diasEntre(e, ll ?? hoy), 0), llego: Boolean(ll) };
    })
    .filter((x): x is { dias: number; llego: boolean } => x !== null);
  if (transitos.length > 0) {
    const max = Math.max(...transitos.map((t) => t.dias));
    r.push({
      etiqueta: transitos.every((t) => t.llego) ? "Duración del tránsito" : "Días en tránsito",
      valor: String(max),
      detalle: transitos.every((t) => t.llego)
        ? "Embarque → llegada a puerto"
        : "Desde el embarque real",
    });
  }

  const contenedores = lotes.reduce(
    (n, l) => n + (l.contenedores.length > 0 ? l.contenedores.length : l.contenedor ? 1 : 0),
    0,
  );
  r.push({
    etiqueta: "Embarques",
    valor: String(lotes.length),
    detalle:
      contenedores > 0
        ? plural(contenedores, "contenedor", "contenedores")
        : "Sin contenedores registrados",
  });

  const docsLote = lotes.reduce((n, l) => n + (l.documentos?.length ?? 0), 0);
  const docsExpediente = lotes.reduce(
    (n, l) => n + Object.values(l.expediente?.documentos ?? {}).filter(Boolean).length,
    0,
  );
  const porCorreo = orden.documentos.filter((d) => d.origen === "correo").length;
  r.push({
    etiqueta: "Documentos",
    valor: String(orden.documentos.length + docsLote + docsExpediente),
    detalle: porCorreo > 0 ? `${porCorreo} recibido(s) por correo` : undefined,
  });

  const pagos = orden.pagos.filter((p) => p.estado !== "Anulado");
  const porMoneda = resumenPagos(orden.pagos);
  r.push({
    etiqueta: "Pagos",
    valor: `${pagos.filter((p) => p.estado === "Pagado").length}/${pagos.length}`,
    detalle:
      porMoneda.length > 0
        ? porMoneda.map((p) => `${p.moneda} ${p.pagado.toLocaleString("es-CO")} pagado`).join(" · ")
        : "Sin pagos registrados",
  });

  const peso = orden.items.reduce((a, it) => a + (it.pesoKg ?? 0), 0);
  r.push({
    etiqueta: "Mercancía",
    valor: plural(orden.items.length, "ítem", "ítems"),
    detalle: peso > 0 ? `${peso.toLocaleString("es-CO")} kg` : undefined,
  });

  return r;
}

/** Número tal como lo imprimen los documentos ("27.831.36", "43,147.50", "48.400.000", "53,55"). */
export function numeroDeDocumento(texto: string | undefined): number | null {
  if (!texto) return null;
  const limpio = texto.replace(/[^\d.,]/g, "");
  const m = limpio.match(/^(.*)[.,](\d{1,2})$/);
  const valor = m ? `${m[1].replace(/[.,]/g, "")}.${m[2]}` : limpio.replace(/[.,]/g, "");
  const n = Number(valor);
  return valor !== "" && Number.isFinite(n) ? n : null;
}

const pct = (a: number, b: number) => ((a - b) / b) * 100;
const fmt = (n: number, d = 0) =>
  n.toLocaleString("es-CO", { minimumFractionDigits: d, maximumFractionDigits: d });
const millones = (n: number) => `$${fmt(n / 1_000_000, 1)} M`;

/**
 * Diferencias entre lo leído de los documentos del correo y lo que dice la orden.
 * Son puntos "para revisar" (no errores confirmados). Solo usa datos ya registrados.
 */
/**
 * Embarques cuyo BL no es ninguno de los que Siesa anota en las observaciones de la orden
 * (misma lectura que importaciones-observaciones.ts en el servidor).
 */
function blsQueNoCoincidenConSiesa(orden: OrdenCompraIntl): string[] {
  const normalizar = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const deSiesa = [
    ...(orden.observaciones ?? "")
      .toUpperCase()
      .matchAll(/\bBL\s*[:#-]?\s*(?:MAEU\s*|[A-Z]{4}\s+(?=\d{6}))?([A-Z0-9]{6,25})\b/g),
  ]
    .map((m) => m[1])
    .filter((v) => /\d/.test(v));
  if (deSiesa.length === 0) return [];
  return (orden.lotes ?? [])
    .filter((l) => {
      const bl = normalizar(l.blAwb);
      return !deSiesa.some((s) => bl.endsWith(s) || s.endsWith(bl));
    })
    .map(
      (l) =>
        `El BL del embarque (${l.blAwb}) no coincide con el que registra Siesa (${deSiesa.join(", ")}). Verifica que el embarque y sus documentos sean de esta importación.`,
    );
}

export function puntosDeRevision(orden: OrdenCompraIntl): string[] {
  const datos = (clasificacion: string): Record<string, string> =>
    orden.documentos.find((d) => d.datosExtraidos?.clasificacion === clasificacion)?.datosExtraidos
      ?.datos ?? {};
  const factura = datos("Factura comercial");
  const dim = datos("Declaración de importación");
  const fletes = datos("Certificado de fletes");
  const puntos: string[] = blsQueNoCoincidenConSiesa(orden);

  if (
    /\bTT\b|against|contra/i.test(factura["Condición de pago"] ?? "") &&
    /cr[eé]dito/i.test(orden.formaPago ?? "")
  ) {
    puntos.push(
      `Pago al proveedor: la factura exige pago contra BL, pero la orden dice «${orden.formaPago}».`,
    );
  }

  const trmDim = numeroDeDocumento(dim["Tasa de cambio"]);
  if (trmDim && orden.trmPactada > 0 && Math.abs(pct(trmDim, orden.trmPactada)) >= 1) {
    const d = pct(trmDim, orden.trmPactada);
    puntos.push(
      `TRM de la DIM ${fmt(trmDim, 2)} frente a ${fmt(orden.trmPactada, 2)} pactada (${d > 0 ? "+" : ""}${fmt(d, 1)}%).`,
    );
  }

  const fleteFactura = numeroDeDocumento(factura["Flete (USD)"]);
  const fleteCertificado = numeroDeDocumento(fletes["Flete total (USD)"]);
  if (fleteFactura && fleteCertificado && Math.abs(pct(fleteFactura, fleteCertificado)) >= 1) {
    puntos.push(
      `Flete: ${fmt(fleteFactura, 2)} USD en la factura/DIM vs ${fmt(fleteCertificado, 2)} USD certificados por el agente. Verificar con la agencia.`,
    );
  }

  const fobFactura = numeroDeDocumento(factura["FOB (USD)"]);
  const fobOrden = orden.items.reduce((a, it) => a + it.cantidad * it.valorUnitarioFob, 0);
  if (fobFactura && fobOrden > 0 && Math.abs(pct(fobFactura, fobOrden)) >= 1) {
    puntos.push(
      `FOB de la factura ${fmt(fobFactura, 2)} USD vs ${fmt(fobOrden, 2)} USD de la orden (${fmt(pct(fobFactura, fobOrden), 1)}%).`,
    );
  }

  const aduana = numeroDeDocumento(dim["Valor aduana (USD)"]);
  if (aduana && trmDim && orden.valorEstimadoTotal > 0) {
    const cop = aduana * trmDim;
    if (cop > orden.valorEstimadoTotal * 1.05) {
      puntos.push(
        `Costo estimado ${millones(orden.valorEstimadoTotal)} vs valor en aduana ${millones(cop)} (la DIM incluye flete y seguro; faltan tributos).`,
      );
    }
  }
  for (const d of orden.documentos) {
    const ia = d.datosExtraidos?.extraccion_ia;
    if (!ia || ia.estado !== "ok") continue;
    for (const dif of ia.discrepancias ?? []) {
      puntos.push(
        `${d.nombreOriginal}: la IA y las reglas no coinciden en ${dif.campo} (reglas: ${dif.reglas}; IA: ${dif.ia}).`,
      );
    }
    const revision = ia.resultado?.evidencia_y_confianza;
    if (revision?.requiere_revision_humana && !ia.discrepancias?.length) {
      puntos.push(
        `${d.nombreOriginal}: la IA pide revisión humana${revision.motivo_revision ? `: ${revision.motivo_revision}` : "."}`,
      );
    }
  }
  return puntos;
}

export interface LineaCosto {
  concepto: string;
  cop: number;
  detalle?: string;
}

export interface CostoTotalImportacion {
  lineas: LineaCosto[];
  total: number;
  /** Avisos breves sobre lo que podría faltar o no estar contado. */
  notas: string[];
}

/**
 * Costo total de la importación en COP, sumando SOLO lo documentado (DIM, nota de cobro,
 * factura del agente). No incluye honorarios u otros gastos que no vengan en un documento.
 * Si aún no hay DIM, la mercancía se estima con FOB × TRM pactada.
 */
export function costoTotalImportacion(orden: OrdenCompraIntl): CostoTotalImportacion | null {
  const datos = (clasificacion: string): Record<string, string> =>
    orden.documentos.find((d) => d.datosExtraidos?.clasificacion === clasificacion)?.datosExtraidos
      ?.datos ?? {};
  const dim = datos("Declaración de importación");
  const nota = datos("Nota de cobro naviera");
  const agente = datos("Factura electrónica de venta");
  const lineas: LineaCosto[] = [];
  const notas: string[] = [];

  const trmDim = numeroDeDocumento(dim["Tasa de cambio"]);
  const aduanaUsd = numeroDeDocumento(dim["Valor aduana (USD)"]);
  if (aduanaUsd && trmDim) {
    lineas.push({
      concepto: "Mercancía, flete y seguro",
      cop: aduanaUsd * trmDim,
      detalle: `${fmt(aduanaUsd, 2)} USD × ${fmt(trmDim, 2)}`,
    });
  } else {
    const fob = orden.items.reduce((a, it) => a + it.cantidad * it.valorUnitarioFob, 0);
    if (fob > 0 && orden.trmPactada > 0) {
      lineas.push({
        concepto: "Mercancía (FOB estimado)",
        cop: fob * orden.trmPactada,
        detalle: `${fmt(fob, 2)} ${orden.moneda} × ${fmt(orden.trmPactada, 2)}`,
      });
      notas.push("Aún sin DIM: no incluye flete, seguro ni tributos.");
    }
  }

  const arancel = numeroDeDocumento(dim["Arancel a pagar (COP)"]);
  const iva = numeroDeDocumento(dim["IVA a pagar (COP)"]);
  if (arancel) lineas.push({ concepto: "Arancel", cop: arancel, detalle: "DIM" });
  if (iva) lineas.push({ concepto: "IVA", cop: iva, detalle: "DIM" });

  const naviera = numeroDeDocumento(nota["Total a pagar (COP)"]);
  if (naviera) lineas.push({ concepto: "Nota de cobro naviera", cop: naviera });

  const agenteUsd = numeroDeDocumento(agente["Total a pagar (USD)"]);
  if (agenteUsd && trmDim) {
    lineas.push({
      concepto: "Agente de carga",
      cop: agenteUsd * trmDim,
      detalle: `${fmt(agenteUsd, 2)} USD`,
    });
  }

  if (lineas.length === 0) return null;
  const total = lineas.reduce((a, l) => a + l.cop, 0);

  const tributos = (arancel ?? 0) + (iva ?? 0);
  const pagadoAgencia = orden.pagos
    .filter((p) => p.estado === "Pagado" && p.moneda === "COP" && /agencia/i.test(p.concepto))
    .reduce((a, p) => a + p.valor, 0);
  if (tributos > 0 && pagadoAgencia > tributos) {
    notas.push(
      `El pago a la agencia (${millones(pagadoAgencia)}) supera los tributos de la DIM en ${millones(pagadoAgencia - tributos)}; no se suma por no estar documentado.`,
    );
  }
  return { lineas, total, notas };
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
/** "28 oct 2026" (sin depender del locale del navegador). */
const fechaCorta = (iso: string) => {
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${d} ${MESES[Number(m) - 1]} ${a}`;
};

export interface FilaEmbarque {
  etiqueta: string;
  valor: string;
  /** Aclaración corta bajo el valor. */
  detalle?: string;
  /** Valores que se muestran como etiquetas (p. ej. contenedores). */
  lista?: string[];
}

export interface GrupoEmbarque {
  titulo: string;
  filas: FilaEmbarque[];
}

/** Datos útiles del embarque para la tarjeta "Dónde está", agrupados: solo lo registrado o leído de documentos. */
export function datosEmbarque(
  lote: LoteImportacion,
  orden: OrdenCompraIntl,
  ahora: Date,
): GrupoEmbarque[] {
  const hoy = ahora.toISOString().slice(0, 10);
  const docs = documentosDelEmbarque(lote, orden.documentos);
  const leido = (clasificacion: string): Record<string, string> =>
    docs.find((d) => d.datosExtraidos?.clasificacion === clasificacion)?.datosExtraidos?.datos ??
    {};
  const dim = leido("Declaración de importación");

  const embarque = fechaHito(lote, "EMBARQUE_REAL") ?? lote.fechaEmbarque;
  const llegada = fechaHito(lote, "LLEGADA_PUERTO");
  const recepcion = fechaHito(lote, "RECEPCION_PLANTA");

  const recorrido: FilaEmbarque[] = [];
  if (embarque) recorrido.push({ etiqueta: "Embarque", valor: fechaCorta(embarque) });
  if (llegada) {
    let detalle: string | undefined;
    if (lote.fechaLlegadaEstimada) {
      const d = diasEntre(lote.fechaLlegadaEstimada, llegada);
      detalle =
        d === 0
          ? "A tiempo"
          : d < 0
            ? `${plural(-d, "día", "días")} antes de lo estimado`
            : `${plural(d, "día", "días")} después de lo estimado`;
    }
    recorrido.push({ etiqueta: "Llegada a puerto", valor: fechaCorta(llegada), detalle });
    if (embarque) {
      recorrido.push({
        etiqueta: "Tránsito",
        valor: plural(Math.max(diasEntre(embarque, llegada), 0), "día", "días"),
      });
    }
    if (!recepcion) {
      recorrido.push({
        etiqueta: "En puerto hace",
        valor: plural(Math.max(diasEntre(llegada, hoy), 0), "día", "días"),
      });
    }
  } else if (lote.fechaLlegadaEstimada) {
    recorrido.push({ etiqueta: "Llegada estimada", valor: fechaCorta(lote.fechaLlegadaEstimada) });
  }
  const baseEstimada = llegada ?? lote.fechaLlegadaEstimada;
  if (recepcion) {
    recorrido.push({ etiqueta: "Llegada a Ricol", valor: fechaCorta(recepcion) });
  } else if (baseEstimada) {
    recorrido.push({
      etiqueta: "Llegada a Ricol estimada",
      valor: fechaCorta(new Date(dia(baseEstimada) + DIAS_PUERTO_A_PLANTA * DIA).toISOString()),
      detalle: `${llegada ? "Llegada a puerto" : "Llegada estimada"} + ${DIAS_PUERTO_A_PLANTA} días`,
    });
  }

  const carga: FilaEmbarque[] = [];
  const contenedores = contenedoresDelEmbarque(lote, docs);
  if (contenedores.length > 0) {
    carga.push({
      etiqueta: "Contenedores",
      valor: String(contenedores.length),
      lista: contenedores.map((c) => c.numero),
    });
  }
  const bruto = numeroDeDocumento(dim["Peso bruto (kg)"]);
  const neto = numeroDeDocumento(dim["Peso neto (kg)"]);
  if (bruto) carga.push({ etiqueta: "Peso bruto", valor: `${fmt(bruto)} kg` });
  if (neto) carga.push({ etiqueta: "Peso neto", valor: `${fmt(neto)} kg` });
  if (lote.booking) carga.push({ etiqueta: "Booking", valor: lote.booking });
  if (lote.forwarder) carga.push({ etiqueta: "Forwarder", valor: lote.forwarder });

  const aduana: FilaEmbarque[] = [];
  if (dim["Manifiesto de carga"]) {
    aduana.push({ etiqueta: "Manifiesto de carga", valor: dim["Manifiesto de carga"] });
  }
  if (dim["Número de aceptación"]) {
    aduana.push({
      etiqueta: "DIM",
      valor: dim["Número de aceptación"],
      detalle: dim["Fecha de aceptación"]
        ? `Aceptada el ${fechaCorta(dim["Fecha de aceptación"])}`
        : undefined,
    });
  }
  if (dim["Agencia de aduanas"]) {
    aduana.push({
      etiqueta: "Agencia de aduanas",
      valor: dim["Agencia de aduanas"],
      detalle: dim["DO de la agencia"] ? `DO ${dim["DO de la agencia"]}` : undefined,
    });
  }

  return [
    { titulo: "Recorrido", filas: recorrido },
    { titulo: "Carga", filas: carga },
    { titulo: "Aduana", filas: aduana },
  ].filter((g) => g.filas.length > 0);
}

const SIN_SIGNIFICADO = new Set([
  "pago",
  "pagos",
  "sociedad",
  "compania",
  "limitada",
  "sas",
  "ltda",
]);
const palabrasNombre = (texto: string): string[] =>
  texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length >= 4 && !SIN_SIGNIFICADO.has(p));

/**
 * Factura que corresponde a un pago ("Pago a Naves S.A." ↔ factura de emisor "Naves S.A.S").
 * Solo usa facturas recibidas por correo: la fecha del correo es la fecha de recepción.
 * Devuelve null si no hay coincidencia clara; nunca adivina.
 */
export function facturaDelPago(
  concepto: string,
  documentos: OrdenCompraIntl["documentos"],
): { nombre: string; fechaRecepcion: string } | null {
  const beneficiario = palabrasNombre(concepto.replace(/^\s*pago\s+a\s+/i, ""));
  if (beneficiario.length === 0) return null;
  for (const d of documentos) {
    const x = d.datosExtraidos;
    if (!x || d.origen !== "correo" || !d.origenFecha) continue;
    if (!x.clasificacion.startsWith("Factura")) continue;
    const emisor = x.datos["Emisor"] ?? x.datos["Proveedor"] ?? "";
    const palabrasEmisor = new Set(palabrasNombre(emisor));
    if (beneficiario.some((p) => palabrasEmisor.has(p))) {
      return { nombre: d.nombreOriginal, fechaRecepcion: d.origenFecha };
    }
  }
  return null;
}
