import { describe, expect, it } from "vitest";
import type { PedidoPendienteFacturar } from "@/hooks/use-ventas";
import { agruparPendientesPorCliente, filtrarPedidosPendientes } from "./pedidos-pendientes";

const pedido = (over: Partial<PedidoPendienteFacturar>): PedidoPendienteFacturar => ({
  pedidoRowId: 1,
  consecutivo: 56668,
  fecha: "2026-12-03T00:00:00.000Z",
  clienteRowId: 10,
  clienteNombre: "COLPLAST S.A.S.",
  clienteNit: "900123",
  vendedorNombre: "Luz Jaramillo",
  valorPedido: 1000,
  valorFacturado: 0,
  valorPendiente: 1000,
  porcentajeFacturado: 0,
  diasAbierto: 1,
  ...over,
});

describe("agruparPendientesPorCliente", () => {
  it("suma los pedidos de un mismo cliente y ordena por mayor pendiente", () => {
    const r = agruparPendientesPorCliente([
      pedido({
        pedidoRowId: 1,
        clienteRowId: 10,
        valorPedido: 1000,
        valorFacturado: 200,
        valorPendiente: 800,
      }),
      pedido({
        pedidoRowId: 2,
        clienteRowId: 20,
        clienteNombre: "OTRO",
        valorPedido: 5000,
        valorFacturado: 0,
        valorPendiente: 5000,
      }),
      pedido({
        pedidoRowId: 3,
        clienteRowId: 10,
        valorPedido: 1000,
        valorFacturado: 0,
        valorPendiente: 1000,
      }),
    ]);
    expect(r.map((c) => c.clienteRowId)).toEqual([20, 10]);
    expect(r[1]).toMatchObject({
      pedidos: 2,
      valorPedido: 2000,
      valorFacturado: 200,
      valorPendiente: 1800,
      porcentajeFacturado: 10,
    });
  });

  it("pedidos sin cliente no se mezclan con los que sí lo tienen", () => {
    const r = agruparPendientesPorCliente([
      pedido({ clienteRowId: null, clienteNombre: null }),
      pedido({ pedidoRowId: 2, clienteRowId: 10 }),
    ]);
    expect(r).toHaveLength(2);
  });

  it("lista vacía -> vacío", () => {
    expect(agruparPendientesPorCliente([])).toEqual([]);
  });
});

describe("filtrarPedidosPendientes", () => {
  const lista = [
    pedido({ pedidoRowId: 1, consecutivo: 56668, clienteNombre: "COMPAÑÍA ENVASES" }),
    pedido({ pedidoRowId: 2, consecutivo: 56666, clienteNombre: "FLEXIBLES", clienteNit: "811" }),
  ];

  it("texto vacío devuelve todo", () => {
    expect(filtrarPedidosPendientes(lista, "  ")).toHaveLength(2);
  });

  it("busca por cliente sin distinguir tildes ni mayúsculas", () => {
    expect(filtrarPedidosPendientes(lista, "compania").map((p) => p.pedidoRowId)).toEqual([1]);
  });

  it("busca por número de pedido, NIT o vendedor", () => {
    expect(filtrarPedidosPendientes(lista, "56666").map((p) => p.pedidoRowId)).toEqual([2]);
    expect(filtrarPedidosPendientes(lista, "811").map((p) => p.pedidoRowId)).toEqual([2]);
    expect(filtrarPedidosPendientes(lista, "jaramillo")).toHaveLength(2);
  });

  it("sin coincidencias -> vacío", () => {
    expect(filtrarPedidosPendientes(lista, "zzz")).toEqual([]);
  });
});
