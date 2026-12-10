import type {
  DatosExtraidosDocumento,
  LoteImportacion,
  PagoImportacion,
} from "@/hooks/use-importaciones";

/**
 * Seguimiento DERIVADO de los datos ya cargados (hitos reales, fechas, expediente,
 * documentos y pagos). No introduce estados nuevos ni escribe nada: solo interpreta
 * lo que hay para mostrar el avance real, avisar lo que está vencido o falta y
 * resumir cada embarque. Las alertas son hechos verificables, no reglas de negocio
 * inventadas: nunca atribuyen responsabilidad.
 */

const DIA_MS = 24 * 60 * 60 * 1000;
/** Mismo umbral que la alerta automática de ETA (importaciones-alertas.ts). */
export const UMBRAL_DIAS_ETA = 3;

const ESTADOS_DESDE_PUERTO: string[] = [
  "En puerto",
  "En inspección",
  "Liberado pre-compra",
  "Nacionalizado",
];

export type NivelAlerta = "alta" | "media" | "info";

export interface AlertaEmbarque {
  nivel: NivelAlerta;
  texto: string;
}

export function fechaHito(lote: LoteImportacion, tipo: string): string | null {
  return lote.hitos?.find((h) => h.tipo === tipo && h.fecha)?.fecha ?? null;
}

/** El embarque ya llegó al puerto: por el estado del lote o por el hito real registrado. */
export function loteLlegoAPuerto(lote: LoteImportacion): boolean {
  return ESTADOS_DESDE_PUERTO.includes(lote.estado) || fechaHito(lote, "LLEGADA_PUERTO") !== null;
}

export function loteLevantado(lote: LoteImportacion): boolean {
  return lote.expediente?.estado === "Levantado" || Boolean(lote.expediente?.fechaLevante);
}

const diasEntre = (desde: Date, hasta: Date) =>
  Math.floor((hasta.getTime() - desde.getTime()) / DIA_MS);

const soloDia = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
const hoyUtc = (ahora: Date) => new Date(ahora.toISOString().slice(0, 10) + "T00:00:00.000Z");
const fechaLegible = (iso: string) => soloDia(iso).toLocaleDateString("es-CO", { timeZone: "UTC" });

/** Alertas de un embarque, de la más urgente a la menos. */
export function derivarAlertasEmbarque(lote: LoteImportacion, ahora: Date): AlertaEmbarque[] {
  const alertas: AlertaEmbarque[] = [];
  const llego = loteLlegoAPuerto(lote);
  const hoy = hoyUtc(ahora);

  if (!llego) {
    if (lote.fechaLlegadaEstimada) {
      const atraso = diasEntre(soloDia(lote.fechaLlegadaEstimada), hoy);
      if (atraso > 0) {
        alertas.push({
          nivel: atraso >= UMBRAL_DIAS_ETA ? "alta" : "media",
          texto: `La ETA oficial (${fechaLegible(lote.fechaLlegadaEstimada)}) ya pasó hace ${atraso} día(s) y no hay llegada a puerto registrada.`,
        });
      }
    } else {
      alertas.push({
        nivel: "media",
        texto: "Sin ETA oficial: no se puede vigilar el retraso de este embarque.",
      });
    }
    const variacion = lote.tracking?.variacionEtaDias;
    if (variacion !== null && variacion !== undefined && Math.abs(variacion) >= UMBRAL_DIAS_ETA) {
      alertas.push({
        nivel: variacion > 0 ? "media" : "info",
        texto: `El tracking marítimo estima ${Math.abs(variacion)} día(s) de ${variacion > 0 ? "retraso" : "adelanto"} frente a la ETA oficial.`,
      });
    }
    if (!lote.contenedor && (lote.contenedores?.length ?? 0) === 0) {
      alertas.push({ nivel: "info", texto: "Sin número de contenedor registrado." });
    }
  }

  if (llego) {
    const exp = lote.expediente;
    if (!exp?.documentos.dim && !exp?.numeroDIM) {
      alertas.push({
        nivel: "media",
        texto: "El embarque ya llegó a puerto y falta la declaración de importación (DIM).",
      });
    }
    if (!exp?.documentos.facturaComercial) {
      alertas.push({
        nivel: "media",
        texto: "El embarque ya llegó a puerto y falta la factura comercial en el expediente.",
      });
    }
    if ((exp?.documentos.dim || exp?.numeroDIM) && !loteLevantado(lote)) {
      alertas.push({ nivel: "info", texto: "DIM registrada: pendiente el levante aduanero." });
    }
  }

  const orden: Record<NivelAlerta, number> = { alta: 0, media: 1, info: 2 };
  return alertas.sort((a, b) => orden[a.nivel] - orden[b.nivel]);
}

export interface ItemChecklist {
  etiqueta: string;
  presente: boolean;
}

/** Qué documentos tiene el embarque (informativo: no declara cuáles son obligatorios). */
export function derivarChecklistEmbarque(lote: LoteImportacion): ItemChecklist[] {
  const docs = lote.documentos ?? [];
  const tiene = (tipo: string) => docs.some((d) => d.tipo === tipo);
  const exp = lote.expediente;
  return [
    { etiqueta: "BL/AWB", presente: tiene("B/L o AWB") },
    { etiqueta: "Factura comercial", presente: Boolean(exp?.documentos.facturaComercial) },
    { etiqueta: "Certificado de fletes", presente: tiene("Certificado de fletes") },
    { etiqueta: "Nota de cobro", presente: tiene("Nota de cobro naviera") },
    { etiqueta: "DIM", presente: Boolean(exp?.documentos.dim) },
  ];
}

export interface PendienteOrden {
  nivel: NivelAlerta;
  texto: string;
}

/** Lo que requiere atención en la orden: alertas de embarques y pagos vencidos. */
export function derivarPendientesOrden(
  lotes: LoteImportacion[],
  pagos: PagoImportacion[],
  ahora: Date,
): PendienteOrden[] {
  const pendientes: PendienteOrden[] = [];
  for (const lote of lotes) {
    for (const a of derivarAlertasEmbarque(lote, ahora)) {
      if (a.nivel === "info") continue;
      pendientes.push({ nivel: a.nivel, texto: `BL ${lote.blAwb}: ${a.texto}` });
    }
  }
  const hoy = hoyUtc(ahora);
  for (const p of pagos) {
    if (p.estado !== "Pendiente" || !p.fechaVencimiento) continue;
    const atraso = diasEntre(soloDia(p.fechaVencimiento), hoy);
    if (atraso > 0) {
      pendientes.push({
        nivel: atraso >= UMBRAL_DIAS_ETA ? "alta" : "media",
        texto: `Pago vencido hace ${atraso} día(s): ${p.concepto}.`,
      });
    }
  }
  const orden: Record<NivelAlerta, number> = { alta: 0, media: 1, info: 2 };
  return pendientes.sort((a, b) => orden[a.nivel] - orden[b.nivel]);
}

/* ------------------------------------------------------------------ */
/* Costos leídos de documentos y contenedores                          */
/* ------------------------------------------------------------------ */

type DocumentoConDatos = {
  nombreOriginal: string;
  /** Fecha del correo del que vino el documento. */
  origenFecha?: string | null;
  datosExtraidos?: {
    clasificacion: string;
    datos: Record<string, string>;
    destinos?: string[];
    extraccion_ia?: DatosExtraidosDocumento["extraccion_ia"];
  } | null;
};

const normalizarBl = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Documentos de correo que pertenecen a este embarque (por su BL leído o por el destino donde se archivaron). */
export function documentosDelEmbarque(
  lote: LoteImportacion,
  documentos: DocumentoConDatos[],
): DocumentoConDatos[] {
  const bl = normalizarBl(lote.blAwb);
  return documentos.filter((d) => {
    const x = d.datosExtraidos;
    if (!x) return false;
    const leido = x.datos["BL"] ?? x.datos["Documento de transporte (BL)"];
    if (leido && normalizarBl(leido) === bl) return true;
    return (x.destinos ?? []).some((dest) => dest.includes(`BL ${lote.blAwb}`));
  });
}

/**
 * Último correo con documentos de este embarque (el más reciente por fecha del correo).
 * Es lo único que se sabe "por correo" del avance: no se infiere ninguna fecha futura.
 */
export function ultimoCorreoDelEmbarque(
  docs: DocumentoConDatos[],
): { fecha: string; clasificacion: string } | null {
  let mejor: { fecha: string; clasificacion: string } | null = null;
  for (const d of docs) {
    if (!d.origenFecha || !d.datosExtraidos) continue;
    if (!mejor || d.origenFecha > mejor.fecha) {
      mejor = { fecha: d.origenFecha, clasificacion: d.datosExtraidos.clasificacion };
    }
  }
  return mejor;
}

export interface EntregaDetectada {
  /** AAAA-MM-DD, tal como la muestra el documento. */
  fecha: string;
  documento: string;
  confianza: number;
}

/** Confianza mínima para proponer una entrega leída por IA (igual que el hito de tránsito). */
export const CONFIANZA_MINIMA_ENTREGA_IA = 0.9;

/**
 * Entrega en planta DETECTADA por la IA en una prueba de entrega recibida por correo. Es solo
 * un aviso: la recepción (estado, costeo provisional, hito) la confirma una persona con permiso.
 * Estricto: IA ok, tipo prueba_entrega, fecha explícita, confianza alta, sin revisión humana
 * pedida ni discrepancias, BL leído igual al del embarque, y sin recepción ya registrada.
 */
export function entregaDetectadaPorIa(
  lote: LoteImportacion,
  documentos: DocumentoConDatos[],
): EntregaDetectada | null {
  if (fechaHito(lote, "RECEPCION_PLANTA") || lote.fechaLlegadaReal) return null;
  const salida = fechaHito(lote, "TRANSITO_HACIA_PLANTA");
  if (!salida) return null;
  const bl = normalizarBl(lote.blAwb);
  let mejor: (EntregaDetectada & { orden: string }) | null = null;
  for (const d of documentos) {
    const ia = d.datosExtraidos?.extraccion_ia;
    const datos = ia?.resultado?.datos_extraidos;
    const ev = ia?.resultado?.evidencia_y_confianza;
    if (!d.origenFecha || ia?.estado !== "ok" || !datos || !ev) continue;
    if (datos["tipo_documento_transporte"] !== "prueba_entrega") continue;
    if (typeof ev.confianza !== "number" || ev.confianza < CONFIANZA_MINIMA_ENTREGA_IA) continue;
    if (ev.requiere_revision_humana !== false || (ia.discrepancias ?? []).length > 0) continue;
    const fecha = datos["fecha_documento"];
    if (typeof fecha !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) continue;
    if (fecha < salida.slice(0, 10)) continue;
    const blIa = datos["bl"];
    if (typeof blIa !== "string" || normalizarBl(blIa) !== bl) continue;
    if (!mejor || d.origenFecha > mejor.orden) {
      mejor = { fecha, documento: d.nombreOriginal, confianza: ev.confianza, orden: d.origenFecha };
    }
  }
  return mejor
    ? { fecha: mejor.fecha, documento: mejor.documento, confianza: mejor.confianza }
    : null;
}

export interface CostoLeido {
  concepto: string;
  /** Tal cual se leyó del documento (los PDF usan formatos distintos; no se opera con ellos). */
  valor: string;
  moneda: "USD" | "COP";
  documento: string;
}

const CAMPOS_COSTO: Array<{
  clasificacion: string;
  clave: string;
  concepto: string;
  moneda: "USD" | "COP";
}> = [
  {
    clasificacion: "Certificado de fletes",
    clave: "Flete total (USD)",
    concepto: "Flete",
    moneda: "USD",
  },
  {
    clasificacion: "Nota de cobro naviera",
    clave: "Total a pagar (COP)",
    concepto: "Nota de cobro de la naviera",
    moneda: "COP",
  },
  {
    clasificacion: "Declaración de importación",
    clave: "Arancel a pagar (COP)",
    concepto: "Arancel (DIM)",
    moneda: "COP",
  },
  {
    clasificacion: "Declaración de importación",
    clave: "IVA a pagar (COP)",
    concepto: "IVA (DIM)",
    moneda: "COP",
  },
  {
    clasificacion: "Declaración de importación",
    clave: "Total a pagar (COP)",
    concepto: "Total a pagar de la DIM",
    moneda: "COP",
  },
  {
    clasificacion: "Factura electrónica de venta",
    clave: "Total a pagar (USD)",
    concepto: "Factura del agente de carga",
    moneda: "USD",
  },
];

/** Costos del embarque leídos de sus documentos (un valor por concepto y documento). */
export function costosLeidosEmbarque(docs: DocumentoConDatos[]): CostoLeido[] {
  const costos: CostoLeido[] = [];
  for (const d of docs) {
    const x = d.datosExtraidos;
    if (!x) continue;
    for (const c of CAMPOS_COSTO) {
      if (x.clasificacion !== c.clasificacion) continue;
      const valor = x.datos[c.clave];
      if (valor)
        costos.push({ concepto: c.concepto, valor, moneda: c.moneda, documento: d.nombreOriginal });
    }
  }
  return costos;
}

export interface ContenedorMostrado {
  numero: string;
  /** Registrado en el embarque (con tracking) o solo leído de un documento. */
  registrado: boolean;
  ultimoEvento: string | null;
}

/** Contenedores del embarque: los registrados más los que traen sus documentos. */
export function contenedoresDelEmbarque(
  lote: LoteImportacion,
  docs: DocumentoConDatos[],
): ContenedorMostrado[] {
  const mapa = new Map<string, ContenedorMostrado>();
  const agregar = (numero: string, registrado: boolean, ultimoEvento: string | null) => {
    const n = numero.toUpperCase().replace(/\s/g, "");
    if (!n) return;
    const previo = mapa.get(n);
    mapa.set(n, {
      numero: n,
      registrado: registrado || (previo?.registrado ?? false),
      ultimoEvento: ultimoEvento ?? previo?.ultimoEvento ?? null,
    });
  };
  for (const c of lote.contenedores ?? []) agregar(c.numero, true, c.ultimoEvento);
  if (lote.contenedor) agregar(lote.contenedor, true, null);
  for (const d of docs) {
    const lista = d.datosExtraidos?.datos["Contenedores"];
    if (lista) for (const n of lista.split(",")) agregar(n, false, null);
  }
  return [...mapa.values()];
}

/** Pagos de la orden agrupados por moneda: lo ya pagado y lo pendiente. */
export function resumenPagos(
  pagos: PagoImportacion[],
): Array<{ moneda: string; pagado: number; pendiente: number }> {
  const porMoneda = new Map<string, { pagado: number; pendiente: number }>();
  for (const p of pagos) {
    if (p.estado === "Anulado") continue;
    const fila = porMoneda.get(p.moneda) ?? { pagado: 0, pendiente: 0 };
    if (p.estado === "Pagado") fila.pagado += p.valor;
    else fila.pendiente += p.valor;
    porMoneda.set(p.moneda, fila);
  }
  return [...porMoneda.entries()].map(([moneda, v]) => ({ moneda, ...v }));
}

export interface SituacionEmbarque {
  /** Etapa del recorrido según los hechos registrados. */
  estado: string;
  /** Dónde se encuentra, en lenguaje llano. */
  ubicacion: string;
  /** Contexto adicional (buque, días en el mar, ETA…). */
  detalle: string[];
  /** Fecha del hecho que sustenta el estado y su origen (null si es una inferencia). */
  respaldo: { fecha: string; origen: string; fuente?: string | null } | null;
}

const origenHito = (lote: LoteImportacion, tipo: string) => {
  const h = lote.hitos?.find((x) => x.tipo === tipo && x.fecha);
  return h
    ? { fecha: h.fecha as string, origen: h.origen ?? "Manual", fuente: h.nota ?? null }
    : null;
};

/**
 * Estado y ubicación del embarque SIN proveedor de tracking: se deduce de los hechos
 * ya registrados (hitos reales, expediente aduanero, fechas, buque). La posición en
 * vivo solo se usa si viene de un proveedor real (nunca del simulado).
 */
export function derivarSituacionEmbarque(lote: LoteImportacion, ahora: Date): SituacionEmbarque {
  const detalle: string[] = [];
  const hoy = hoyUtc(ahora);
  const buque = lote.buque?.nombre?.trim();
  const destino = lote.puertoDestino || "puerto de destino";
  const origen = lote.puertoOrigen || "origen";
  const eta = lote.fechaLlegadaEstimada;

  const recepcion =
    origenHito(lote, "RECEPCION_PLANTA") ??
    (lote.fechaLlegadaReal ? { fecha: lote.fechaLlegadaReal, origen: "Manual" } : null);
  if (recepcion) {
    return { estado: "Recibido en planta", ubicacion: "En planta", detalle, respaldo: recepcion };
  }
  // Salió del puerto rumbo a la planta (comodato del contenedor leído del correo, o registro manual).
  const haciaPlanta = origenHito(lote, "TRANSITO_HACIA_PLANTA");
  if (haciaPlanta) {
    const levante = lote.expediente?.fechaLevante;
    if (levante) detalle.push(`Levante autorizado el ${fechaLegible(levante)}`);
    const diasEnRuta = diasEntre(soloDia(haciaPlanta.fecha), hoy);
    if (diasEnRuta >= 0) {
      detalle.push(
        `Salió hacia planta el ${fechaLegible(haciaPlanta.fecha)} (lleva ${diasEnRuta} día(s) en ruta)`,
      );
    }
    return {
      estado: "En tránsito hacia Ricol",
      ubicacion: `En ruta: ${destino} → planta de Ricol`,
      detalle,
      respaldo: haciaPlanta,
    };
  }
  if (loteLevantado(lote)) {
    const fecha = lote.expediente?.fechaLevante;
    return {
      estado: "Nacionalizado: levante autorizado",
      ubicacion: `${destino} (disponible para retiro)`,
      detalle,
      respaldo: fecha ? { fecha, origen: "Expediente aduanero" } : null,
    };
  }
  const inspeccion = origenHito(lote, "INSPECCION_ADUANERA");
  if (inspeccion) {
    return { estado: "En inspección aduanera", ubicacion: destino, detalle, respaldo: inspeccion };
  }
  const llegada = origenHito(lote, "LLEGADA_PUERTO");
  if (llegada || loteLlegoAPuerto(lote)) {
    const tramite = lote.expediente?.numeroDIM
      ? "Trámite aduanero en curso (DIM presentada)"
      : "Pendiente de declaración de importación (DIM)";
    detalle.push(tramite);
    return { estado: "En puerto", ubicacion: destino, detalle, respaldo: llegada };
  }

  const embarque =
    origenHito(lote, "EMBARQUE_REAL") ??
    (lote.fechaEmbarque ? { fecha: lote.fechaEmbarque, origen: "Fecha de embarque" } : null);
  if (embarque) {
    if (buque) detalle.push(`Buque ${buque}`);
    const dias = diasEntre(soloDia(embarque.fecha), hoy);
    if (dias >= 0) detalle.push(`Zarpó hace ${dias} día(s)`);
    if (eta) {
      const faltan = diasEntre(hoy, soloDia(eta));
      detalle.push(
        faltan >= 0
          ? `Llega a ${destino} el ${fechaLegible(eta)} (en ${faltan} día(s))`
          : `Debió llegar el ${fechaLegible(eta)} (${-faltan} día(s) de atraso)`,
      );
    }
    const t = lote.tracking;
    const real = t?.posicion && t.estado === "ACTIVO" && t.proveedor && t.proveedor !== "mock";
    if (real && t.posicion) {
      detalle.push(`Última posición: ${t.posicion.lat.toFixed(2)}, ${t.posicion.lon.toFixed(2)}`);
    } else {
      detalle.push("Sin posición en vivo: se infiere de los hitos y documentos");
    }
    return {
      estado: "En tránsito marítimo",
      ubicacion: `En el mar: ${origen} → ${destino}`,
      detalle,
      respaldo: embarque,
    };
  }

  return {
    estado: "Pendiente de embarque",
    ubicacion: `En ${origen} (aún no zarpa)`,
    detalle: eta ? [`ETA informada: ${fechaLegible(eta)}`] : [],
    respaldo: null,
  };
}
