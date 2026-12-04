import { aCentavos } from "./conciliacion-saldo";

/**
 * Sugerencias de cruce abono ↔ factura (función PURA). Solo SUGIERE: nunca
 * crea una aplicación, la confirmación es siempre de una persona.
 *
 * Regla confirmada (P4, base): las sugerencias automáticas son SOLO por
 * coincidencia EXACTA de valor. Una diferencia de valor no genera sugerencia: el
 * abono queda en revisión y la persona lo relaciona a mano. Un valor que
 * coincide con varias facturas es AMBIGUO: se listan los candidatos y no se elige.
 *
 * Candidatos:
 *  - FACTURA: una factura abierta cuyo saldo por conciliar es igual al valor.
 *  - TOTAL_CLIENTE: la suma de TODAS las facturas abiertas de un mismo cliente
 *    (con 2 o más) es igual al valor. No se buscan subconjuntos arbitrarios
 *    (explotan combinatoriamente y producirían falsos positivos): eso es manual.
 *
 * Las señales de identidad (NIT, número de factura, nombre en la descripción
 * del banco) NO cambian si hay sugerencia: solo ordenan los candidatos y le
 * explican a la persona por qué se propone cada uno.
 */

export interface FacturaParaCruce {
  id: string;
  terceroRowId: number;
  terceroNit: string | null;
  terceroNombre: string | null;
  tipoDocto: string | null;
  prefijo: string | null;
  consecutivo: number | null;
  /** Saldo oficial menos lo ya aplicado sin verificar (COP). */
  saldoPorConciliar: number;
}

export type TipoSenalCruce =
  "VALOR_EXACTO" | "TOTAL_CLIENTE_EXACTO" | "NIT_EN_TEXTO" | "NUMERO_EN_TEXTO" | "NOMBRE_PARECIDO";

export interface SenalCruce {
  tipo: TipoSenalCruce;
  detalle: string;
}

export interface SugerenciaCruce {
  tipo: "FACTURA" | "TOTAL_CLIENTE";
  facturaIds: string[];
  terceroRowId: number;
  terceroNit: string | null;
  terceroNombre: string | null;
  total: number;
  senales: SenalCruce[];
  /** Solo para ordenar; no es una probabilidad. */
  puntaje: number;
  /** true si además del valor hay al menos una señal de identidad. */
  conIdentidad: boolean;
}

export interface ResultadoCruce {
  resultado: "UNICO" | "AMBIGUO" | "NINGUNO";
  sugerencias: SugerenciaCruce[];
}

const PESO: Record<TipoSenalCruce, number> = {
  VALOR_EXACTO: 1,
  TOTAL_CLIENTE_EXACTO: 1,
  NIT_EN_TEXTO: 100,
  NUMERO_EN_TEXTO: 80,
  NOMBRE_PARECIDO: 30,
};

const PALABRAS_VACIAS = new Set([
  "SAS",
  "SA",
  "LTDA",
  "LTD",
  "CIA",
  "SCA",
  "BIC",
  "DE",
  "DEL",
  "LA",
  "LAS",
  "LOS",
  "EL",
  "Y",
  "E",
  "S",
  "A",
  "EN",
  "CON",
  "POR",
  "COLOMBIA",
  "COLOMBIANA",
  "EMPRESA",
]);

/** Mayúsculas, sin tildes y solo letras/dígitos separados por espacios. */
export function normalizarTexto(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

/** Números que aparecen en el texto, sin puntos ni guiones internos (901.411.539 → 901411539). */
function numerosEnTexto(texto: string): Set<string> {
  const corridas = texto.match(/\d[\d.-]*\d|\d/g) ?? [];
  return new Set(corridas.map((c) => c.replace(/\D/g, "")).filter((c) => c.length > 0));
}

function palabrasSignificativas(nombre: string): string[] {
  return [
    ...new Set(
      normalizarTexto(nombre)
        .split(" ")
        .filter((p) => p.length >= 4 && !PALABRAS_VACIAS.has(p) && !/^\d+$/.test(p)),
    ),
  ];
}

function senalesDeIdentidad(
  descripcion: string,
  nit: string | null,
  nombre: string | null,
  facturas: FacturaParaCruce[],
): SenalCruce[] {
  const senales: SenalCruce[] = [];
  const numeros = numerosEnTexto(descripcion);

  const nitDigitos = nit?.replace(/\D/g, "") ?? "";
  if (nitDigitos.length >= 6) {
    const coincide = [...numeros].some(
      (n) => n === nitDigitos || (n.length === nitDigitos.length + 1 && n.startsWith(nitDigitos)),
    );
    if (coincide)
      senales.push({ tipo: "NIT_EN_TEXTO", detalle: `NIT ${nitDigitos} en la descripción` });
  }

  for (const f of facturas) {
    if (
      f.consecutivo != null &&
      String(f.consecutivo).length >= 3 &&
      numeros.has(String(f.consecutivo))
    ) {
      const etiqueta = [f.prefijo, f.consecutivo].filter((p) => p != null && p !== "").join("-");
      senales.push({
        tipo: "NUMERO_EN_TEXTO",
        detalle: `Número de factura ${f.tipoDocto ?? ""} ${etiqueta} en la descripción`.replace(
          /\s+/g,
          " ",
        ),
      });
    }
  }

  if (nombre) {
    const palabras = palabrasSignificativas(nombre);
    const enTexto = new Set(normalizarTexto(descripcion).split(" "));
    const halladas = palabras.filter((p) => enTexto.has(p));
    const necesarias = palabras.length >= 2 ? 2 : 1;
    if (palabras.length > 0 && halladas.length >= necesarias) {
      senales.push({ tipo: "NOMBRE_PARECIDO", detalle: `Nombre: ${halladas.join(", ")}` });
    }
  }
  return senales;
}

const puntaje = (senales: SenalCruce[]) => senales.reduce((acc, s) => acc + PESO[s.tipo], 0);

export function sugerirCruces(
  movimiento: { valorPendiente: number; descripcion: string },
  facturas: FacturaParaCruce[],
  maxCandidatos = 10,
): ResultadoCruce {
  const valor = aCentavos(movimiento.valorPendiente);
  if (valor <= 0) return { resultado: "NINGUNO", sugerencias: [] };

  const abiertas = facturas.filter((f) => aCentavos(f.saldoPorConciliar) > 0);
  const candidatas: SugerenciaCruce[] = [];

  // 1) Una factura con el mismo valor.
  for (const f of abiertas) {
    if (aCentavos(f.saldoPorConciliar) !== valor) continue;
    const senales: SenalCruce[] = [
      { tipo: "VALOR_EXACTO", detalle: "El valor del abono es igual al saldo de la factura" },
      ...senalesDeIdentidad(movimiento.descripcion, f.terceroNit, f.terceroNombre, [f]),
    ];
    candidatas.push({
      tipo: "FACTURA",
      facturaIds: [f.id],
      terceroRowId: f.terceroRowId,
      terceroNit: f.terceroNit,
      terceroNombre: f.terceroNombre,
      total: f.saldoPorConciliar,
      senales,
      puntaje: puntaje(senales),
      conIdentidad: senales.length > 1,
    });
  }

  // 2) Todas las facturas abiertas de un cliente (2 o más) suman el valor.
  const porCliente = new Map<number, FacturaParaCruce[]>();
  for (const f of abiertas) {
    const lista = porCliente.get(f.terceroRowId) ?? [];
    lista.push(f);
    porCliente.set(f.terceroRowId, lista);
  }
  for (const [terceroRowId, lista] of porCliente) {
    if (lista.length < 2) continue;
    const suma = lista.reduce((acc, f) => acc + aCentavos(f.saldoPorConciliar), 0);
    if (suma !== valor) continue;
    const primera = lista[0];
    const senales: SenalCruce[] = [
      {
        tipo: "TOTAL_CLIENTE_EXACTO",
        detalle: `El valor es igual a la suma de las ${lista.length} facturas abiertas del cliente`,
      },
      ...senalesDeIdentidad(
        movimiento.descripcion,
        primera.terceroNit,
        primera.terceroNombre,
        lista,
      ),
    ];
    candidatas.push({
      tipo: "TOTAL_CLIENTE",
      facturaIds: lista.map((f) => f.id),
      terceroRowId,
      terceroNit: primera.terceroNit,
      terceroNombre: primera.terceroNombre,
      total: suma / 100,
      senales,
      puntaje: puntaje(senales),
      conIdentidad: senales.length > 1,
    });
  }

  if (candidatas.length === 0) return { resultado: "NINGUNO", sugerencias: [] };
  candidatas.sort(
    (a, b) => b.puntaje - a.puntaje || (a.terceroNombre ?? "").localeCompare(b.terceroNombre ?? ""),
  );
  return {
    resultado: candidatas.length === 1 ? "UNICO" : "AMBIGUO",
    sugerencias: candidatas.slice(0, maxCandidatos),
  };
}
