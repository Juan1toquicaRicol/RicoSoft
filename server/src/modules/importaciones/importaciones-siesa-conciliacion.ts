import type { DocumentoImportacionSiesa } from "../integraciones-siesa/siesa-importaciones.service";

/**
 * Compara un embarque de RicoSoft con su documento IMP de Siesa y propone la
 * conciliación. Puro y sin efectos: nada se escribe aquí — el usuario aplica la
 * sugerencia con el endpoint de asignaciones que ya existe (con su permiso de
 * recibir y su control de concurrencia).
 */

const TOLERANCIA = 0.0001;
const distintas = (a: number, b: number) => Math.abs(a - b) > TOLERANCIA;

export interface ItemOrdenParaComparar {
  id: string;
  descripcion: string;
  itemRowId: number | null;
  cantidad: number;
}

export interface AsignacionParaComparar {
  itemId: string;
  cantidad: number;
  recibida: number;
  conciliada: number;
  documentoSiesa: string | null;
  actualizadoEn: string | null;
}

export interface SugerenciaConciliacion {
  cantidad: number;
  recibida: number;
  conciliada: number;
  documentoSiesa: string;
}

export interface LineaComparada {
  itemRowId: number;
  itemId: string | null;
  descripcion: string;
  siesa: { importada: number; nacionalizada: number; entrada: number };
  ricosoft: { asignada: number; recibida: number; conciliada: number } | null;
  sugerencia: SugerenciaConciliacion | null;
  actualizadoEn: string | null;
  diferencias: string[];
}

export interface ComparacionLoteSiesa {
  lineas: LineaComparada[];
  alertas: string[];
}

export function compararLoteConSiesa(
  items: ItemOrdenParaComparar[],
  asignaciones: AsignacionParaComparar[],
  doc: DocumentoImportacionSiesa,
  hoy: string,
): ComparacionLoteSiesa {
  // Un ítem puede tener varias líneas en el documento: se suman.
  const porItem = new Map<
    number,
    { descripcion: string; importada: number; nacionalizada: number; entrada: number }
  >();
  for (const l of doc.lineas) {
    const previo = porItem.get(l.itemRowId);
    porItem.set(l.itemRowId, {
      descripcion: previo?.descripcion ?? l.descripcion ?? l.referencia ?? `Ítem ${l.itemRowId}`,
      importada: (previo?.importada ?? 0) + l.cantidadImportada,
      nacionalizada: (previo?.nacionalizada ?? 0) + l.cantidadNacionalizada,
      entrada: (previo?.entrada ?? 0) + l.cantidadEntrada,
    });
  }

  const lineas: LineaComparada[] = [];
  for (const [itemRowId, s] of porItem) {
    const item = items.find((i) => i.itemRowId === itemRowId) ?? null;
    const asig = item ? asignaciones.find((a) => a.itemId === item.id) : undefined;
    const diferencias: string[] = [];
    let sugerencia: SugerenciaConciliacion | null = null;

    if (!item) {
      diferencias.push("Este ítem del documento de Siesa no está vinculado en la orden.");
    } else {
      const asignada = asig?.cantidad ?? 0;
      const recibida = asig?.recibida ?? 0;
      const conciliada = asig?.conciliada ?? 0;
      if (asignada > 0 && distintas(s.importada, asignada)) {
        diferencias.push(`Siesa importa ${s.importada} y el embarque tiene asignado ${asignada}.`);
      }
      if (s.entrada > conciliada + TOLERANCIA) {
        diferencias.push(
          `Siesa registra entrada de ${s.entrada}; aquí hay ${conciliada} conciliado.`,
        );
        const cantidad = asignada > 0 ? asignada : s.importada;
        if (s.entrada <= cantidad + TOLERANCIA && cantidad <= item.cantidad + TOLERANCIA) {
          sugerencia = {
            cantidad,
            recibida: Math.max(recibida, s.entrada),
            conciliada: s.entrada,
            documentoSiesa: doc.numero,
          };
        } else {
          diferencias.push(
            "La entrada de Siesa supera lo asignado u ordenado: revísalo antes de conciliar.",
          );
        }
      } else if (conciliada > s.entrada + TOLERANCIA) {
        diferencias.push(
          `Aquí hay ${conciliada} conciliado y Siesa solo registra entrada de ${s.entrada}.`,
        );
      }
    }

    lineas.push({
      itemRowId,
      itemId: item?.id ?? null,
      descripcion: item?.descripcion ?? s.descripcion,
      siesa: { importada: s.importada, nacionalizada: s.nacionalizada, entrada: s.entrada },
      ricosoft: item
        ? {
            asignada: asig?.cantidad ?? 0,
            recibida: asig?.recibida ?? 0,
            conciliada: asig?.conciliada ?? 0,
          }
        : null,
      sugerencia,
      actualizadoEn: asig?.actualizadoEn ?? null,
      diferencias,
    });
  }

  // Ítems asignados aquí con cantidad que Siesa no trae en este documento.
  for (const a of asignaciones) {
    const item = items.find((i) => i.id === a.itemId);
    if (!item?.itemRowId || a.cantidad <= 0 || porItem.has(item.itemRowId)) continue;
    lineas.push({
      itemRowId: item.itemRowId,
      itemId: item.id,
      descripcion: item.descripcion,
      siesa: { importada: 0, nacionalizada: 0, entrada: 0 },
      ricosoft: { asignada: a.cantidad, recibida: a.recibida, conciliada: a.conciliada },
      sugerencia: null,
      actualizadoEn: a.actualizadoEn,
      diferencias: ["El documento de Siesa no incluye este ítem."],
    });
  }

  const alertas: string[] = [];
  if (doc.estado === "ANULADO") alertas.push("El documento está anulado en Siesa.");
  const sinEntrada = lineas.every((l) => l.siesa.entrada <= 0);
  if (
    doc.fechaArribo &&
    doc.fechaArribo < hoy &&
    sinEntrada &&
    doc.estado !== "ANULADO" &&
    doc.estado !== "CUMPLIDO"
  ) {
    alertas.push(`Debió llegar el ${doc.fechaArribo} y Siesa aún no registra entrada.`);
  }
  return { lineas, alertas };
}

/** Puntaje de coincidencia entre un documento de Siesa y una orden (ítems en común). */
export function puntajeCandidato(
  itemRowIdsOrden: number[],
  cantidadPorItemOrden: Map<number, number>,
  doc: DocumentoImportacionSiesa,
): { enComun: number; cantidadesCoinciden: number } {
  let enComun = 0;
  let cantidadesCoinciden = 0;
  for (const l of doc.lineas) {
    if (!itemRowIdsOrden.includes(l.itemRowId)) continue;
    enComun += 1;
    const ordenada = cantidadPorItemOrden.get(l.itemRowId);
    if (ordenada !== undefined && ordenada + TOLERANCIA >= l.cantidadImportada)
      cantidadesCoinciden += 1;
  }
  return { enComun, cantidadesCoinciden };
}
