import { describe, expect, it } from "vitest";

import {
  calcularAvanceDespacho,
  etiquetaEventoDespacho,
  fechaDeEtapa,
  indiceEtapaDespacho,
} from "./despachos-detalle";

const ev = (accion: string, createdAt: string) =>
  ({ id: accion, accion, detalle: "", createdAt }) as never;

describe("calcularAvanceDespacho", () => {
  it("suma líneas, calcula porcentajes y cuenta líneas con faltante", () => {
    const r = calcularAvanceDespacho([
      { cantidadSolicitada: 10, cantidadPreparada: 10, cantidadEntregada: 10 },
      { cantidadSolicitada: 10, cantidadPreparada: 10, cantidadEntregada: 5 },
    ]);
    expect(r).toMatchObject({ solicitada: 20, preparada: 20, entregada: 15 });
    expect(r.pctPreparado).toBe(100);
    expect(r.pctEntregado).toBe(75);
    expect(r.lineasConFaltante).toBe(1);
  });
  it("sin registros no hay faltante ni porcentaje; sin líneas no divide por cero", () => {
    expect(
      calcularAvanceDespacho([
        { cantidadSolicitada: 4, cantidadPreparada: null, cantidadEntregada: null },
      ]),
    ).toMatchObject({ pctPreparado: 0, pctEntregado: 0, lineasConFaltante: 0 });
    expect(calcularAvanceDespacho([]).pctEntregado).toBe(0);
  });
  it("preparado a medias cuenta como faltante antes de entregar", () => {
    expect(
      calcularAvanceDespacho([
        { cantidadSolicitada: 10, cantidadPreparada: 6, cantidadEntregada: null },
      ]).lineasConFaltante,
    ).toBe(1);
  });
});

describe("unidades en el avance", () => {
  const l = (sol: number, prep: number | null, ent: number | null, u: string | null) => ({
    cantidadSolicitada: sol,
    cantidadPreparada: prep,
    cantidadEntregada: ent,
    unidadMedida: u,
  });
  it("misma unidad: suma y la expone; unidades mezcladas: promedia porcentajes y no suma", () => {
    expect(calcularAvanceDespacho([l(1000, 500, 0, "KG"), l(500, 500, 0, "kg")])).toMatchObject({
      unidad: "KG",
      solicitada: 1500,
      pctPreparado: 67,
    });
    const mixto = calcularAvanceDespacho([l(1000, 1000, 0, "KG"), l(10, 5, 0, "UN")]);
    expect(mixto.unidad).toBeNull();
    expect(mixto.pctPreparado).toBe(75); // (100 + 50) / 2
  });
});

describe("indiceEtapaDespacho / etiquetas / fechas", () => {
  it("parcial y devuelto cierran en la última etapa; cancelado sale del recorrido", () => {
    expect(indiceEtapaDespacho("RECIBIDO")).toBe(0);
    expect(indiceEtapaDespacho("ENTREGA_PARCIAL")).toBe(8);
    expect(indiceEtapaDespacho("DEVUELTO")).toBe(8);
    expect(indiceEtapaDespacho("CANCELADO")).toBe(-1);
  });
  it("etiqueta eventos conocidos y estados", () => {
    expect(etiquetaEventoDespacho("LINEA_CORREGIDA")).toBe("Cantidades corregidas");
    expect(etiquetaEventoDespacho("ESTADO_EN_TRANSITO")).toBe("Estado: En tránsito");
  });
  it("fecha de etapa: primer evento del estado; RECIBIDO usa PEDIDO_RECIBIDO", () => {
    const eventos = [ev("PEDIDO_RECIBIDO", "2026-12-01"), ev("ESTADO_DESPACHADO", "2026-12-02")];
    expect(fechaDeEtapa(eventos, "RECIBIDO")).toBe("2026-12-01");
    expect(fechaDeEtapa(eventos, "DESPACHADO")).toBe("2026-12-02");
    expect(fechaDeEtapa(eventos, "ENTREGADO")).toBeNull();
  });
});
