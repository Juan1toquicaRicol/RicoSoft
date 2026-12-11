import { describe, expect, it } from "vitest";
import type { PedidoPendienteFacturar } from "@/hooks/use-ventas";
import {
  agruparPendientesPorCliente,
  claveAgrupacionPendiente,
  filtrarPedidosPendientes,
  filtrarPorAntiguedad,
  ordenarPendientes,
  resumenAntiguedad,
  totalesPendientes,
  tramoAntiguedad,
} from "./pedidos-pendientes";

describe("antigüedad de pendientes", () => {
  const base = (dias: number, pendiente: number, id: number) =>
    ({
      pedidoRowId: id,
      consecutivo: id,
      fecha: "2026-12-01T00:00:00.000Z",
      clienteRowId: 1,
      clienteNombre: "A",
      clienteNit: null,
      vendedorNombre: null,
      valorPedido: pendiente,
      valorFacturado: 0,
      valorPendiente: pendiente,
      porcentajeFacturado: 0,
      diasAbierto: dias,
    }) satisfies PedidoPendienteFacturar;

  it("ubica los límites en el tramo correcto", () => {
    expect(tramoAntiguedad(0)).toBe("0-30");
    expect(tramoAntiguedad(30)).toBe("0-30");
    expect(tramoAntiguedad(31)).toBe("31-60");
    expect(tramoAntiguedad(60)).toBe("31-60");
    expect(tramoAntiguedad(61)).toBe("61-90");
    expect(tramoAntiguedad(90)).toBe("61-90");
    expect(tramoAntiguedad(91)).toBe("90+");
  });

  it("resume siempre los 4 tramos, aunque estén vacíos", () => {
    const r = resumenAntiguedad([base(5, 100, 1), base(10, 50, 2), base(120, 900, 3)]);
    expect(r.map((t) => [t.clave, t.pedidos, t.valorPendiente])).toEqual([
      ["0-30", 2, 150],
      ["31-60", 0, 0],
      ["61-90", 0, 0],
      ["90+", 1, 900],
    ]);
  });

  it("filtra por tramo y null devuelve todo", () => {
    const lista = [base(5, 100, 1), base(95, 900, 2)];
    expect(filtrarPorAntiguedad(lista, "90+").map((p) => p.pedidoRowId)).toEqual([2]);
    expect(filtrarPorAntiguedad(lista, null)).toHaveLength(2);
  });

  it("suma los totales de lo visible", () => {
    expect(totalesPendientes([base(5, 100, 1), base(95, 900, 2)])).toEqual({
      pedidos: 2,
      valorPedido: 1000,
      valorFacturado: 0,
      valorPendiente: 1000,
    });
    expect(totalesPendientes([]).pedidos).toBe(0);
  });
});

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

describe("ordenarPendientes", () => {
  const lista = [
    pedido({
      pedidoRowId: 1,
      consecutivo: 3,
      valorPendiente: 500,
      fecha: "2026-12-02T00:00:00.000Z",
      clienteNombre: "Beta",
    }),
    pedido({
      pedidoRowId: 2,
      consecutivo: 1,
      valorPendiente: 900,
      fecha: "2026-12-05T00:00:00.000Z",
      clienteNombre: "Álamo",
    }),
    pedido({
      pedidoRowId: 3,
      consecutivo: 2,
      valorPendiente: 500,
      fecha: "2026-11-30T00:00:00.000Z",
      clienteNombre: "Cedro",
    }),
  ];

  it("ordena por pendiente descendente y desempata por consecutivo", () => {
    expect(ordenarPendientes(lista, "pendiente", "desc").map((p) => p.pedidoRowId)).toEqual([
      2, 3, 1,
    ]);
  });

  it("ordena por fecha ascendente sin mutar la lista original", () => {
    const copia = [...lista];
    expect(ordenarPendientes(lista, "fecha", "asc").map((p) => p.pedidoRowId)).toEqual([3, 1, 2]);
    expect(lista).toEqual(copia);
  });

  it("ordena por cliente sin distinguir tildes", () => {
    expect(ordenarPendientes(lista, "cliente", "asc").map((p) => p.clienteNombre)).toEqual([
      "Álamo",
      "Beta",
      "Cedro",
    ]);
  });
});

describe("claveAgrupacionPendiente", () => {
  it("sin agrupar devuelve null", () => {
    expect(claveAgrupacionPendiente("ninguno")).toBeNull();
  });

  it("agrupa por cliente, vendedor y mes; sin dato usa una etiqueta explícita", () => {
    const p = pedido({ fecha: "2026-12-03T00:00:00.000Z" });
    expect(claveAgrupacionPendiente("cliente")!(p)).toBe("COLPLAST S.A.S.");
    expect(claveAgrupacionPendiente("vendedor")!(p)).toBe("Luz Jaramillo");
    expect(claveAgrupacionPendiente("mes")!(p)).toBe("2026-12");
    expect(claveAgrupacionPendiente("cliente")!(pedido({ clienteNombre: null }))).toBe(
      "Sin cliente",
    );
    expect(claveAgrupacionPendiente("vendedor")!(pedido({ vendedorNombre: null }))).toBe(
      "Sin vendedor",
    );
  });
});
