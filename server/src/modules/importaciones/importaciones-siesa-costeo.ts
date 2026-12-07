import type { CostoConceptoSiesa } from "../integraciones-siesa/siesa-importaciones.service";

/**
 * Compara el costeo de un embarque en RicoSoft con el costo acumulado del IMP
 * en Siesa, agrupado en las mismas columnas del costeo de RicoSoft. Puro y sin
 * efectos: Siesa solo se lee y el costeo de RicoSoft no se modifica.
 *
 * Mapeo de conceptos de Siesa (prefijo del id, verificado con datos reales):
 *  - O-* (factura del proveedor, fletes y seguros internacionales) → CIF.
 *  - N-AR (aranceles) → arancel.   - D-FN (fletes de destino) → fletes nacionales.
 *  - D-AG (agente aduanero) → agenciamiento.   - cualquier otro → otros costos.
 * IVA y diferencia en cambio no se comparan: Siesa no los acumula como costo.
 */

export type ClaveCosto = "cif" | "arancel" | "fletesNacionales" | "agenciamiento" | "otros";

export function clasificarConceptoSiesa(cptoId: string): ClaveCosto {
  const id = cptoId.toUpperCase();
  if (id.startsWith("O-")) return "cif";
  if (id === "N-AR") return "arancel";
  if (id === "D-FN") return "fletesNacionales";
  if (id === "D-AG") return "agenciamiento";
  return "otros";
}

export interface ResumenCostosSiesa {
  cifUsd: number | null;
  porClave: Record<ClaveCosto, number>;
  totalCop: number;
  conceptos: CostoConceptoSiesa[];
}

export function resumirCostosSiesa(conceptos: CostoConceptoSiesa[]): ResumenCostosSiesa {
  const porClave: Record<ClaveCosto, number> = {
    cif: 0,
    arancel: 0,
    fletesNacionales: 0,
    agenciamiento: 0,
    otros: 0,
  };
  let cifUsd = 0;
  let hayCifUsd = false;
  for (const c of conceptos) {
    const clave = clasificarConceptoSiesa(c.cptoId);
    porClave[clave] += c.costoLocal;
    if (clave === "cif" && c.moneda?.toUpperCase() === "USD") {
      cifUsd += c.costoDocumento;
      hayCifUsd = true;
    }
  }
  return {
    cifUsd: hayCifUsd ? cifUsd : null,
    porClave,
    totalCop: Object.values(porClave).reduce((a, b) => a + b, 0),
    conceptos,
  };
}

export interface CosteoRicosoftSumado {
  valorCifCop: number;
  arancelCop: number;
  fletesNacionalesCop: number;
  agenciamientoCop: number;
  otrosCostosCop: number;
  esProvisional: boolean;
}

export interface FilaComparacionCosteo {
  clave: ClaveCosto | "total";
  etiqueta: string;
  siesa: number;
  ricosoft: number;
  diferencia: number;
  /** Diferencia relativa a Siesa; null si Siesa es 0. */
  porcentaje: number | null;
  alerta: boolean;
}

export interface ComparacionCosteo {
  estado: "COMPARADO" | "SIN_COSTOS_SIESA" | "SIN_COSTEO_RICOSOFT";
  provisional: boolean;
  filas: FilaComparacionCosteo[];
}

const ETIQUETAS: Record<ClaveCosto, string> = {
  cif: "Valor CIF (factura + fletes y seguros internacionales)",
  arancel: "Aranceles",
  fletesNacionales: "Fletes nacionales",
  agenciamiento: "Agenciamiento aduanero",
  otros: "Otros costos (naviera, puerto, nacionalización…)",
};

/** Una diferencia es alerta si pasa de $1.000 COP y del 1 % del valor de Siesa. */
export function esDiferenciaRelevante(siesa: number, ricosoft: number): boolean {
  const dif = Math.abs(ricosoft - siesa);
  return dif > 1000 && dif > Math.abs(siesa) * 0.01;
}

export function compararCosteo(
  siesa: ResumenCostosSiesa,
  ricosoft: CosteoRicosoftSumado | null,
): ComparacionCosteo {
  const hayCostosSiesa = siesa.conceptos.length > 0;
  if (!ricosoft || !hayCostosSiesa) {
    return {
      estado: !hayCostosSiesa ? "SIN_COSTOS_SIESA" : "SIN_COSTEO_RICOSOFT",
      provisional: ricosoft?.esProvisional ?? false,
      filas: [],
    };
  }
  const rs: Record<ClaveCosto, number> = {
    cif: ricosoft.valorCifCop,
    arancel: ricosoft.arancelCop,
    fletesNacionales: ricosoft.fletesNacionalesCop,
    agenciamiento: ricosoft.agenciamientoCop,
    otros: ricosoft.otrosCostosCop,
  };
  const fila = (
    clave: ClaveCosto | "total",
    etiqueta: string,
    s: number,
    r: number,
  ): FilaComparacionCosteo => ({
    clave,
    etiqueta,
    siesa: s,
    ricosoft: r,
    diferencia: r - s,
    porcentaje: s === 0 ? null : (r - s) / s,
    alerta: esDiferenciaRelevante(s, r),
  });
  const claves = Object.keys(ETIQUETAS) as ClaveCosto[];
  const filas = claves.map((k) => fila(k, ETIQUETAS[k], siesa.porClave[k], rs[k]));
  filas.push(
    fila(
      "total",
      "Total comparable",
      siesa.totalCop,
      claves.reduce((a, k) => a + rs[k], 0),
    ),
  );
  return { estado: "COMPARADO", provisional: ricosoft.esProvisional, filas };
}
