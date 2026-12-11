/**
 * Filtros avanzados de la bandeja de Gestión Comercial (Proformas / Pedidos).
 * El estado de Pedidos es el que se VE en la bandeja (estado UnoEE, "Pendiente de envío
 * a ERP"…); el de Proformas es su estado comercial.
 */
export interface FiltrosBandeja {
  cliente: string;
  vendedor: string;
  estado: string;
  /** YYYY-MM-DD */
  desde: string;
  /** YYYY-MM-DD */
  hasta: string;
  valorMin: string;
  valorMax: string;
  /** Número de la proforma de origen (solo Pedidos). */
  proforma: string;
}

export const FILTROS_VACIOS: FiltrosBandeja = {
  cliente: "",
  vendedor: "",
  estado: "",
  desde: "",
  hasta: "",
  valorMin: "",
  valorMax: "",
  proforma: "",
};

/** Estados que puede mostrar la bandeja de Pedidos (ver estadoBandejaPedido y etiquetaEstadoUnoee). */
export const ESTADOS_FILTRO_PEDIDO: readonly string[] = [
  "Pedido Creado",
  "Cantidad Comprometida",
  "Remisionado Parcialmente",
  "Remisionado",
  "Facturado Parcialmente",
  "Facturado",
  // Casos que frenan o no tienen avance normal (se conservan tal como los reporta UnoEE / RicoSoft).
  "Pendiente ERP",
  "Backorder",
  "Retenido",
  "Pendiente de envío a ERP",
  "No encontrado en Siesa",
];

/** Estados comerciales de una Proforma. */
export const ESTADOS_FILTRO_PROFORMA: readonly string[] = [
  "ENVIADA",
  "ACEPTADA",
  "PEDIDO_CREADO",
  "ANULADA",
];

export function contarFiltrosActivos(f: FiltrosBandeja): number {
  return Object.values(f).filter((v) => v.trim() !== "").length;
}

const fechaCorta = (iso: string) => iso.split("-").reverse().join("/");

/** Filtros con valor, en el orden del formulario, con su etiqueta visible (para quitarlos uno a uno). */
export function filtrosActivosVisibles(
  f: FiltrosBandeja,
  formatoValor: (n: number) => string,
): { campo: keyof FiltrosBandeja; etiqueta: string }[] {
  const lista: { campo: keyof FiltrosBandeja; etiqueta: string }[] = [];
  const agregar = (campo: keyof FiltrosBandeja, etiqueta: (v: string) => string) => {
    const v = f[campo].trim();
    if (v) lista.push({ campo, etiqueta: etiqueta(v) });
  };
  const valor = (v: string) => {
    const n = Number(v);
    return Number.isFinite(n) ? formatoValor(n) : v;
  };
  agregar("cliente", (v) => `Cliente: ${v}`);
  agregar("vendedor", (v) => `Vendedor: ${v}`);
  agregar("estado", (v) => `Estado: ${v}`);
  agregar("proforma", (v) => `Proforma: ${v}`);
  agregar("desde", (v) => `Desde ${fechaCorta(v)}`);
  agregar("hasta", (v) => `Hasta ${fechaCorta(v)}`);
  agregar("valorMin", (v) => `Valor ≥ ${valor(v)}`);
  agregar("valorMax", (v) => `Valor ≤ ${valor(v)}`);
  return lista;
}

export interface ParametrosFiltroBandeja {
  cliente?: string;
  vendedorNombre?: string;
  estado?: string;
  estadoPedido?: string;
  desde?: string;
  hasta?: string;
  valorMin?: number;
  valorMax?: number;
  proformaNumero?: number;
}

const numeroNoNegativo = (v: string): number | undefined => {
  if (v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

/** Filtros de pantalla -> parámetros del endpoint (solo los que tienen valor válido). */
export function parametrosDeFiltros(
  tipo: "proforma" | "pedido" | "todos" | "cotizacion",
  f: FiltrosBandeja,
): ParametrosFiltroBandeja {
  const p: ParametrosFiltroBandeja = {};
  if (f.cliente.trim()) p.cliente = f.cliente.trim();
  if (f.vendedor.trim()) p.vendedorNombre = f.vendedor.trim();
  if (f.estado.trim()) {
    if (tipo === "pedido") p.estadoPedido = f.estado.trim();
    else p.estado = f.estado.trim();
  }
  // La fecha de un pedido es "solo día" (medianoche UTC, como la entrega Siesa): hay que
  // pedir el día en UTC, o en Colombia (UTC-5) el de "desde" queda fuera. Las proformas
  // se filtran por su hora real, así que van en hora local. "hasta" incluye todo ese día.
  const zona = tipo === "pedido" || tipo === "cotizacion" ? "Z" : "";
  if (f.desde) p.desde = `${f.desde}T00:00:00${zona}`;
  if (f.hasta) p.hasta = `${f.hasta}T23:59:59.999${zona}`;
  const min = numeroNoNegativo(f.valorMin);
  const max = numeroNoNegativo(f.valorMax);
  if (min !== undefined) p.valorMin = min;
  if (max !== undefined) p.valorMax = max;
  const proforma = Number(f.proforma);
  if (tipo === "pedido" && Number.isInteger(proforma) && proforma > 0) p.proformaNumero = proforma;
  return p;
}

/** Rangos de fecha de un clic. Usan la fecha local del equipo. */
export const PERIODOS = [
  { id: "todo", etiqueta: "Todo" },
  { id: "hoy", etiqueta: "Hoy" },
  { id: "7dias", etiqueta: "Últimos 7 días" },
  { id: "mes", etiqueta: "Este mes" },
  { id: "mesPasado", etiqueta: "Mes pasado" },
] as const;

export type Periodo = (typeof PERIODOS)[number]["id"];

const fechaIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function rangoPeriodo(
  periodo: Periodo,
  hoy: Date = new Date(),
): Pick<FiltrosBandeja, "desde" | "hasta"> {
  const [a, m, d] = [hoy.getFullYear(), hoy.getMonth(), hoy.getDate()];
  const rango = (desde: Date, hasta: Date) => ({ desde: fechaIso(desde), hasta: fechaIso(hasta) });
  switch (periodo) {
    case "todo":
      return { desde: "", hasta: "" };
    case "hoy":
      return rango(hoy, hoy);
    case "7dias":
      return rango(new Date(a, m, d - 6), hoy);
    case "mes":
      return rango(new Date(a, m, 1), hoy);
    case "mesPasado":
      return rango(new Date(a, m - 1, 1), new Date(a, m, 0));
  }
}

/** Periodo que coincide con las fechas elegidas; null si es un rango a mano. */
export function periodoDe(f: FiltrosBandeja, hoy: Date = new Date()): Periodo | null {
  const igual = PERIODOS.find((p) => {
    const r = rangoPeriodo(p.id, hoy);
    return r.desde === f.desde && r.hasta === f.hasta;
  });
  return igual?.id ?? null;
}
