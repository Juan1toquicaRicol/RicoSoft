/**
 * Control de Despachos — máquina de estados logísticos. RicoSoft nunca
 * escribe de vuelta a Siesa: este flujo es seguimiento 100% nativo sobre
 * un documento de venta real ya facturado en Siesa (ver prisma/schema.prisma,
 * modelo Despacho). "NOVEDAD" no es un estado bloqueante único en esta
 * máquina — las novedades (DespachoNovedad) se registran en paralelo sin
 * congelar el pipeline; solo si el negocio decide explícitamente que una
 * novedad amerita devolver o cancelar, se transiciona a DEVUELTO/CANCELADO.
 * Esta simplificación se documenta porque el spec original no definía a
 * qué estado debería volver un despacho tras "resolver" una novedad
 * genérica — inventar esa regla habría sido una suposición de negocio no
 * verificada.
 */
export type EstadoDespacho =
  | "RECIBIDO"
  | "PREPARANDO"
  | "PREPARADO"
  | "PENDIENTE_CARGUE"
  | "CARGANDO"
  | "CARGADO"
  | "DESPACHADO"
  | "EN_TRANSITO"
  | "ENTREGADO"
  | "ENTREGA_PARCIAL"
  | "DEVUELTO"
  | "CANCELADO";

const TRANSICIONES_VALIDAS: Record<EstadoDespacho, EstadoDespacho[]> = {
  RECIBIDO: ["PREPARANDO", "CANCELADO"],
  PREPARANDO: ["PREPARADO", "CANCELADO"],
  PREPARADO: ["PENDIENTE_CARGUE", "CANCELADO"],
  PENDIENTE_CARGUE: ["CARGANDO", "CANCELADO"],
  CARGANDO: ["CARGADO", "CANCELADO"],
  CARGADO: ["DESPACHADO", "CANCELADO"],
  DESPACHADO: ["EN_TRANSITO"],
  EN_TRANSITO: ["ENTREGADO", "ENTREGA_PARCIAL", "DEVUELTO"],
  ENTREGADO: [],
  ENTREGA_PARCIAL: ["DEVUELTO"],
  DEVUELTO: [],
  CANCELADO: [],
};

export function esTransicionValidaDespacho(
  actual: EstadoDespacho,
  siguiente: EstadoDespacho,
): boolean {
  return TRANSICIONES_VALIDAS[actual].includes(siguiente);
}

export function esEstadoTerminalDespacho(estado: EstadoDespacho): boolean {
  return TRANSICIONES_VALIDAS[estado].length === 0;
}

export function estadosSiguientesDespacho(estado: EstadoDespacho): EstadoDespacho[] {
  return TRANSICIONES_VALIDAS[estado];
}

/**
 * Campos adicionales que cada transición espera recibir — el controller los
 * valida antes de aceptar el cambio de estado (no inventa valores, y no
 * permite "CARGADO" sin vehículo/conductor, ni "ENTREGADO" sin quién
 * recibió). Devuelve la lista de claves requeridas; el llamador decide qué
 * hacer si faltan.
 */
export function camposRequeridosParaTransicion(siguiente: EstadoDespacho): string[] {
  switch (siguiente) {
    case "CARGANDO":
      return ["vehiculoPlaca", "conductorNombre"];
    case "DESPACHADO":
      return ["fechaDespacho"];
    case "ENTREGADO":
    case "ENTREGA_PARCIAL":
      return ["recibidoPor"];
    default:
      return [];
  }
}

/**
 * Líneas de un despacho con cantidad faltante (solicitada - preparada) —
 * usado para decidir si un despacho puede marcarse "PREPARADO" sin
 * faltantes, o si debe quedar como preparación parcial. Función pura.
 */
export interface LineaDespachoConFaltante {
  itemRowId: number;
  cantidadSolicitada: number;
  cantidadPreparada: number | null;
  faltante: number;
}

export function calcularFaltantesPreparacion(
  lineas: { itemRowId: number; cantidadSolicitada: number; cantidadPreparada: number | null }[],
): LineaDespachoConFaltante[] {
  return lineas
    .map((l) => ({
      itemRowId: l.itemRowId,
      cantidadSolicitada: l.cantidadSolicitada,
      cantidadPreparada: l.cantidadPreparada,
      faltante: Math.max(0, l.cantidadSolicitada - (l.cantidadPreparada ?? 0)),
    }))
    .filter((l) => l.faltante > 0);
}

/**
 * Estados en los que NO se pueden corregir cantidades ni encabezado: el
 * despacho se canceló o volvió. ENTREGADO y ENTREGA_PARCIAL sí admiten
 * corrección (decisión del responsable, 2026-12-06), pero exigen un motivo
 * que queda en la auditoría — ver `exigeMotivoCorreccion`.
 */
const ESTADOS_INMUTABLES: readonly EstadoDespacho[] = ["DEVUELTO", "CANCELADO"];

export function esDespachoInmutable(estado: EstadoDespacho): boolean {
  return ESTADOS_INMUTABLES.includes(estado);
}

/** Corregir un despacho ya entregado exige dejar el motivo en la auditoría. */
export function exigeMotivoCorreccion(estado: EstadoDespacho): boolean {
  return estado === "ENTREGADO" || estado === "ENTREGA_PARCIAL";
}

export interface CantidadesLinea {
  cantidadSolicitada: number;
  cantidadPreparada: number | null;
  cantidadDespachada: number | null;
  cantidadEntregada: number | null;
}

/**
 * Regla de negocio (responsable, 2026-12-06): nunca se prepara, despacha ni
 * entrega MÁS de lo solicitado; sí puede ser menos. Valida el resultado de
 * aplicar `cambios` sobre la línea (los campos ausentes conservan su valor).
 * Devuelve el mensaje de error o null si es válido.
 */
export function validarTopesLinea(
  actual: CantidadesLinea,
  cambios: Partial<Omit<CantidadesLinea, "cantidadSolicitada">>,
): string | null {
  const final = { ...actual, ...cambios };
  const campos: [string, number | null][] = [
    ["preparada", final.cantidadPreparada],
    ["despachada", final.cantidadDespachada],
    ["entregada", final.cantidadEntregada],
  ];
  for (const [nombre, valor] of campos) {
    if (valor !== null && valor > actual.cantidadSolicitada) {
      return `La cantidad ${nombre} (${valor}) no puede superar la solicitada (${actual.cantidadSolicitada}).`;
    }
  }
  return null;
}

/** Un despacho está atrasado si su fecha estimada ya pasó y aún no se entregó ni cerró. */
export function estaAtrasadoDespacho(
  despacho: { estado: string; fechaEntregaEstimada: Date | null },
  ahora: Date,
): boolean {
  if (!despacho.fechaEntregaEstimada) return false;
  if (esEstadoTerminalDespacho(despacho.estado as EstadoDespacho)) return false;
  if (despacho.estado === "ENTREGA_PARCIAL") return false;
  return despacho.fechaEntregaEstimada.getTime() < ahora.getTime();
}

/** Estados terminales + ENTREGA_PARCIAL: ya no cuentan como "pendientes de entrega". */
export const ESTADOS_NO_PENDIENTES_DESPACHO: EstadoDespacho[] = [
  "ENTREGADO",
  "ENTREGA_PARCIAL",
  "DEVUELTO",
  "CANCELADO",
];

/** Estados en los que la mercancía aún no salió: un pedido anulado cancela estos despachos. */
export const ESTADOS_ANTES_DE_SALIDA: EstadoDespacho[] = [
  "RECIBIDO",
  "PREPARANDO",
  "PREPARADO",
  "PENDIENTE_CARGUE",
  "CARGANDO",
  "CARGADO",
];

/** Estados con la mercancía ya en ruta: un pedido anulado no los cancela solo, avisa con una novedad. */
export const ESTADOS_EN_RUTA: EstadoDespacho[] = ["DESPACHADO", "EN_TRANSITO"];
