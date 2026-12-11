import type { PedidoPendienteFacturar } from "@/hooks/use-ventas";

export interface ClientePendienteFacturar {
  /** Estable para listas: el id Siesa del cliente, o su nombre si el pedido no trae cliente. */
  clave: string;
  clienteRowId: number | null;
  clienteNombre: string | null;
  clienteNit: string | null;
  pedidos: number;
  valorPedido: number;
  valorFacturado: number;
  valorPendiente: number;
  /** 0-100, un decimal. */
  porcentajeFacturado: number;
}

/** Agrupa los pedidos por cliente (mayor pendiente primero). */
export function agruparPendientesPorCliente(
  pedidos: PedidoPendienteFacturar[],
): ClientePendienteFacturar[] {
  const mapa = new Map<string, ClientePendienteFacturar>();
  for (const p of pedidos) {
    const clave =
      p.clienteRowId !== null ? String(p.clienteRowId) : `sin-cliente:${p.clienteNombre ?? ""}`;
    const actual = mapa.get(clave) ?? {
      clave,
      clienteRowId: p.clienteRowId,
      clienteNombre: p.clienteNombre,
      clienteNit: p.clienteNit,
      pedidos: 0,
      valorPedido: 0,
      valorFacturado: 0,
      valorPendiente: 0,
      porcentajeFacturado: 0,
    };
    actual.pedidos += 1;
    actual.valorPedido += p.valorPedido;
    actual.valorFacturado += p.valorFacturado;
    actual.valorPendiente += p.valorPendiente;
    mapa.set(clave, actual);
  }
  return [...mapa.values()]
    .map((c) => ({
      ...c,
      porcentajeFacturado:
        c.valorPedido > 0 ? Math.round((c.valorFacturado / c.valorPedido) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.valorPendiente - a.valorPendiente);
}

const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Filtra por cliente, NIT, vendedor o número de pedido (sin distinguir mayúsculas ni tildes). */
export function filtrarPedidosPendientes(
  pedidos: PedidoPendienteFacturar[],
  texto: string,
): PedidoPendienteFacturar[] {
  const t = normalizar(texto);
  if (!t) return pedidos;
  return pedidos.filter((p) =>
    [
      p.clienteNombre,
      p.clienteNit,
      p.vendedorNombre,
      p.consecutivo !== null ? String(p.consecutivo) : null,
    ]
      .filter((v): v is string => !!v)
      .some((v) => normalizar(v).includes(t)),
  );
}

export type CriterioAgrupacionPendientes = "ninguno" | "cliente" | "vendedor" | "mes";

/** Función de clave para `agruparFilas`; null = sin agrupar. El mes sale de la fecha (UTC). */
export function claveAgrupacionPendiente(
  criterio: CriterioAgrupacionPendientes,
): ((p: PedidoPendienteFacturar) => string) | null {
  switch (criterio) {
    case "cliente":
      return (p) => p.clienteNombre ?? "Sin cliente";
    case "vendedor":
      return (p) => p.vendedorNombre ?? "Sin vendedor";
    case "mes":
      return (p) => p.fecha.slice(0, 7);
    default:
      return null;
  }
}

/** Tramos de antigüedad (días abierto) para priorizar. Solo presentación, no cambia datos. */
export type TramoAntiguedad = "0-30" | "31-60" | "61-90" | "90+";

export const TRAMOS_ANTIGUEDAD: { clave: TramoAntiguedad; etiqueta: string }[] = [
  { clave: "0-30", etiqueta: "0 a 30 días" },
  { clave: "31-60", etiqueta: "31 a 60 días" },
  { clave: "61-90", etiqueta: "61 a 90 días" },
  { clave: "90+", etiqueta: "Más de 90 días" },
];

export function tramoAntiguedad(dias: number): TramoAntiguedad {
  if (dias <= 30) return "0-30";
  if (dias <= 60) return "31-60";
  if (dias <= 90) return "61-90";
  return "90+";
}

export interface ResumenTramo {
  clave: TramoAntiguedad;
  etiqueta: string;
  pedidos: number;
  valorPendiente: number;
}

/** Cuántos pedidos y cuánto pendiente cae en cada tramo (siempre los 4, en orden). */
export function resumenAntiguedad(pedidos: PedidoPendienteFacturar[]): ResumenTramo[] {
  const tramos = TRAMOS_ANTIGUEDAD.map((t) => ({ ...t, pedidos: 0, valorPendiente: 0 }));
  for (const p of pedidos) {
    const t = tramos.find((x) => x.clave === tramoAntiguedad(p.diasAbierto));
    if (!t) continue;
    t.pedidos += 1;
    t.valorPendiente += p.valorPendiente;
  }
  return tramos;
}

/** null = todos los tramos. */
export function filtrarPorAntiguedad(
  pedidos: PedidoPendienteFacturar[],
  tramo: TramoAntiguedad | null,
): PedidoPendienteFacturar[] {
  return tramo ? pedidos.filter((p) => tramoAntiguedad(p.diasAbierto) === tramo) : pedidos;
}

/** Suma de lo visible tras los filtros. */
export function totalesPendientes(pedidos: PedidoPendienteFacturar[]) {
  return pedidos.reduce(
    (acc, p) => ({
      pedidos: acc.pedidos + 1,
      valorPedido: acc.valorPedido + p.valorPedido,
      valorFacturado: acc.valorFacturado + p.valorFacturado,
      valorPendiente: acc.valorPendiente + p.valorPendiente,
    }),
    { pedidos: 0, valorPedido: 0, valorFacturado: 0, valorPendiente: 0 },
  );
}

export type CampoOrdenPendientes =
  "pendiente" | "valorPedido" | "fecha" | "dias" | "avance" | "cliente";

/** Ordena sin mutar la lista; los empates se resuelven por consecutivo para que sea estable. */
export function ordenarPendientes(
  pedidos: PedidoPendienteFacturar[],
  campo: CampoOrdenPendientes,
  direccion: "asc" | "desc",
): PedidoPendienteFacturar[] {
  const valor = (p: PedidoPendienteFacturar): number | string => {
    switch (campo) {
      case "pendiente":
        return p.valorPendiente;
      case "valorPedido":
        return p.valorPedido;
      case "fecha":
        return p.fecha;
      case "dias":
        return p.diasAbierto;
      case "avance":
        return p.porcentajeFacturado;
      case "cliente":
        return normalizar(p.clienteNombre ?? "");
    }
  };
  const signo = direccion === "asc" ? 1 : -1;
  return [...pedidos].sort((a, b) => {
    const va = valor(a);
    const vb = valor(b);
    const cmp = va < vb ? -1 : va > vb ? 1 : 0;
    return cmp !== 0 ? cmp * signo : (a.consecutivo ?? 0) - (b.consecutivo ?? 0);
  });
}
