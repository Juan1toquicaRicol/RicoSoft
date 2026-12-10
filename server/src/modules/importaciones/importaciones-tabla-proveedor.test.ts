import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  lotes: vi.fn(),
  update: vi.fn(),
  historial: vi.fn(),
  auditoria: vi.fn(),
  novedad: vi.fn(),
  novedadPrevia: vi.fn(),
  bloquear: vi.fn(),
}));

vi.mock("../../config/prisma", () => {
  const tx = {
    loteImportacion: { findMany: m.lotes, updateMany: m.update },
    importacionHistorial: { create: m.historial },
    auditoria: { create: m.auditoria },
    importacionNovedad: { create: m.novedad, findFirst: m.novedadPrevia },
  };
  return { prisma: { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) } };
});
vi.mock("./importaciones-bandeja-vinculo", () => ({ bloquearOrdenVigente: m.bloquear }));

import { aplicarTablaProveedor, type FilaConFecha } from "./importaciones-tabla-proveedor";

const lote = (over: Record<string, unknown> = {}) => ({
  id: "l1",
  blAwb: "280785177",
  fechaLlegadaEstimada: null,
  fechaEmbarque: null,
  fechaLlegadaReal: null,
  naviera: null,
  buqueNombre: null,
  hitos: [],
  ...over,
});
const fila = (over: Partial<FilaConFecha> = {}): FilaConFecha => ({
  blAwb: "280785177",
  eta: "2026-12-17",
  etd: "2026-11-21",
  naviera: "DEMO LINE",
  buque: "DEMO VESSEL",
  fechaCorreo: "2026-12-03T20:00:00.000Z",
  ...over,
});
const ACTOR = { id: null, nombre: "Sistema" };
const ejecutar = (filas = [fila()]) => aplicarTablaProveedor("t1", "o1", filas, ACTOR);

beforeEach(() => {
  vi.clearAllMocks();
  m.update.mockResolvedValue({ count: 1 });
  m.historial.mockResolvedValue({});
  m.auditoria.mockResolvedValue({});
  m.novedad.mockResolvedValue({});
  m.novedadPrevia.mockResolvedValue(null);
  m.bloquear.mockResolvedValue(true);
});

describe("aplicarTablaProveedor", () => {
  it("completa los campos vacíos, filtrando por tenant, y deja historial y auditoría", async () => {
    m.lotes.mockResolvedValue([lote()]);
    const r = await ejecutar();
    expect(m.lotes.mock.calls[0][0].where).toEqual({ tenantId: "t1", ordenCompraId: "o1" });
    expect(m.update).toHaveBeenCalledTimes(4);
    expect(m.update.mock.calls.every((c) => c[0].where.tenantId === "t1")).toBe(true);
    expect(r.completados.has("l1:naviera")).toBe(true);
    expect(m.auditoria).toHaveBeenCalledTimes(1);
    expect(m.novedad).not.toHaveBeenCalled();
  });

  it("no pisa datos existentes; si la ETA difiere abre una novedad", async () => {
    m.lotes.mockResolvedValue([
      lote({
        fechaLlegadaEstimada: new Date("2026-12-13T00:00:00Z"),
        fechaEmbarque: new Date("2026-11-20T00:00:00Z"),
        naviera: "Otra",
        buqueNombre: "Otro",
      }),
    ]);
    const r = await ejecutar();
    expect(m.update).not.toHaveBeenCalled();
    expect(m.novedad.mock.calls[0][0].data).toMatchObject({
      tipo: "Retraso",
      automatica: false,
      reglaOrigen: "eta-correo:l1:2026-12-17",
      tenantId: "t1",
    });
    expect(r.cambios.join(" ")).toContain("2026-12-17");
  });

  it("no avisa si la ETA coincide o si la carga ya llegó a puerto", async () => {
    m.lotes.mockResolvedValue([lote({ fechaLlegadaEstimada: new Date("2026-12-17T00:00:00Z") })]);
    await ejecutar();
    m.lotes.mockResolvedValue([
      lote({
        fechaLlegadaEstimada: new Date("2026-12-13T00:00:00Z"),
        hitos: [{ tipo: "LLEGADA_PUERTO" }],
      }),
    ]);
    await ejecutar();
    expect(m.novedad).not.toHaveBeenCalled();
  });

  it("manda el correo más reciente y no repite un aviso ya creado", async () => {
    m.lotes.mockResolvedValue([lote({ fechaLlegadaEstimada: new Date("2026-12-13T00:00:00Z") })]);
    const r = await ejecutar([
      fila({ eta: "2026-12-06", fechaCorreo: "2026-11-17T00:00:00.000Z" }),
      fila(),
    ]);
    expect(m.novedad.mock.calls[0][0].data.reglaOrigen).toBe("eta-correo:l1:2026-12-17");
    expect(r.cambios.some((c) => c.startsWith("Aviso"))).toBe(true);

    vi.clearAllMocks();
    m.novedadPrevia.mockResolvedValue({ id: "n1" });
    await ejecutar();
    expect(m.novedad).not.toHaveBeenCalled();
  });

  it("no escribe nada si la orden no está vigente en el tenant", async () => {
    m.bloquear.mockResolvedValue(false);
    await ejecutar();
    expect(m.lotes).not.toHaveBeenCalled();
    expect(m.update).not.toHaveBeenCalled();
  });

  it("ignora filas de un BL que no es de la orden", async () => {
    m.lotes.mockResolvedValue([lote()]);
    await ejecutar([fila({ blAwb: "999999999" })]);
    expect(m.update).not.toHaveBeenCalled();
  });
});
