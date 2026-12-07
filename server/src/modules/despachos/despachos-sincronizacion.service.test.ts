import { describe, it, expect, vi, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";

const m = vi.hoisted(() => {
  const tx = {
    despacho: { updateMany: vi.fn() },
    despachoNovedad: { create: vi.fn() },
    auditoria: { create: vi.fn() },
  };
  return {
    tx,
    pedidoFindFirst: vi.fn(),
    pedidoFindMany: vi.fn(),
    despachoFindMany: vi.fn(),
    novedadFindFirst: vi.fn(),
    tenantFindMany: vi.fn(),
    transaction: vi.fn(),
    cia: vi.fn(),
    remisionesPdvs: vi.fn(),
    remisionPdv: vi.fn(),
    crear: vi.fn(),
    notificarPermiso: vi.fn(),
    notificar: vi.fn(),
  };
});

vi.mock("../../config/prisma", () => ({
  prisma: {
    pedidoComercial: { findFirst: m.pedidoFindFirst, findMany: m.pedidoFindMany },
    despacho: { findMany: m.despachoFindMany },
    despachoNovedad: { findFirst: m.novedadFindFirst },
    tenant: { findMany: m.tenantFindMany },
    $transaction: m.transaction,
  },
}));
vi.mock("../../lib/siesa-tenant", () => ({ resolverCiaSiesa: m.cia }));
vi.mock("../../lib/notificaciones", () => ({
  notificarPorPermiso: m.notificarPermiso,
  crearNotificacion: m.notificar,
}));
vi.mock("./despachos-origen.service", () => ({
  leerRemisionesDePdvs: m.remisionesPdvs,
  leerRemisionDePdv: m.remisionPdv,
}));
vi.mock("./despachos-remision.service", () => ({
  crearDespachoDeRemision: m.crear,
  SISTEMA_ID: "00000000-0000-0000-0000-000000000000",
  SISTEMA_NOMBRE: "Sistema (sincronización con Siesa)",
}));

import {
  ejecutarCicloSincronizacionDespachos,
  sincronizarDespachosDePedido,
  sincronizarDespachosDelTenant,
} from "./despachos-sincronizacion.service";

const pedido = {
  id: "p1",
  numero: 8,
  estado: "LISTO_PARA_ERP",
  erpRowId: 900,
  creadoPorId: "vend1",
  clienteNombre: "Cliente SA",
  clienteNit: "1",
  items: [],
};
const remision = {
  remisionRowId: 77,
  numero: "REM-77",
  anulada: false,
  lineas: [{ itemRowId: 1, referencia: "R", descripcion: "D", cantidad: 5 }],
};
const despachoRem = (estado: string, rowId = 77) => ({
  id: "d1",
  estado,
  origenTipo: "REMISION",
  siesaDocRowId: rowId,
  siesaDocReferencia: "REM-77",
  clienteNombre: "Cliente SA",
});

beforeEach(() => {
  vi.clearAllMocks();
  m.pedidoFindFirst.mockResolvedValue(pedido);
  m.despachoFindMany.mockResolvedValue([]);
  m.cia.mockResolvedValue(1);
  m.remisionesPdvs.mockResolvedValue([{ pdvRowId: 900, remisionRowId: 77, anulada: false }]);
  m.remisionPdv.mockResolvedValue(remision);
  m.crear.mockResolvedValue({ ...despachoRem("DESPACHADO"), id: "nuevo" });
  m.novedadFindFirst.mockResolvedValue(null);
  m.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(m.tx));
  m.tx.despacho.updateMany.mockResolvedValue({ count: 1 });
});

describe("sincronizarDespachosDePedido", () => {
  it("pedido de otro tenant o inexistente -> null sin consultar Siesa", async () => {
    m.pedidoFindFirst.mockResolvedValue(null);
    expect(await sincronizarDespachosDePedido("t1", "p1")).toBeNull();
    expect(m.pedidoFindFirst.mock.calls[0][0].where).toEqual({ id: "p1", tenantId: "t1" });
    expect(m.remisionesPdvs).not.toHaveBeenCalled();
  });

  it("remisión nueva -> crea su despacho (actor sistema) y avisa solo al vendedor (sin aviso masivo al tenant)", async () => {
    const r = await sincronizarDespachosDePedido("t1", "p1");
    expect(r).toEqual({ creados: 1, cancelados: 0, novedades: 0 });
    expect(m.remisionPdv).toHaveBeenCalledWith(1, 900, 77);
    const actor = m.crear.mock.calls[0][3];
    expect(actor).toMatchObject({ auditoriaUsuarioId: null });
    // Ruido eliminado: ya no se avisa a todo el que tenga despachos.ver.
    expect(m.notificarPermiso).not.toHaveBeenCalled();
    expect(m.notificar.mock.calls[0][0]).toMatchObject({
      usuarioId: "vend1",
      tenantId: "t1",
      entidadTipo: "Despacho",
    });
  });

  it("idempotente: si el despacho de la remisión ya existe no crea otro", async () => {
    m.despachoFindMany.mockResolvedValue([despachoRem("EN_TRANSITO")]);
    expect(await sincronizarDespachosDePedido("t1", "p1")).toEqual({
      creados: 0,
      cancelados: 0,
      novedades: 0,
    });
    expect(m.crear).not.toHaveBeenCalled();
  });

  it("carrera con otro proceso (P2002) se ignora; otro error se propaga", async () => {
    m.crear.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "5" }),
    );
    expect((await sincronizarDespachosDePedido("t1", "p1"))?.creados).toBe(0);
    m.crear.mockRejectedValueOnce(new Error("boom"));
    await expect(sincronizarDespachosDePedido("t1", "p1")).rejects.toThrow("boom");
  });

  it("remisión anulada sin despacho se ignora; con despacho vivo deja UNA novedad", async () => {
    m.remisionesPdvs.mockResolvedValue([{ pdvRowId: 900, remisionRowId: 77, anulada: true }]);
    expect((await sincronizarDespachosDePedido("t1", "p1"))?.creados).toBe(0);
    expect(m.remisionPdv).not.toHaveBeenCalled();

    m.despachoFindMany.mockResolvedValue([despachoRem("EN_TRANSITO")]);
    expect((await sincronizarDespachosDePedido("t1", "p1"))?.novedades).toBe(1);
    expect(m.tx.despachoNovedad.create).toHaveBeenCalledTimes(1);

    m.novedadFindFirst.mockResolvedValue({ id: "ya" }); // segunda corrida: no duplica
    expect((await sincronizarDespachosDePedido("t1", "p1"))?.novedades).toBe(0);
    expect(m.tx.despachoNovedad.create).toHaveBeenCalledTimes(1);
  });

  it("pedido sin vínculo ERP o tenant sin compañía Siesa no consulta Siesa", async () => {
    m.pedidoFindFirst.mockResolvedValue({ ...pedido, erpRowId: null });
    await sincronizarDespachosDePedido("t1", "p1");
    m.pedidoFindFirst.mockResolvedValue(pedido);
    m.cia.mockResolvedValue(null);
    await sincronizarDespachosDePedido("t1", "p1");
    expect(m.remisionesPdvs).not.toHaveBeenCalled();
  });

  it("pedido ANULADO: cancela lo que no salió (auditoría del sistema) y avisa de lo que va en ruta", async () => {
    m.pedidoFindFirst.mockResolvedValue({ ...pedido, estado: "ANULADO" });
    m.despachoFindMany.mockResolvedValue([
      { ...despachoRem("PREPARADO", 1), id: "a" },
      { ...despachoRem("EN_TRANSITO", 2), id: "b" },
      { ...despachoRem("ENTREGADO", 3), id: "c" },
    ]);
    const r = await sincronizarDespachosDePedido("t1", "p1");
    expect(r).toEqual({ creados: 0, cancelados: 1, novedades: 1 });
    expect(m.tx.despacho.updateMany).toHaveBeenCalledWith({
      where: { id: "a", tenantId: "t1", estado: "PREPARADO" },
      data: { estado: "CANCELADO" },
    });
    const evento = m.tx.auditoria.create.mock.calls[0][0].data;
    expect(evento).toMatchObject({ accion: "ESTADO_CANCELADO", usuarioId: null });
    expect(m.remisionesPdvs).not.toHaveBeenCalled();
  });
});

describe("sincronizarDespachosDelTenant / ciclo", () => {
  it("lee las remisiones de todos los pedidos en UNA consulta y solo crea las nuevas", async () => {
    const p2 = { ...pedido, id: "p2", numero: 9, erpRowId: 901 };
    m.pedidoFindMany.mockResolvedValueOnce([]).mockResolvedValueOnce([pedido, p2]);
    m.despachoFindMany.mockResolvedValue([
      { ...despachoRem("DESPACHADO"), pedidoComercialId: "p1" },
    ]);
    m.remisionesPdvs.mockResolvedValue([
      { pdvRowId: 900, remisionRowId: 77, anulada: false }, // ya tiene despacho
      { pdvRowId: 901, remisionRowId: 88, anulada: false }, // nueva
    ]);
    m.remisionPdv.mockResolvedValue({ ...remision, remisionRowId: 88, numero: "REM-88" });
    const r = await sincronizarDespachosDelTenant("t1");
    expect(r.creados).toBe(1);
    expect(m.remisionesPdvs).toHaveBeenCalledTimes(1);
    expect(m.remisionesPdvs.mock.calls[0][1]).toEqual([900, 901]);
    expect(m.remisionPdv).toHaveBeenCalledWith(1, 901, 88);
  });

  it("un tenant que falla no frena a los demás; si fallan todos el ciclo falla", async () => {
    m.tenantFindMany.mockResolvedValue([{ id: "t1" }, { id: "t2" }]);
    m.cia.mockResolvedValueOnce(1).mockResolvedValueOnce(1);
    m.pedidoFindMany
      .mockRejectedValueOnce(new Error("t1 cae"))
      .mockResolvedValue([]) // t2 anulados
      .mockResolvedValue([]);
    const r = await ejecutarCicloSincronizacionDespachos();
    expect(r.tenantsConError).toBe(1);

    m.pedidoFindMany.mockRejectedValue(new Error("todos caen"));
    await expect(ejecutarCicloSincronizacionDespachos()).rejects.toThrow(/todos los tenants/);
  });
});
