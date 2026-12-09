import type { LoteImportacion, OrdenCompraIntl } from "@/hooks/use-importaciones";
import { UMBRAL_DIAS_ETA, fechaHito } from "./seguimiento-derivado";

/**
 * Historia completa de una importación, derivada SOLO de lo registrado (hitos, fechas,
 * expediente, documentos, pagos y novedades). Cada hecho dice quién es el responsable
 * y con qué criterio: lo que sale de una novedad registrada usa su origen; lo
 * deducido usa una regla explícita y visible ("base"). Donde no hay evidencia para
 * atribuir, queda "Por determinar".
 */
export type CategoriaHecho = "Retraso" | "Documento" | "Pago" | "Hito" | "Novedad";
export type NivelHecho = "problema" | "alerta" | "ok" | "info";
export type ResponsableHecho = "Ricol" | "Tercero" | "Por determinar" | "—";

export interface HechoImportacion {
  /** ISO (aaaa-mm-dd…); null si no tiene fecha. */
  fecha: string | null;
  categoria: CategoriaHecho;
  nivel: NivelHecho;
  titulo: string;
  detalle: string;
  responsable: ResponsableHecho;
  /** Nombre del tercero o persona, si se conoce (naviera, proveedor, agencia…). */
  quien: string | null;
  /** Criterio con el que se asignó el responsable. */
  base: string;
}

const DIA = 24 * 60 * 60 * 1000;
const dia = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00.000Z`).getTime();
const dias = (desde: string, hasta: string) => Math.round((dia(hasta) - dia(desde)) / DIA);
const corta = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("es-CO", { timeZone: "UTC" });
const plural = (n: number) => `${n} día${n === 1 ? "" : "s"}`;

const ETIQUETA_NOVEDAD: Record<string, string> = {
  Retraso: "Retraso",
  DocumentoFaltante: "Documento faltante",
  Inconsistencia: "Inconsistencia",
  Dano: "Daño",
  Faltante: "Faltante",
  ProblemaAduanero: "Problema aduanero",
  ProblemaProveedor: "Problema con el proveedor",
  ProblemaTransporte: "Problema de transporte",
  ProblemaFinanciero: "Problema financiero",
  Bloqueo: "Bloqueo",
  Otro: "Otro",
};

function hechosDeEmbarque(
  lote: LoteImportacion,
  orden: OrdenCompraIntl,
  hoy: string,
): HechoImportacion[] {
  const h: HechoImportacion[] = [];
  const bl = lote.blAwb;
  const naviera = lote.naviera ?? null;
  const embarque = fechaHito(lote, "EMBARQUE_REAL");
  const llegada = fechaHito(lote, "LLEGADA_PUERTO");
  const eta = lote.fechaLlegadaEstimada;
  const exp = lote.expediente;

  if (embarque) {
    h.push({
      fecha: embarque,
      categoria: "Hito",
      nivel: "info",
      titulo: `Embarcó (BL ${bl})`,
      detalle: lote.buque?.nombre ? `Buque ${lote.buque.nombre}.` : "Embarque real registrado.",
      responsable: "—",
      quien: null,
      base: "Hecho registrado.",
    });
  }

  if (llegada) {
    h.push({
      fecha: llegada,
      categoria: "Hito",
      nivel: "info",
      titulo: `Llegó a puerto (BL ${bl})`,
      detalle: lote.puertoDestino ? `Puerto ${lote.puertoDestino}.` : "Llegada real registrada.",
      responsable: "—",
      quien: null,
      base: "Hecho registrado.",
    });
    if (eta) {
      const d = dias(eta, llegada);
      if (d > 0) {
        h.push({
          fecha: llegada,
          categoria: "Retraso",
          nivel: d >= UMBRAL_DIAS_ETA ? "problema" : "alerta",
          titulo: `Llegó con ${plural(d)} de retraso frente a la ETA`,
          detalle: `ETA oficial ${corta(eta)}; llegada real ${corta(llegada)} (BL ${bl}).`,
          responsable: "Tercero",
          quien: naviera ?? orden.proveedorExtranjero,
          base: "El tránsito marítimo y la ETA dependen de la naviera/proveedor; Ricol no controla el trayecto.",
        });
      } else {
        h.push({
          fecha: llegada,
          categoria: "Retraso",
          nivel: "ok",
          titulo: "Llegó a tiempo",
          detalle:
            d === 0
              ? `Llegó en la fecha de la ETA (${corta(eta)}).`
              : `Llegó ${plural(-d)} antes de la ETA (${corta(eta)}).`,
          responsable: "—",
          quien: null,
          base: "Comparación con la ETA oficial.",
        });
      }
    }
    if (orden.fechaRequeridaLlegada) {
      const d = dias(orden.fechaRequeridaLlegada, llegada);
      if (d > 0) {
        const planeado = eta ? dias(orden.fechaRequeridaLlegada, eta) > 0 : false;
        h.push({
          fecha: llegada,
          categoria: "Retraso",
          nivel: "alerta",
          titulo: `Llegó ${plural(d)} después de la fecha requerida por Ricol`,
          detalle: `Requerida ${corta(orden.fechaRequeridaLlegada)}; llegó ${corta(llegada)}.`,
          responsable: "Por determinar",
          quien: null,
          base: planeado
            ? "La ETA ya estaba después de la fecha requerida: pudo ser un problema de planeación."
            : "No hay evidencia para atribuirlo.",
        });
      }
    }
  } else if (eta && dias(eta, hoy) > 0) {
    const d = dias(eta, hoy);
    h.push({
      fecha: eta,
      categoria: "Retraso",
      nivel: d >= UMBRAL_DIAS_ETA ? "problema" : "alerta",
      titulo: `La ETA venció hace ${plural(d)} y no hay llegada registrada`,
      detalle: `ETA oficial ${corta(eta)} (BL ${bl}).`,
      responsable: "Tercero",
      quien: naviera ?? orden.proveedorExtranjero,
      base: "La ETA la informó la naviera/proveedor.",
    });
  }

  if (exp?.fechaDIM) {
    const d = llegada ? dias(llegada, exp.fechaDIM) : null;
    h.push({
      fecha: exp.fechaDIM,
      categoria: "Documento",
      nivel: d !== null && d > UMBRAL_DIAS_ETA ? "alerta" : "ok",
      titulo: `DIM presentada${exp.numeroDIM ? ` (${exp.numeroDIM})` : ""}`,
      detalle:
        d === null ? `BL ${bl}.` : `${plural(Math.max(d, 0))} después de la llegada (BL ${bl}).`,
      responsable: d !== null && d > UMBRAL_DIAS_ETA ? "Por determinar" : "—",
      quien: null,
      base:
        d !== null && d > UMBRAL_DIAS_ETA
          ? "La DIM la tramita la agencia de aduanas por instrucción de Ricol: no hay evidencia de quién demoró."
          : "Hecho registrado.",
    });
  } else if (llegada && !exp?.documentos.dim) {
    const d = dias(llegada, hoy);
    if (d > 0) {
      h.push({
        fecha: llegada,
        categoria: "Documento",
        nivel: d > UMBRAL_DIAS_ETA ? "problema" : "alerta",
        titulo: `Sin DIM ${plural(d)} después de la llegada`,
        detalle: `Falta la declaración de importación (BL ${bl}).`,
        responsable: "Por determinar",
        quien: null,
        base: "La DIM la tramita la agencia de aduanas por instrucción de Ricol: no hay evidencia de quién demora.",
      });
    }
  }
  if (exp?.fechaLevante) {
    h.push({
      fecha: exp.fechaLevante,
      categoria: "Hito",
      nivel: "ok",
      titulo: `Levante aduanero (BL ${bl})`,
      detalle: "La mercancía quedó autorizada para retiro.",
      responsable: "—",
      quien: null,
      base: "Hecho registrado.",
    });
  }
  const inspeccion = fechaHito(lote, "INSPECCION_ADUANERA");
  if (inspeccion) {
    h.push({
      fecha: inspeccion,
      categoria: "Hito",
      nivel: "alerta",
      titulo: `Inspección aduanera (BL ${bl})`,
      detalle: "La aduana inspeccionó la carga.",
      responsable: "Tercero",
      quien: "Aduana",
      base: "La inspección la decide la autoridad aduanera.",
    });
  }
  const recepcion = fechaHito(lote, "RECEPCION_PLANTA");
  if (recepcion) {
    h.push({
      fecha: recepcion,
      categoria: "Hito",
      nivel: "ok",
      titulo: `Recibido en planta (BL ${bl})`,
      detalle: "Ingreso físico registrado.",
      responsable: "—",
      quien: null,
      base: "Hecho registrado.",
    });
  }

  // Documentos que deberían existir ya (según el avance real del embarque).
  const docs = lote.documentos ?? [];
  if ((embarque || llegada) && !docs.some((d) => d.tipo === "B/L o AWB")) {
    h.push({
      fecha: embarque ?? llegada,
      categoria: "Documento",
      nivel: "alerta",
      titulo: `Falta el BL/AWB (BL ${bl})`,
      detalle: "El embarque ya salió y el documento de transporte no está cargado.",
      responsable: "Tercero",
      quien: naviera ?? "Naviera",
      base: "El BL lo emite la naviera.",
    });
  }
  if ((embarque || llegada) && !exp?.documentos.facturaComercial) {
    h.push({
      fecha: embarque ?? llegada,
      categoria: "Documento",
      nivel: "alerta",
      titulo: `Falta la factura comercial (BL ${bl})`,
      detalle: "Es necesaria para la declaración de importación.",
      responsable: "Tercero",
      quien: orden.proveedorExtranjero,
      base: "La factura comercial la emite el proveedor.",
    });
  }
  return h;
}

export function construirHistorialImportacion(
  orden: OrdenCompraIntl,
  ahora: Date,
): HechoImportacion[] {
  const hoy = ahora.toISOString().slice(0, 10);
  const hechos: HechoImportacion[] = [];

  hechos.push({
    fecha: orden.fechaOrden,
    categoria: "Hito",
    nivel: "info",
    titulo: "Orden creada",
    detalle: `${orden.numeroOrden} con ${orden.proveedorExtranjero}.`,
    responsable: "—",
    quien: null,
    base: "Hecho registrado.",
  });

  for (const lote of orden.lotes) hechos.push(...hechosDeEmbarque(lote, orden, hoy));

  for (const d of orden.documentos) {
    if (d.origen === "correo") {
      hechos.push({
        fecha: d.origenFecha ?? d.createdAt,
        categoria: "Documento",
        nivel: "info",
        titulo: "Documento recibido por correo",
        detalle: d.nombreOriginal,
        responsable: "—",
        quien: null,
        base: "Adjuntado automáticamente desde el correo.",
      });
    }
  }

  for (const p of orden.pagos) {
    if (p.estado === "Anulado") continue;
    const valor = `${p.concepto} (${p.moneda} ${p.valor.toLocaleString("es-CO")})`;
    if (p.estado === "Pagado") {
      const tarde = p.fechaPago && p.fechaVencimiento ? dias(p.fechaVencimiento, p.fechaPago) : 0;
      hechos.push({
        fecha: p.fechaPago ?? p.createdAt,
        categoria: "Pago",
        nivel: tarde > 0 ? "alerta" : "ok",
        titulo: tarde > 0 ? `Pagado con ${plural(tarde)} de retraso` : "Pagado",
        detalle: valor,
        responsable: tarde > 0 ? "Ricol" : "—",
        quien: p.responsable,
        base: tarde > 0 ? "Los pagos son una obligación de Ricol." : "Hecho registrado.",
      });
    } else if (p.fechaVencimiento && dias(p.fechaVencimiento, hoy) > 0) {
      const d = dias(p.fechaVencimiento, hoy);
      hechos.push({
        fecha: p.fechaVencimiento,
        categoria: "Pago",
        nivel: "problema",
        titulo: `Pago vencido hace ${plural(d)}`,
        detalle: valor,
        responsable: "Ricol",
        quien: p.responsable,
        base: "Los pagos son una obligación de Ricol.",
      });
    } else {
      hechos.push({
        fecha: p.fechaVencimiento ?? p.createdAt,
        categoria: "Pago",
        nivel: "info",
        titulo: "Pago pendiente",
        detalle: p.fechaVencimiento ? `${valor}; vence ${corta(p.fechaVencimiento)}.` : valor,
        responsable: "—",
        quien: null,
        base: "Aún no vence.",
      });
    }
  }

  for (const n of orden.novedades) {
    const abierta = n.estado !== "Resuelta";
    hechos.push({
      fecha: n.fechaDeteccion,
      categoria: "Novedad",
      nivel: abierta ? (n.prioridad === "Alta" ? "problema" : "alerta") : "ok",
      titulo: `${ETIQUETA_NOVEDAD[n.tipo] ?? n.tipo}${abierta ? "" : " (resuelta)"}`,
      detalle: `${n.descripcion}${n.fechaResolucion ? ` Resuelta el ${corta(n.fechaResolucion)}.` : ""}`,
      responsable:
        n.origen === "Interno" ? "Ricol" : n.origen === "Externo" ? "Tercero" : "Por determinar",
      quien: n.responsable,
      base: "Origen registrado en la novedad.",
    });
  }

  return hechos
    .filter((x) => x.fecha)
    .sort((a, b) =>
      (a.fecha as string).slice(0, 10).localeCompare((b.fecha as string).slice(0, 10)),
    );
}

export interface ResumenHistorial {
  retrasos: number;
  documentos: number;
  pagos: number;
  porResponsable: Record<"Ricol" | "Tercero" | "Por determinar", number>;
}

/** Cuenta solo los hechos con problema o alerta. */
export function resumirHistorial(hechos: HechoImportacion[]): ResumenHistorial {
  const r: ResumenHistorial = {
    retrasos: 0,
    documentos: 0,
    pagos: 0,
    porResponsable: { Ricol: 0, Tercero: 0, "Por determinar": 0 },
  };
  for (const h of hechos) {
    if (h.nivel !== "problema" && h.nivel !== "alerta") continue;
    if (h.categoria === "Retraso") r.retrasos += 1;
    if (h.categoria === "Documento") r.documentos += 1;
    if (h.categoria === "Pago") r.pagos += 1;
    if (h.responsable !== "—") r.porResponsable[h.responsable] += 1;
  }
  return r;
}
