import { aCentavos } from "./conciliacion-saldo";

/**
 * Sugerencias de cruce abono ↔ factura (función PURA). Solo SUGIERE: nunca
 * crea una aplicación, la confirmación es siempre de una persona.
 *
 * Sin saber quién paga, solo vale el valor EXACTO: una factura, o la suma de
 * TODAS las facturas abiertas de un cliente. No se buscan combinaciones.
 *
 * Con el cliente reconocido (NIT en la descripción o, si no lo hay, el nombre):
 *  - las facturas cuyo número escribió el cliente;
 *  - una factura, o de 2 a 6, que sumen el pago (con un peso de redondeo);
 *  - una factura apenas mayor que el pago (hasta 2 %: retención o descuento);
 *  - si nada cuadra, abono a sus facturas más antiguas.
 *
 * Cada sugerencia trae el reparto propuesto y su confianza. Un pago puede venir
 * de un tercero distinto al facturado, así que las coincidencias exactas de otros
 * clientes se siguen listando, más abajo.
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
  /** Días desde que venció (si es positivo) o días para vencer (si es negativo). */
  diasMora?: number;
}

export interface TerceroParaCruce {
  rowId: number;
  nit: string | null;
  nombre: string | null;
}

export type TipoSenalCruce =
  | "VALOR_EXACTO"
  | "TOTAL_CLIENTE_EXACTO"
  | "NIT_EN_TEXTO"
  | "NUMERO_EN_TEXTO"
  | "NOMBRE_PARECIDO"
  | "VALOR_CERCANO"
  | "FACTURA_MAS_ANTIGUA";

export interface SenalCruce {
  tipo: TipoSenalCruce;
  detalle: string;
}

export type ConfianzaCruce = "ALTA" | "MEDIA" | "BAJA";

export interface SugerenciaCruce {
  tipo: "FACTURA" | "TOTAL_CLIENTE" | "FACTURA_ANTIGUA";
  facturaIds: string[];
  terceroRowId: number;
  terceroNit: string | null;
  terceroNombre: string | null;
  /** Saldo de las facturas propuestas. */
  total: number;
  /** Cuánto aplicar a cada factura; nunca supera su saldo ni el pago. */
  reparto: { facturaId: string; valor: number }[];
  /** Parte del pago que el reparto deja sin asignar. */
  sinAsignar: number;
  confianza: ConfianzaCruce;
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

/** Prefijos de descripción a omitir para limpiar. */
const PREFIJOS_A_OMITIR = ["PAGO A", "PAGO DE", "NOMINA", "RETIRO", "TRANSFERENCIA DE"];

/** Palabras que escribe el banco: no identifican a nadie ("PROV" no es PROVIPACK). */
const PALABRAS_DEL_BANCO = new Set([
  "PAGO",
  "PROV",
  "PROVEEDOR",
  "PROVEEDORES",
  "INTERBANC",
  "TRANSFERENCIA",
  "VIRTUAL",
  "OESTE",
  "CONSIG",
  "CONSIGNACION",
  "LOCAL",
  "REFEREN",
  "EFECTIVO",
  "REDES",
  "CUENTA",
  "ABONO",
  "FACTURA",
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

/** Limpia descripción: omite prefijos como "PAGO A", "NOMINA", etc. */
export function limpiarDescripcion(texto: string): string {
  let desc = normalizarTexto(texto);
  for (const prefijo of PREFIJOS_A_OMITIR) {
    if (desc.startsWith(prefijo)) {
      desc = desc.slice(prefijo.length).trim();
      break;
    }
  }
  return desc;
}

/** Busca terceros cuyo nombre sea similar a la descripción. Retorna rowId → similitud. */
export function buscarTercerosPorDescripcion(
  descripcion: string,
  terceros: TerceroParaCruce[],
  umbralSimilitud = 0.5,
): Map<number, number> {
  const palDescripcion = palabrasSignificativas(limpiarDescripcion(descripcion)).filter(
    (p) => !PALABRAS_DEL_BANCO.has(p),
  );
  const resultado = new Map<number, number>();
  if (palDescripcion.length === 0) return resultado;

  for (const t of terceros) {
    if (!t.nombre) continue;
    const palTercero = palabrasSignificativas(t.nombre);
    if (palTercero.length === 0) continue;

    // Una palabra del banco coincide si es igual o abreviatura (prefijo ≥ 4) de la del tercero.
    const halladas = palTercero.filter((pt) =>
      palDescripcion.some((pd) => pd === pt || (pd.length >= 4 && pt.startsWith(pd))),
    ).length;
    const necesarias = palTercero.length >= 2 ? 2 : 1;
    if (halladas < necesarias) continue;

    const sim = halladas / palTercero.length;
    if (sim >= umbralSimilitud) resultado.set(t.rowId, sim);
  }
  return resultado;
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

  const nitDigitos = nitEnTexto(descripcion, nit);
  if (nitDigitos)
    senales.push({ tipo: "NIT_EN_TEXTO", detalle: `NIT ${nitDigitos} en la descripción` });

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

function nitEnTexto(descripcion: string, nit: string | null): string | null {
  const digitos = nit?.replace(/\D/g, "") ?? "";
  if (digitos.length < 6) return null;
  // El banco puede escribirlo con el dígito de verificación pegado.
  const esta = [...numerosEnTexto(descripcion)].some(
    (n) => n === digitos || (n.length === digitos.length + 1 && n.startsWith(digitos)),
  );
  return esta ? digitos : null;
}

/** Un peso: los bancos y Siesa redondean distinto. Solo con el cliente reconocido. */
const REDONDEO = 100;
/** Hasta cuánto menos que la factura puede llegar un pago con retención o descuento. */
const MARGEN_RETENCION = 0.02;

/** Tope para que la búsqueda de combinaciones sea barata. */
const MAX_FACTURAS_COMBINAR = 20;
const MAX_TAMANO_COMBINACION = 6;
const MAX_COMBINACIONES = 3;

/** Orden de las sugerencias: mientras más alto, más evidencia tiene. */
const NIVEL = {
  NUMERO: 900,
  NIT_EXACTO: 850,
  NIT_SUMA: 800,
  NOMBRE_EXACTO: 700,
  NOMBRE_SUMA: 650,
  NIT_CERCANO: 600,
  VALOR_UNICO: 500,
  NOMBRE_CERCANO: 450,
  NIT_ABONO: 400,
  VALOR_REPETIDO: 300,
  NOMBRE_ABONO: 200,
} as const;

type Identidad = "NIT" | "NOMBRE" | null;

const saldoDe = (f: FacturaParaCruce) => aCentavos(f.saldoPorConciliar);
const sumar = (lista: FacturaParaCruce[]) => lista.reduce((acc, f) => acc + saldoDe(f), 0);
const enPesos = (centavos: number) => `$ ${Math.round(centavos / 100).toLocaleString("es-CO")}`;

/**
 * Combinaciones de facturas que suman `objetivo` centavos, primero las que usan
 * las más antiguas (la lista llega ordenada así). Solo cuenta como distinta la
 * que cambia los valores: dos facturas iguales son la misma opción.
 */
function combinaciones(
  facturas: FacturaParaCruce[],
  objetivo: number,
  minimo = 2,
): FacturaParaCruce[][] {
  const lista = facturas.slice(0, MAX_FACTURAS_COMBINAR);
  const halladas = new Map<string, number[]>();
  const buscar = (desde: number, elegidas: number[], resto: number) => {
    if (elegidas.length >= minimo && Math.abs(resto) <= REDONDEO) {
      const valores = elegidas
        .map((i) => saldoDe(lista[i]))
        .sort((a, b) => a - b)
        .join("+");
      const previa = halladas.get(valores);
      if (!previa || elegidas[elegidas.length - 1] < previa[previa.length - 1]) {
        halladas.set(valores, elegidas);
      }
      return;
    }
    if (elegidas.length === MAX_TAMANO_COMBINACION) return;
    for (let i = desde; i < lista.length; i += 1) {
      const saldo = saldoDe(lista[i]);
      if (saldo <= resto + REDONDEO) buscar(i + 1, [...elegidas, i], resto - saldo);
    }
  };
  buscar(0, [], objetivo);
  return [...halladas.values()]
    .sort((a, b) => a[a.length - 1] - b[b.length - 1] || a.length - b.length)
    .slice(0, MAX_COMBINACIONES)
    .map((indices) => indices.map((i) => lista[i]));
}

/** Reparte el pago en orden: cada factura recibe su saldo o lo que quede. */
function repartir(facturas: FacturaParaCruce[], valor: number) {
  let resto = valor;
  const usadas: { factura: FacturaParaCruce; centavos: number }[] = [];
  for (const factura of facturas) {
    const centavos = Math.min(saldoDe(factura), resto);
    if (centavos <= 0) break;
    usadas.push({ factura, centavos });
    resto -= centavos;
  }
  return { usadas, sinAsignar: resto };
}

/** Facturas del cliente cuyo número aparece escrito en la descripción. */
function facturasCitadas(
  descripcion: string,
  lista: FacturaParaCruce[],
  identidad: Identidad,
): FacturaParaCruce[] {
  const nit = lista[0].terceroNit?.replace(/\D/g, "") || null;
  const numeros = [...numerosEnTexto(descripcion)].filter((n) => !nit || !n.startsWith(nit));
  const citadas = lista.filter((f) => {
    const numero = f.consecutivo == null ? "" : String(f.consecutivo);
    if (numero.length < 4) return false;
    // Con el cliente reconocido, el número puede venir pegado a otro ("FACTURA33046331").
    return numeros.some(
      (n) => n === numero || (identidad !== null && numero.length >= 5 && n.startsWith(numero)),
    );
  });
  if (citadas.length === 0 || identidad === null) return citadas;

  // "FVE30642 647": el segundo número suele venir abreviado a sus últimas cifras.
  const abreviados = numeros.filter((n) => n.length === 3 || n.length === 4);
  const extras = lista.filter((f) => {
    const numero = f.consecutivo == null ? "" : String(f.consecutivo);
    return (
      !citadas.includes(f) &&
      abreviados.some(
        (corto) =>
          numero.endsWith(corto) &&
          citadas.some((c) => String(c.consecutivo).startsWith(numero.slice(0, -corto.length))),
      )
    );
  });
  return [...citadas, ...extras];
}

export function sugerirCruces(
  movimiento: { valorPendiente: number; descripcion: string },
  facturas: FacturaParaCruce[],
  terceros?: TerceroParaCruce[],
  maxCandidatos = 10,
): ResultadoCruce {
  const valor = aCentavos(movimiento.valorPendiente);
  if (valor <= 0) return { resultado: "NINGUNO", sugerencias: [] };
  const { descripcion } = movimiento;

  // Más antigua primero: mayor mora; sin fecha de vencimiento al final.
  const abiertas = facturas
    .filter((f) => saldoDe(f) > 0)
    .sort(
      (a, b) =>
        (b.diasMora ?? Number.NEGATIVE_INFINITY) - (a.diasMora ?? Number.NEGATIVE_INFINITY) ||
        (a.consecutivo ?? 0) - (b.consecutivo ?? 0),
    );
  const porCliente = new Map<number, FacturaParaCruce[]>();
  for (const f of abiertas) {
    const lista = porCliente.get(f.terceroRowId) ?? [];
    lista.push(f);
    porCliente.set(f.terceroRowId, lista);
  }

  const conNit = new Set(
    [...porCliente]
      .filter(([, lista]) => nitEnTexto(descripcion, lista[0].terceroNit))
      .map(([id]) => id),
  );
  // Si el NIT ya dice quién es, el parecido de nombres solo estorba.
  const similares =
    terceros && conNit.size === 0
      ? buscarTercerosPorDescripcion(descripcion, terceros)
      : new Map<number, number>();

  const senalesDe = (lista: FacturaParaCruce[]): SenalCruce[] => {
    const { terceroRowId, terceroNit, terceroNombre } = lista[0];
    const senales = senalesDeIdentidad(descripcion, terceroNit, terceroNombre, lista);
    if (
      similares.has(terceroRowId) &&
      !senales.some((s) => s.tipo === "NIT_EN_TEXTO" || s.tipo === "NOMBRE_PARECIDO")
    ) {
      senales.push({
        tipo: "NOMBRE_PARECIDO",
        detalle: `La descripción del banco coincide con el cliente ${terceroNombre ?? ""}`.trim(),
      });
    }
    return senales;
  };
  const identidades = new Map<number, Identidad>();
  const identidadDe = (terceroRowId: number): Identidad => {
    if (conNit.has(terceroRowId)) return "NIT";
    let identidad = identidades.get(terceroRowId);
    if (identidad === undefined) {
      const lista = porCliente.get(terceroRowId)!;
      identidad = senalesDe(lista).some((s) => s.tipo === "NOMBRE_PARECIDO") ? "NOMBRE" : null;
      identidades.set(terceroRowId, identidad);
    }
    return identidad;
  };

  const porClave = new Map<string, SugerenciaCruce>();
  const clientesCubiertos = new Set<number>();
  const proponer = (c: {
    lista: FacturaParaCruce[];
    tipo: SugerenciaCruce["tipo"];
    nivel: number;
    confianza: ConfianzaCruce;
    senales: SenalCruce[];
  }) => {
    const { usadas, sinAsignar } = repartir(c.lista, valor);
    if (usadas.length === 0) return;
    const { terceroRowId, terceroNit, terceroNombre } = usadas[0].factura;
    clientesCubiertos.add(terceroRowId);
    const facturaIds = usadas.map((u) => u.factura.id);
    const clave = [...facturaIds].sort().join("|");
    const puntaje = c.nivel + Math.round((similares.get(terceroRowId) ?? 0) * 10);
    if ((porClave.get(clave)?.puntaje ?? -1) >= puntaje) return;
    porClave.set(clave, {
      tipo: c.tipo,
      facturaIds,
      terceroRowId,
      terceroNit,
      terceroNombre,
      total: sumar(usadas.map((u) => u.factura)) / 100,
      reparto: usadas.map((u) => ({ facturaId: u.factura.id, valor: u.centavos / 100 })),
      sinAsignar: sinAsignar / 100,
      confianza: c.confianza,
      senales: c.senales,
      puntaje,
      conIdentidad: c.senales.some((s) =>
        ["NIT_EN_TEXTO", "NUMERO_EN_TEXTO", "NOMBRE_PARECIDO"].includes(s.tipo),
      ),
    });
  };

  // 1) Facturas cuyo número escribió el cliente.
  for (const [terceroRowId, lista] of porCliente) {
    if (conNit.size > 0 && !conNit.has(terceroRowId)) continue;
    const identidad = identidadDe(terceroRowId);
    let citadas = facturasCitadas(descripcion, lista, identidad);
    if (citadas.length === 0) continue;
    const falta = valor - sumar(citadas);
    // Sin saber quién es, un número solo vale si además cuadra el valor.
    if (identidad === null && Math.abs(falta) > 0) continue;
    if (falta > REDONDEO) {
      const otras = lista.filter((f) => !citadas.includes(f));
      citadas = [...citadas, ...(combinaciones(otras, falta, 1)[0] ?? otras)];
    }
    const cuadra = repartir(citadas, valor).sinAsignar <= REDONDEO;
    proponer({
      lista: citadas,
      tipo: citadas.length === 1 ? "FACTURA" : "TOTAL_CLIENTE",
      nivel: NIVEL.NUMERO,
      confianza: identidad === "NIT" && cuadra ? "ALTA" : "MEDIA",
      senales: [
        ...(Math.abs(sumar(citadas) - valor) <= REDONDEO
          ? [{ tipo: "VALOR_EXACTO" as const, detalle: "El pago cuadra con el saldo" }]
          : []),
        ...senalesDe(citadas),
      ],
    });
  }

  // 2) Una factura con el mismo valor.
  const iguales = abiertas.filter((f) => {
    const diferencia = Math.abs(saldoDe(f) - valor);
    return diferencia === 0 || (diferencia <= REDONDEO && identidadDe(f.terceroRowId) !== null);
  });
  const anonimas = iguales.filter((f) => identidadDe(f.terceroRowId) === null);
  const yaVista = new Set<number>();
  for (const f of iguales) {
    const identidad = identidadDe(f.terceroRowId);
    const primera = !yaVista.has(f.terceroRowId);
    yaVista.add(f.terceroRowId);
    const unica = anonimas.length === 1 && conNit.size === 0;
    proponer({
      lista: [f],
      tipo: "FACTURA",
      nivel:
        identidad === "NIT"
          ? NIVEL.NIT_EXACTO
          : identidad === "NOMBRE"
            ? NIVEL.NOMBRE_EXACTO
            : unica
              ? NIVEL.VALOR_UNICO
              : NIVEL.VALOR_REPETIDO,
      // Entre facturas iguales del mismo cliente se paga primero la más antigua.
      confianza:
        identidad === "NIT" && primera ? "ALTA" : identidad !== null || unica ? "MEDIA" : "BAJA",
      senales: [
        { tipo: "VALOR_EXACTO", detalle: "El valor del pago es igual al saldo de la factura" },
        ...senalesDe([f]),
      ],
    });
  }

  // 3) Varias facturas de un cliente suman el pago. Sin reconocerlo, solo si son TODAS.
  for (const [terceroRowId, lista] of porCliente) {
    if (lista.length < 2) continue;
    const identidad = identidadDe(terceroRowId);
    const todas = Math.abs(sumar(lista) - valor) <= (identidad ? REDONDEO : 0);
    const yaCuadra = iguales.some((f) => f.terceroRowId === terceroRowId);
    const opciones = todas ? [lista] : identidad && !yaCuadra ? combinaciones(lista, valor) : [];
    const nivel =
      identidad === "NIT"
        ? NIVEL.NIT_SUMA
        : identidad === "NOMBRE"
          ? NIVEL.NOMBRE_SUMA
          : NIVEL.VALOR_REPETIDO;
    opciones.forEach((elegidas, i) =>
      proponer({
        lista: elegidas,
        tipo: "TOTAL_CLIENTE",
        nivel: nivel - i,
        // Con dos formas de sumar lo mismo, la persona tiene que escoger.
        confianza:
          identidad === "NIT" && opciones.length === 1
            ? "ALTA"
            : identidad !== null
              ? "MEDIA"
              : "BAJA",
        senales: [
          {
            tipo: "TOTAL_CLIENTE_EXACTO",
            detalle: todas
              ? `El pago es la suma de las ${elegidas.length} facturas abiertas del cliente`
              : `${elegidas.length} facturas del cliente suman el pago`,
          },
          ...senalesDe(elegidas),
        ],
      }),
    );
  }

  // 4) y 5) Cliente reconocido sin nada que cuadre.
  for (const terceroRowId of new Set([...conNit, ...similares.keys()])) {
    if (clientesCubiertos.has(terceroRowId)) continue;
    const lista = porCliente.get(terceroRowId);
    if (!lista) continue;
    const porNit = conNit.has(terceroRowId);

    // 4) Una factura apenas mayor que el pago: retención o descuento.
    const cercana = lista
      .filter((f) => saldoDe(f) > valor && saldoDe(f) - valor <= saldoDe(f) * MARGEN_RETENCION)
      .sort((a, b) => saldoDe(a) - saldoDe(b))[0];
    if (cercana) {
      const menos = saldoDe(cercana) - valor;
      const porcentaje = ((menos / saldoDe(cercana)) * 100).toLocaleString("es-CO", {
        maximumFractionDigits: 1,
      });
      proponer({
        lista: [cercana],
        tipo: "FACTURA",
        nivel: porNit ? NIVEL.NIT_CERCANO : NIVEL.NOMBRE_CERCANO,
        confianza: "MEDIA",
        senales: [
          {
            tipo: "VALOR_CERCANO",
            detalle: `El pago es ${enPesos(menos)} menor (${porcentaje} %): posible retención o descuento`,
          },
          ...senalesDe([cercana]),
        ],
      });
      continue;
    }

    // 5) Abono a sus facturas más antiguas.
    const mora = lista[0].diasMora;
    proponer({
      lista,
      tipo: "FACTURA_ANTIGUA",
      nivel: porNit ? NIVEL.NIT_ABONO : NIVEL.NOMBRE_ABONO,
      confianza: "BAJA",
      senales: [
        ...senalesDe(lista.slice(0, 1)),
        {
          tipo: "FACTURA_MAS_ANTIGUA",
          detalle:
            mora != null && mora > 0
              ? `Abono a lo más antiguo del cliente (${mora} días de mora)`
              : "Abono a lo más antiguo del cliente",
        },
      ],
    });
  }

  const sugerencias = [...porClave.values()].sort(
    (a, b) => b.puntaje - a.puntaje || (a.terceroNombre ?? "").localeCompare(b.terceroNombre ?? ""),
  );
  if (sugerencias.length === 0) return { resultado: "NINGUNO", sugerencias: [] };
  return {
    resultado: sugerencias.length === 1 ? "UNICO" : "AMBIGUO",
    sugerencias: sugerencias.slice(0, maxCandidatos),
  };
}
