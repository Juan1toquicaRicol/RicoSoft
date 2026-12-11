import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  findMany: vi.fn(),
  findFirst: vi.fn(),
  enriquecer: vi.fn(),
  sincronizar: vi.fn(),
  reconocer: vi.fn(),
  conciliar: vi.fn(),
  hito: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
  prisma: { loteImportacion: { findMany: m.findMany, findFirst: m.findFirst } },
}));
vi.mock("./importaciones-ia-enriquecimiento", () => ({ enriquecerDocumentosConIa: m.enriquecer }));
vi.mock("./importaciones-reconocer-guardados", () => ({
  reconocerDocumentosGuardados: m.reconocer,
}));
vi.mock("./importaciones-conciliacion-aduana", () => ({ conciliarAduana: m.conciliar }));
vi.mock("./importaciones-hito-transito-ia", () => ({ registrarHitoTransitoDesdeIa: m.hito }));
vi.mock("./embarques-tracking.job", () => ({
  sincronizarUnLote: m.sincronizar,
  ESTADOS_LOTE_EN_CAMINO: ["En tránsito", "En puerto", "En inspección"],
  TrackingSimuladoNoPermitidoError: class TrackingSimuladoNoPermitidoError extends Error {},
}));

import { refrescarDatosOrden } from "./importaciones-refresco-orden";
import type { ExtractorIa } from "../../integrations/document-extraction/extractor-ia-schema";

const extractor: ExtractorIa = { modelo: "falso", extraer: vi.fn() };
const fecha = (d: string) => new Date(`${d}T00:00:00.000Z`);
const todos = { puedeIa: true, puedeTracking: true };

beforeEach(() => {
  vi.clearAllMocks();
  m.enriquecer.mockResolvedValue({ procesados: 2, ok: 1, errores: 1, omitidos: 0 });
  m.sincronizar.mockResolvedValue(undefined);
  m.findMany.mockResolvedValue([]);
  m.findFirst.mockResolvedValue(null);
});

describe("refrescarDatosOrden", () => {
  it("sin permisos no hace nada y lo informa", async () => {
    const r = await refrescarDatosOrden("t1", "o1", {
      puedeIa: false,
      puedeTracking: false,
      extractor,
    });
    expect(r.ia.estado).toBe("sin_permiso");
    expect(r.tracking.estado).toBe("sin_permiso");
    expect(m.enriquecer).not.toHaveBeenCalled();
    expect(m.findMany).not.toHaveBeenCalled();
    expect(m.reconocer).not.toHaveBeenCalled();
    expect(m.conciliar).not.toHaveBeenCalled();
  });

  it("hace lo mismo que la tarea automática: reconoce documentos, concilia aduana y registra hitos", async () => {
    await refrescarDatosOrden("t1", "o1", { ...todos, extractor: null });
    for (const paso of [m.reconocer, m.conciliar, m.hito]) {
      expect(paso).toHaveBeenCalledWith("t1", "o1");
    }
  });

  it("sin permiso de tránsito no concilia la aduana", async () => {
    await refrescarDatosOrden("t1", "o1", { puedeIa: true, puedeTracking: false, extractor: null });
    expect(m.reconocer).toHaveBeenCalled();
    expect(m.conciliar).not.toHaveBeenCalled();
  });

  it("IA apagada (sin extractor): no llama a la IA y lo informa", async () => {
    const r = await refrescarDatosOrden("t1", "o1", { ...todos, extractor: null });
    expect(r.ia.estado).toBe("apagada");
    expect(m.enriquecer).not.toHaveBeenCalled();
  });

  it("IA encendida: lee los documentos pendientes de ESA orden y tenant", async () => {
    const r = await refrescarDatosOrden("t1", "o1", { ...todos, extractor });
    expect(m.enriquecer.mock.calls[0][0]).toBe("t1");
    expect(m.enriquecer.mock.calls[0][1]).toBe("o1");
    expect(r.ia).toEqual({ estado: "ok", procesados: 2, ok: 1, errores: 1 });
  });

  it("tracking: consulta solo embarques en camino del tenant y la orden, y cuenta cambios de ETA", async () => {
    m.findMany.mockResolvedValue([
      { id: "l1", fechaLlegadaEstimada: fecha("2026-12-20") },
      { id: "l2", fechaLlegadaEstimada: fecha("2026-12-22") },
    ]);
    m.findFirst
      .mockResolvedValueOnce({ fechaLlegadaEstimada: fecha("2026-12-24") }) // cambió
      .mockResolvedValueOnce({ fechaLlegadaEstimada: fecha("2026-12-22") }); // igual
    const r = await refrescarDatosOrden("t1", "o1", { ...todos, extractor: null });

    const where = m.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      tenantId: "t1",
      ordenCompraId: "o1",
      estado: { in: ["En tránsito", "En puerto", "En inspección"] },
    });
    expect(m.sincronizar).toHaveBeenCalledTimes(2);
    expect(r.tracking).toEqual({ estado: "ok", sincronizados: 2, errores: 0, cambiosEta: 1 });
  });

  it("sin embarques en camino lo informa sin error", async () => {
    const r = await refrescarDatosOrden("t1", "o1", { ...todos, extractor: null });
    expect(r.tracking.estado).toBe("sin_embarques");
    expect(m.sincronizar).not.toHaveBeenCalled();
  });

  it("un fallo en un embarque no detiene los demás", async () => {
    m.findMany.mockResolvedValue([
      { id: "l1", fechaLlegadaEstimada: null },
      { id: "l2", fechaLlegadaEstimada: null },
    ]);
    m.sincronizar
      .mockRejectedValueOnce(new Error("proveedor caído"))
      .mockResolvedValueOnce(undefined);
    const r = await refrescarDatosOrden("t1", "o1", { ...todos, extractor: null });
    expect(r.tracking).toMatchObject({ sincronizados: 1, errores: 1 });
  });

  it("proveedor simulado bloqueado: se detiene y lo informa", async () => {
    m.findMany.mockResolvedValue([
      { id: "l1", fechaLlegadaEstimada: null },
      { id: "l2", fechaLlegadaEstimada: null },
    ]);
    const bloqueo = new Error("simulado");
    m.sincronizar.mockRejectedValue(bloqueo);
    const r = await refrescarDatosOrden("t1", "o1", {
      ...todos,
      extractor: null,
      trackingBloqueado: (e) => e === bloqueo,
    });
    expect(r.tracking.estado).toBe("bloqueada");
    expect(m.sincronizar).toHaveBeenCalledTimes(1);
  });

  it("si la IA falla, el tracking se hace igual", async () => {
    m.enriquecer.mockRejectedValue(new Error("boom"));
    m.findMany.mockResolvedValue([{ id: "l1", fechaLlegadaEstimada: null }]);
    const r = await refrescarDatosOrden("t1", "o1", { ...todos, extractor });
    expect(r.ia.estado).toBe("error");
    expect(r.tracking.estado).toBe("ok");
    expect(m.sincronizar).toHaveBeenCalledTimes(1);
  });
});
