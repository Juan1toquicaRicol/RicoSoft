import { describe, expect, it } from "vitest";
import {
  ACCION_DOCUMENTO_DESCARGADO,
  clasificarEvento,
  construirVistaAuditoria,
  type EventoHistorial,
} from "./auditoria-importacion";

const ev = (over: Partial<EventoHistorial>): EventoHistorial => ({
  fecha: "2026-12-09T15:00:00.000Z",
  actor: "Ana",
  accion: "Orden creada",
  detalle: null,
  origen: "Manual",
  responsable: null,
  etapa: "Orden",
  evidencia: null,
  ...over,
});

describe("clasificarEvento", () => {
  it("categoriza por etapa y usa Otros si no hay", () => {
    expect(clasificarEvento(ev({ etapa: "Documentación" })).categoria).toBe("Documentos");
    expect(clasificarEvento(ev({ etapa: "Pagos" })).categoria).toBe("Pagos");
    expect(clasificarEvento(ev({ etapa: null })).categoria).toBe("Otros");
  });

  it("asigna tono según la acción", () => {
    expect(clasificarEvento(ev({ accion: "Orden anulada" })).tono).toBe("problema");
    expect(clasificarEvento(ev({ accion: "Costeo de importación liquidado" })).tono).toBe("ok");
    expect(clasificarEvento(ev({ accion: "Novedad resuelta: Retraso" })).tono).toBe("ok");
    expect(clasificarEvento(ev({ accion: "Novedad: Retraso" })).tono).toBe("alerta");
    expect(clasificarEvento(ev({ accion: "Datos de embarque actualizados" })).tono).toBe("normal");
  });
});

describe("construirVistaAuditoria", () => {
  const historial = [
    ev({ fecha: "2026-12-08T10:00:00.000Z", accion: "Orden creada" }),
    ev({
      fecha: "2026-12-09T10:00:00.000Z",
      accion: ACCION_DOCUMENTO_DESCARGADO,
      etapa: "Documentación",
    }),
    ev({
      fecha: "2026-12-09T12:00:00.000Z",
      accion: ACCION_DOCUMENTO_DESCARGADO,
      etapa: "Documentación",
    }),
    ev({
      fecha: "2026-12-09T13:00:00.000Z",
      accion: "Pago registrado",
      etapa: "Pagos",
      origen: "Sistema",
    }),
  ];

  it("oculta las descargas por defecto y dice cuántas hay", () => {
    const v = construirVistaAuditoria(historial);
    expect(v.total).toBe(2);
    expect(v.descargasOcultas).toBe(2);
    expect(
      v.grupos
        .flatMap((g) => g.eventos)
        .some((e) => e.evento.accion === ACCION_DOCUMENTO_DESCARGADO),
    ).toBe(false);
  });

  it("las muestra si se piden, sin ocultar ninguna", () => {
    const v = construirVistaAuditoria(historial, { mostrarDescargas: true });
    expect(v.total).toBe(4);
    expect(v.descargasOcultas).toBe(0);
  });

  it("ordena lo más reciente primero y agrupa por día", () => {
    const v = construirVistaAuditoria(historial, { mostrarDescargas: true });
    expect(v.grupos).toHaveLength(2);
    expect(v.grupos[0].eventos.map((e) => e.evento.accion)).toEqual([
      "Pago registrado",
      ACCION_DOCUMENTO_DESCARGADO,
      ACCION_DOCUMENTO_DESCARGADO,
    ]);
  });

  it("cuenta por categoría y por origen, y filtra por categoría", () => {
    const v = construirVistaAuditoria(historial);
    expect(v.porCategoria).toEqual({ Orden: 1, Pagos: 1 });
    expect(v.manuales).toBe(1);
    expect(v.automaticos).toBe(1);
    expect(construirVistaAuditoria(historial, { categoria: "Pagos" }).visibles).toBe(1);
  });

  it("historial vacío no falla", () => {
    const v = construirVistaAuditoria([]);
    expect(v.grupos).toEqual([]);
    expect(v.total).toBe(0);
  });
});
