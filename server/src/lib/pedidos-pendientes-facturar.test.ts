import { describe, expect, it } from "vitest";
import { resumirPedidosPendientesFacturar } from "./pedidos-pendientes-facturar";
import type { PedidoPendienteFacturarSiesa } from "../modules/integraciones-siesa/siesa-pedidos.service";

const fila = (over: Partial<PedidoPendienteFacturarSiesa>): PedidoPendienteFacturarSiesa => ({
  pedidoRowId: 1,
  consecutivo: 56668,
  fecha: new Date("2026-12-03T00:00:00Z"),
  estado: 2,
  clienteRowId: 10,
  clienteNombre: "COLPLAST S.A.S.",
  clienteNit: "900",
  vendedorNombre: "Ana",
  valorPedido: 1000,
  valorPendiente: 1000,
  ...over,
});

const AHORA = new Date("2026-12-04T15:30:00Z");

describe("resumirPedidosPendientesFacturar", () => {
  it("pedido sin facturar: facturado 0 y 0 %", () => {
    const { pedidos } = resumirPedidosPendientesFacturar([fila({})], AHORA);
    expect(pedidos[0]).toMatchObject({
      valorPedido: 1000,
      valorPendiente: 1000,
      valorFacturado: 0,
      porcentajeFacturado: 0,
    });
  });

  it("facturado parcial: facturado = pedido − pendiente y su porcentaje (caso real 103,4M con 92,4M pendientes)", () => {
    const { pedidos } = resumirPedidosPendientesFacturar(
      [fila({ valorPedido: 103_400_000, valorPendiente: 92_399_999.9714 })],
      AHORA,
    );
    expect(pedidos[0].valorPendiente).toBe(92_400_000);
    expect(pedidos[0].valorFacturado).toBe(11_000_000);
    expect(pedidos[0].porcentajeFacturado).toBe(10.6);
  });

  it("el pendiente nunca supera el valor del pedido ni el facturado es negativo", () => {
    const { pedidos } = resumirPedidosPendientesFacturar(
      [fila({ valorPedido: 500, valorPendiente: 700 })],
      AHORA,
    );
    expect(pedidos[0].valorPendiente).toBe(500);
    expect(pedidos[0].valorFacturado).toBe(0);
  });

  it("antigüedad por fecha de calendario: hoy = 0, ayer = 1, fecha futura = 0", () => {
    const { pedidos } = resumirPedidosPendientesFacturar(
      [
        fila({ pedidoRowId: 1, fecha: new Date("2026-12-04T00:00:00Z") }),
        fila({ pedidoRowId: 2, fecha: new Date("2026-12-03T00:00:00Z") }),
        fila({ pedidoRowId: 3, fecha: new Date("2026-12-09T00:00:00Z") }),
      ],
      AHORA,
    );
    expect(pedidos.map((p) => p.diasAbierto)).toEqual([0, 1, 0]);
  });

  it("resumen: totales, clientes distintos (sin contar nulos) y avance global", () => {
    const { resumen } = resumirPedidosPendientesFacturar(
      [
        fila({ pedidoRowId: 1, clienteRowId: 10, valorPedido: 1000, valorPendiente: 400 }),
        fila({ pedidoRowId: 2, clienteRowId: 10, valorPedido: 1000, valorPendiente: 1000 }),
        fila({ pedidoRowId: 3, clienteRowId: null, valorPedido: 2000, valorPendiente: 2000 }),
      ],
      AHORA,
    );
    expect(resumen).toEqual({
      pedidos: 3,
      clientes: 1,
      valorPedido: 4000,
      valorFacturado: 600,
      valorPendiente: 3400,
      porcentajeFacturado: 15,
    });
  });

  it("sin pedidos: resumen en cero", () => {
    const { pedidos, resumen } = resumirPedidosPendientesFacturar([], AHORA);
    expect(pedidos).toEqual([]);
    expect(resumen).toMatchObject({
      pedidos: 0,
      clientes: 0,
      valorPendiente: 0,
      porcentajeFacturado: 0,
    });
  });
});
