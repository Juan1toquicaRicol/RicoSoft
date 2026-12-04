import type { PedidoPendienteFacturarSiesa } from "../modules/integraciones-siesa/siesa-pedidos.service";

/** Pedido con saldo por facturar, con lo ya facturado y su avance (valores sin IVA, en pesos). */
export interface PedidoPendienteFacturar extends PedidoPendienteFacturarSiesa {
  valorFacturado: number;
  /** 0-100, un decimal. */
  porcentajeFacturado: number;
  /** Días desde la fecha del pedido (por fecha de calendario UTC, nunca negativo). */
  diasAbierto: number;
}

export interface ResumenPedidosPendientesFacturar {
  pedidos: number;
  clientes: number;
  valorPedido: number;
  valorFacturado: number;
  valorPendiente: number;
  /** De lo pedido en estos pedidos abiertos, cuánto ya se facturó (0-100, un decimal). */
  porcentajeFacturado: number;
}

const MS_DIA = 24 * 60 * 60 * 1000;

const redondearPesos = (n: number) => Math.round(n);
const redondearPct = (n: number) => Math.round(n * 10) / 10;

/**
 * Completa cada pedido con lo facturado (valor del pedido − pendiente), su porcentaje y su
 * antigüedad, y arma el resumen. Función pura: no toca Siesa.
 */
export function resumirPedidosPendientesFacturar(
  filas: PedidoPendienteFacturarSiesa[],
  ahora: Date,
): { pedidos: PedidoPendienteFacturar[]; resumen: ResumenPedidosPendientesFacturar } {
  const hoy = Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate());
  const pedidos = filas.map((f) => {
    const valorPedido = redondearPesos(f.valorPedido);
    const valorPendiente = Math.min(redondearPesos(f.valorPendiente), valorPedido);
    const valorFacturado = Math.max(0, valorPedido - valorPendiente);
    const fecha = new Date(f.fecha);
    const diaPedido = Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth(), fecha.getUTCDate());
    return {
      ...f,
      valorPedido,
      valorPendiente,
      valorFacturado,
      porcentajeFacturado: valorPedido > 0 ? redondearPct((valorFacturado / valorPedido) * 100) : 0,
      diasAbierto: Math.max(0, Math.floor((hoy - diaPedido) / MS_DIA)),
    };
  });

  const valorPedido = pedidos.reduce((a, p) => a + p.valorPedido, 0);
  const valorPendiente = pedidos.reduce((a, p) => a + p.valorPendiente, 0);
  const valorFacturado = pedidos.reduce((a, p) => a + p.valorFacturado, 0);
  const clientes = new Set(pedidos.map((p) => p.clienteRowId).filter((id) => id !== null)).size;
  return {
    pedidos,
    resumen: {
      pedidos: pedidos.length,
      clientes,
      valorPedido,
      valorFacturado,
      valorPendiente,
      porcentajeFacturado: valorPedido > 0 ? redondearPct((valorFacturado / valorPedido) * 100) : 0,
    },
  };
}
