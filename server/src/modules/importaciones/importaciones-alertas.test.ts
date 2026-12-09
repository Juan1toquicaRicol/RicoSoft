import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  loteFindMany: vi.fn(),
  notifFindFirst: vi.fn(),
  userFindFirst: vi.fn(),
  resolver: vi.fn(),
  crear: vi.fn(),
}));
vi.mock("../../config/prisma", () => ({
  prisma: {
    loteImportacion: { findMany: m.loteFindMany },
    notificacion: { findFirst: m.notifFindFirst },
    user: { findFirst: m.userFindFirst },
  },
}));
vi.mock("../../lib/tenant-prisma", () => ({ getTenantPrisma: () => ({}) }));
vi.mock("../../lib/motor-destinatarios", () => ({ resolverDestinatarios: m.resolver }));
vi.mock("../../lib/notificaciones", () => ({ crearNotificacion: m.crear }));

import {
  ProveedorCorreoSimulado,
  ejecutarCicloAlertasImportaciones,
  evaluarAlertasLote,
  type LoteParaAlerta,
} from "./importaciones-alertas";

const d = (s: string) => new Date(`${s}T12:00:00Z`);
const lote = (o: Partial<LoteParaAlerta> = {}): LoteParaAlerta => ({
  id: "l1",
  blAwb: "BL-0001",
  estado: "En tránsito",
  fechaLlegadaEstimada: d("2026-12-01"),
  fechaLlegadaReal: null,
  etaTrackingActual: null,
  ...o,
});
const HOY = d("2026-12-09");

describe("evaluarAlertasLote", () => {
  it("ETA vencida: exactamente 3 días alerta; 2 días no", () => {
    expect(evaluarAlertasLote(lote({ fechaLlegadaEstimada: d("2026-12-06") }), HOY)[0]?.tipo).toBe(
      "ETA_VENCIDA",
    );
    expect(evaluarAlertasLote(lote({ fechaLlegadaEstimada: d("2026-12-07") }), HOY)).toEqual([]);
  });
  it("ETA futura no alerta", () => {
    expect(evaluarAlertasLote(lote({ fechaLlegadaEstimada: d("2026-12-20") }), HOY)).toEqual([]);
  });
  it("corrimiento de ETA: retraso y adelanto de 3+ días; 2 días no", () => {
    const base = { fechaLlegadaEstimada: d("2026-12-20") };
    const retraso = evaluarAlertasLote(lote({ ...base, etaTrackingActual: d("2026-12-23") }), HOY);
    expect(retraso[0]).toMatchObject({ tipo: "ETA_CORRIDA", claveCiclo: "2026-12-23" });
    expect(retraso[0].titulo).toContain("retrasada");
    const adelanto = evaluarAlertasLote(lote({ ...base, etaTrackingActual: d("2026-12-17") }), HOY);
    expect(adelanto[0].titulo).toContain("adelantada");
    expect(evaluarAlertasLote(lote({ ...base, etaTrackingActual: d("2026-12-22") }), HOY)).toEqual(
      [],
    );
  });
  it("puede dar ambas alertas a la vez", () => {
    const r = evaluarAlertasLote(
      lote({ fechaLlegadaEstimada: d("2026-12-01"), etaTrackingActual: d("2026-12-15") }),
      HOY,
    );
    expect(r.map((a) => a.tipo).sort()).toEqual(["ETA_CORRIDA", "ETA_VENCIDA"]);
  });
  it("no alerta si el lote no está en camino, ya llegó o no tiene fecha oficial", () => {
    expect(evaluarAlertasLote(lote({ estado: "Recibido en planta" }), HOY)).toEqual([]);
    expect(evaluarAlertasLote(lote({ fechaLlegadaReal: d("2026-12-05") }), HOY)).toEqual([]);
    expect(evaluarAlertasLote(lote({ fechaLlegadaEstimada: null }), HOY)).toEqual([]);
  });
});

describe("ejecutarCicloAlertasImportaciones", () => {
  const retrasado = {
    ...lote(),
    tenantId: "t1",
    ordenCompraId: "o1",
    fechaLlegadaEstimada: d("2026-12-01"),
  };
  beforeEach(() => {
    Object.values(m).forEach((f) => f.mockReset());
    m.loteFindMany.mockResolvedValue([retrasado]);
    m.resolver.mockResolvedValue(new Set(["u1", "u2"]));
    m.notifFindFirst.mockResolvedValue(null);
    m.userFindFirst.mockImplementation(async ({ where }) => ({ email: `${where.id}@ricol.test` }));
  });

  it("envía correo y notificación a cada destinatario del tenant, con deduplicación por ciclo", async () => {
    const correo = new ProveedorCorreoSimulado();
    const r = await ejecutarCicloAlertasImportaciones({ hoy: HOY, proveedorCorreo: correo });
    expect(correo.enviados.map((c) => c.para).sort()).toEqual(["u1@ricol.test", "u2@ricol.test"]);
    expect(r).toMatchObject({ notificaciones: 2, correos: 2, fallosCorreo: 0 });
    expect(m.crear.mock.calls[0][0]).toMatchObject({
      tenantId: "t1",
      tipo: "IMPORTACION_ALERTA_ETA",
      entidadTipo: "LoteImportacion",
      entidadId: "l1:ETA_VENCIDA:2026-12-01",
      enlace: "/importaciones/o1",
    });
    // El usuario se busca siempre dentro del tenant del lote.
    expect(m.userFindFirst.mock.calls[0][0].where).toMatchObject({ tenantId: "t1" });
  });

  it("no repite a quien ya fue avisado de ese ciclo", async () => {
    m.notifFindFirst.mockResolvedValue({ id: "x" });
    const correo = new ProveedorCorreoSimulado();
    const r = await ejecutarCicloAlertasImportaciones({ hoy: HOY, proveedorCorreo: correo });
    expect(correo.enviados).toEqual([]);
    expect(m.crear).not.toHaveBeenCalled();
    expect(r.notificaciones).toBe(0);
  });

  it("modo simulacro: informa qué enviaría sin escribir ni enviar nada", async () => {
    const correo = new ProveedorCorreoSimulado();
    const r = await ejecutarCicloAlertasImportaciones({
      hoy: HOY,
      soloSimular: true,
      proveedorCorreo: correo,
    });
    expect(r.alertas).toHaveLength(1);
    expect(r.alertas[0].nuevaParaUsuarios).toEqual(["u1", "u2"]);
    expect(correo.enviados).toEqual([]);
    expect(m.crear).not.toHaveBeenCalled();
  });

  it("si el correo falla no crea la notificación (se reintenta en el siguiente ciclo)", async () => {
    const r = await ejecutarCicloAlertasImportaciones({
      hoy: HOY,
      proveedorCorreo: { enviar: vi.fn().mockRejectedValue(new Error("caído")) },
    });
    expect(r.fallosCorreo).toBe(2);
    expect(m.crear).not.toHaveBeenCalled();
  });

  it("sin proveedor de correo solo notifica en la app", async () => {
    const r = await ejecutarCicloAlertasImportaciones({ hoy: HOY, proveedorCorreo: null });
    expect(r).toMatchObject({ notificaciones: 2, correos: 0 });
  });

  it("sin destinatarios configurados no hace nada", async () => {
    m.resolver.mockResolvedValue(new Set());
    const r = await ejecutarCicloAlertasImportaciones({
      hoy: HOY,
      proveedorCorreo: new ProveedorCorreoSimulado(),
    });
    expect(r.alertas).toEqual([]);
    expect(m.crear).not.toHaveBeenCalled();
  });

  it("un lote sin alerta no consulta destinatarios", async () => {
    m.loteFindMany.mockResolvedValue([{ ...retrasado, fechaLlegadaEstimada: d("2026-12-20") }]);
    await ejecutarCicloAlertasImportaciones({ hoy: HOY });
    expect(m.resolver).not.toHaveBeenCalled();
  });
});
