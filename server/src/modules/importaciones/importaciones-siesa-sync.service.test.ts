import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  tenants: vi.fn(),
  lotes: vi.fn(),
  leerDoc: vi.fn(),
  cargar: vi.fn(),
  comparar: vi.fn(),
  costeo: vi.fn(),
  notificar: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
  prisma: {
    tenant: { findMany: m.tenants },
    loteImportacion: { findMany: m.lotes },
  },
}));
vi.mock("../../lib/notificaciones", () => ({ notificarPorPermiso: m.notificar }));
vi.mock("../integraciones-siesa/siesa-importaciones.service", () => ({
  leerDocumentoImportacionSiesa: m.leerDoc,
}));
vi.mock("./importaciones-siesa.controller", () => ({
  cargarLote: m.cargar,
  compararLoteCargado: m.comparar,
}));
vi.mock("./importaciones-siesa-costeo.service", () => ({ compararCosteoLoteConSiesa: m.costeo }));

import { ejecutarCicloImportacionesSiesa } from "./importaciones-siesa-sync.service";

const LOTE = {
  id: "l1",
  blAwb: "BL1",
  fechaLlegadaEstimada: new Date("2026-11-28"),
  siesaImportDoctoRowId: 496,
  ordenCompra: { id: "o1", numeroOrden: "IMP-2026-041" },
};
const doc = (o: object = {}) => ({
  rowId: 496,
  numero: "IMP-413",
  fechaArribo: "2026-11-28",
  estado: "APROBADO",
  lineas: [],
  ...o,
});

const claves = () => m.notificar.mock.calls.map((c) => c[2].entidadId as string);

describe("ejecutarCicloImportacionesSiesa", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.tenants.mockResolvedValue([{ id: "t1", siesaCiaId: 1 }]);
    m.lotes.mockResolvedValue([LOTE]);
    m.leerDoc.mockResolvedValue(doc());
    m.cargar.mockResolvedValue({ id: "l1" });
    m.comparar.mockReturnValue({ alertas: [], lineas: [] });
    m.costeo.mockResolvedValue({ comparacion: { filas: [] } });
  });

  it("sin diferencias no avisa nada", async () => {
    const r = await ejecutarCicloImportacionesSiesa();
    expect(r).toMatchObject({ tenants: 1, lotesRevisados: 1, avisos: 0 });
    expect(m.notificar).not.toHaveBeenCalled();
  });

  it("filtra los lotes por el tenant y solo órdenes vigentes", async () => {
    await ejecutarCicloImportacionesSiesa();
    expect(m.lotes.mock.calls[0][0].where).toMatchObject({
      tenantId: "t1",
      ordenCompra: { tenantId: "t1", eliminado: false, estado: "Confirmada" },
    });
    expect(m.leerDoc).toHaveBeenCalledWith(1, 496);
  });

  it("costos procesados avisa a quien liquida, deduplicado por lote+estado", async () => {
    m.leerDoc.mockResolvedValue(doc({ estado: "COSTOS_PROCESADOS" }));
    await ejecutarCicloImportacionesSiesa();
    const [tenantId, permiso, datos] = m.notificar.mock.calls[0];
    expect(tenantId).toBe("t1");
    expect(permiso).toBe("importaciones.liquidar");
    expect(datos).toMatchObject({
      tipo: "IMPORTACION_SIESA_ESTADO",
      entidadTipo: "LoteImportacion",
      entidadId: "l1:estado:COSTOS_PROCESADOS",
      enlace: "/importaciones/o1",
    });
  });

  it("anulado alerta y no sigue comparando", async () => {
    m.leerDoc.mockResolvedValue(doc({ estado: "ANULADO" }));
    await ejecutarCicloImportacionesSiesa();
    expect(claves()).toEqual(["l1:estado:ANULADO"]);
    expect(m.cargar).not.toHaveBeenCalled();
  });

  it("arribo con más de 3 días de diferencia avisa; dentro de la tolerancia no", async () => {
    m.leerDoc.mockResolvedValue(doc({ fechaArribo: "2026-12-10" }));
    await ejecutarCicloImportacionesSiesa();
    expect(claves()).toEqual(["l1:arribo:2026-12-10"]);
    m.notificar.mockClear();
    m.leerDoc.mockResolvedValue(doc({ fechaArribo: "2026-11-30" }));
    await ejecutarCicloImportacionesSiesa();
    expect(m.notificar).not.toHaveBeenCalled();
  });

  it("diferencias de cantidades y de costeo generan avisos con huella estable", async () => {
    m.leerDoc.mockResolvedValue(doc({ estado: "CUMPLIDO" }));
    m.comparar.mockReturnValue({ alertas: ["Arribo vencido sin entrada."], lineas: [] });
    m.costeo.mockResolvedValue({
      comparacion: {
        filas: [
          { clave: "cif", etiqueta: "Valor CIF (x)", siesa: 100, ricosoft: 50, alerta: true },
        ],
      },
    });
    await ejecutarCicloImportacionesSiesa();
    const a = claves();
    expect(a).toContain("l1:estado:CUMPLIDO");
    expect(a.some((c) => c.startsWith("l1:cantidades:"))).toBe(true);
    expect(a.some((c) => c.startsWith("l1:costeo:"))).toBe(true);
    m.notificar.mockClear();
    await ejecutarCicloImportacionesSiesa();
    expect(claves()).toEqual(a);
  });

  it("un tenant que falla no frena a los demás", async () => {
    m.tenants.mockResolvedValue([
      { id: "t1", siesaCiaId: 1 },
      { id: "t2", siesaCiaId: 2 },
    ]);
    m.lotes.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce([LOTE]);
    const r = await ejecutarCicloImportacionesSiesa();
    expect(r).toMatchObject({ tenantsConError: 1, lotesRevisados: 1 });
  });

  it("si falla en todos los tenants lanza para registrar el error del job", async () => {
    m.lotes.mockRejectedValue(new Error("boom"));
    await expect(ejecutarCicloImportacionesSiesa()).rejects.toThrow();
  });
});
