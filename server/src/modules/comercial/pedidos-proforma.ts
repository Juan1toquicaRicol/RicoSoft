/**
 * Lógica pura de la proforma creada desde un pedido: qué se factura (lo
 * remisionado en Siesa) y qué retenciones aplican (lo que Siesa tiene
 * parametrizado para el cliente, con los porcentajes de la configuración de la
 * empresa).
 */

export interface LineaSiesaRemisionable {
  itemRowId: number | null;
  cantidadRemisionada: number;
}

/**
 * Cantidad remisionada de cada ítem del pedido, en el mismo orden. Las líneas
 * del pedido local y las de Siesa se emparejan por posición, y la posición solo
 * vale si el ítem coincide. Si no cuadran (distinto número de líneas o de ítems)
 * devuelve null: no se adivina.
 */
export function cantidadesRemisionadas(
  itemsPedido: { itemRowId: number | null }[],
  lineasSiesa: LineaSiesaRemisionable[],
): number[] | null {
  if (itemsPedido.length !== lineasSiesa.length) return null;
  const cantidades: number[] = [];
  for (let i = 0; i < lineasSiesa.length; i++) {
    if (itemsPedido[i].itemRowId !== lineasSiesa[i].itemRowId) return null;
    cantidades.push(lineasSiesa[i].cantidadRemisionada);
  }
  return cantidades;
}

/**
 * Lo que factura la proforma: lo remisionado si el pedido ya tiene remisiones;
 * si todavía no hay ninguna (o no está vinculado a Siesa), lo pedido.
 */
export function cantidadesAFacturar(pedidas: number[], remisionadas: number[] | null): number[] {
  if (remisionadas && remisionadas.some((c) => c > 0)) return remisionadas;
  return pedidas;
}

/** Clases de retención de Siesa (t038): Renta, IVA, ICA y su variante de Yumbo. */
export const CLASE_RETENCION = { RENTA: 1, IVA: 2, ICA: 3, ICA_YUMBO: 34 } as const;

export interface ParametrosRetencion {
  aplicaRetencion: boolean;
  retencionPct: number;
  aplicaRetencionIva: boolean;
  retencionIvaPct: number;
  aplicaIca: boolean;
  icaPct: number;
}

export interface PorcentajesRetencion {
  retencionFuentePct: number;
  retencionIvaPct: number;
  retencionIcaPct: number;
}

/** Parametrización de retenciones del cliente en Siesa (t047) para una clase. */
export interface RetencionClienteSiesa {
  clase: number;
  aplica: boolean;
  /** Llave fijada para el cliente; null = la llave sale del grupo impositivo del ítem. */
  llave: string | null;
}

/** Fila de t115: llave de retención de un grupo impositivo de ítems, por clase. */
export interface ReglaGrupoSiesa {
  grupo: string;
  clase: number;
  llave: string;
  /** true si la regla es para una geografía concreta (pais/depto/ciudad). */
  conGeografia: boolean;
}

/** Llave de retención (t040). `porcentajeBase` en %, `baseMinima` en moneda del documento. */
export interface LlaveRetencionSiesa {
  tasa: number;
  porcentajeBase: number;
  baseMinima: number;
}

export interface ConfiguracionRetencionSiesa {
  clientes: RetencionClienteSiesa[];
  /** itemRowId -> grupo impositivo (t120). */
  grupoPorItem: Map<number, string | null>;
  reglasGrupo: ReglaGrupoSiesa[];
  /** llave -> parámetros (t040). */
  llaves: Map<string, LlaveRetencionSiesa>;
}

export interface LineaRetencion {
  itemRowId: number | null;
  /** cantidad × precio, antes de descuentos (misma base que la proforma). */
  bruto: number;
  /** IVA de la línea (sobre el subtotal con descuento). */
  iva: number;
}

export interface ResultadoRetencionesSiesa {
  retenciones: ParametrosRetencion;
  advertencias: string[];
}

const redondear4 = (n: number): number => Math.round(n * 10_000) / 10_000;

/**
 * Retenciones de la proforma replicando el motor de Siesa: por cada clase que el
 * cliente tiene activa, la llave sale del cliente (t047) o, si no la fija, del grupo
 * impositivo del ítem (t115). Las líneas se agrupan por llave; la base es el bruto
 * (el IVA para ReteIVA) × % base de la llave, y la retención solo existe si esa base
 * alcanza la base mínima. La proforma guarda un porcentaje por clase, así que se
 * deja el porcentaje efectivo (retención / base de la clase, 4 decimales).
 *
 * Si una línea no tiene llave resoluble se usa el porcentaje de la configuración de
 * la empresa (comportamiento anterior) y se deja una advertencia. La base mínima solo
 * se evalúa en COP; en otra moneda no se compara y se advierte.
 */
export function calcularRetencionesSiesa(
  lineas: LineaRetencion[],
  moneda: string,
  config: ConfiguracionRetencionSiesa,
  porcentajes: PorcentajesRetencion,
): ResultadoRetencionesSiesa {
  const advertencias: string[] = [];
  const esCop = moneda.trim().toUpperCase() === "COP";
  let monedaAdvertida = false;

  const llaveDeLinea = (clase: number, cliente: RetencionClienteSiesa, l: LineaRetencion) => {
    if (cliente.llave) return cliente.llave;
    const grupo = l.itemRowId === null ? null : (config.grupoPorItem.get(l.itemRowId) ?? null);
    if (!grupo) return null;
    const candidatas = config.reglasGrupo.filter((r) => r.grupo === grupo && r.clase === clase);
    return (candidatas.find((r) => !r.conGeografia) ?? candidatas[0])?.llave ?? null;
  };

  /** Retención y base total de una clase. null = el cliente no la tiene activa. */
  const retencionDeClase = (
    clase: number,
    sobreIva: boolean,
    pctDefecto: number,
    usaRespaldo: boolean,
  ) => {
    const cliente = config.clientes.find((c) => c.clase === clase && c.aplica);
    if (!cliente) return null;
    const baseDeLinea = (l: LineaRetencion) => (sobreIva ? l.iva : l.bruto);
    const baseClase = lineas.reduce((a, l) => a + baseDeLinea(l), 0);
    const porLlave = new Map<string, number>();
    let retencion = 0;
    for (const l of lineas) {
      const llave = llaveDeLinea(clase, cliente, l);
      const llaveInfo = llave ? config.llaves.get(llave) : undefined;
      if (!llave || !llaveInfo) {
        // Verificado contra facturas reales: sin llave Siesa NO retiene renta ni ICA; solo ReteIVA
        // se resuelve por otra vía (compañía 3) y ahí se usa el porcentaje de la empresa.
        advertencias.push(
          usaRespaldo
            ? `Clase ${clase}: sin llave de retención en Siesa para el ítem ${l.itemRowId ?? "sin id"}; se usa el porcentaje de la configuración.`
            : `Clase ${clase}: sin llave de retención en Siesa para el ítem ${l.itemRowId ?? "sin id"}; no se retiene.`,
        );
        if (usaRespaldo) retencion += (baseDeLinea(l) * pctDefecto) / 100;
        continue;
      }
      porLlave.set(llave, (porLlave.get(llave) ?? 0) + baseDeLinea(l));
    }
    for (const [llave, baseBruta] of porLlave) {
      const info = config.llaves.get(llave)!;
      const base = baseBruta * (info.porcentajeBase / 100);
      if (!esCop && info.baseMinima > 0 && !monedaAdvertida) {
        monedaAdvertida = true;
        advertencias.push(
          `Moneda ${moneda}: no se compara la base mínima de retención (definida en COP).`,
        );
      }
      if (esCop && base < info.baseMinima) continue;
      if (base <= 0) continue;
      retencion += (base * info.tasa) / 100;
    }
    return { retencion, baseClase };
  };

  const resultado = (r: { retencion: number; baseClase: number } | null, pctDefecto: number) => {
    if (!r || r.retencion <= 0 || r.baseClase <= 0) {
      return { aplica: false, pct: pctDefecto };
    }
    return { aplica: true, pct: redondear4((r.retencion / r.baseClase) * 100) };
  };

  const renta = resultado(
    retencionDeClase(CLASE_RETENCION.RENTA, false, porcentajes.retencionFuentePct, false),
    porcentajes.retencionFuentePct,
  );
  const iva = resultado(
    retencionDeClase(CLASE_RETENCION.IVA, true, porcentajes.retencionIvaPct, true),
    porcentajes.retencionIvaPct,
  );
  const rIca = retencionDeClase(CLASE_RETENCION.ICA, false, porcentajes.retencionIcaPct, false);
  const rIcaYumbo = retencionDeClase(
    CLASE_RETENCION.ICA_YUMBO,
    false,
    porcentajes.retencionIcaPct,
    false,
  );
  const icaCombinado =
    rIca || rIcaYumbo
      ? {
          retencion: (rIca?.retencion ?? 0) + (rIcaYumbo?.retencion ?? 0),
          baseClase: rIca?.baseClase ?? rIcaYumbo?.baseClase ?? 0,
        }
      : null;
  const ica = resultado(icaCombinado, porcentajes.retencionIcaPct);

  return {
    retenciones: {
      aplicaRetencion: renta.aplica,
      retencionPct: renta.pct,
      aplicaRetencionIva: iva.aplica,
      retencionIvaPct: iva.pct,
      aplicaIca: ica.aplica,
      icaPct: ica.pct,
    },
    advertencias: [...new Set(advertencias)],
  };
}
