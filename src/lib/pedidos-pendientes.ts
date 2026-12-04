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
