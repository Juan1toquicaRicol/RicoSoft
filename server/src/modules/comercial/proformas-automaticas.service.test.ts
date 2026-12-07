import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  configFind: vi.fn(),
  pedidosFind: vi.fn(),
  tenantsFind: vi.fn(),
  resolverCia: vi.fn(),
  sincronizar: vi.fn(),
  rowIds: vi.fn(),
  crear: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
  prisma: {
    configuracionComercial: { findFirst: mocks.configFind },
    pedidoComercial: { findMany: mocks.pedidosFind },
    tenant: { findMany: mocks.tenantsFind },
  },
}));
vi.mock("../../lib/siesa-tenant", () => ({ resolverCiaSiesa: mocks.resolverCia }));
vi.mock("./pedidos-siesa.service", () => ({
  LIMITE_MAXIMO_PEDIDOS: 200,
  sincronizarPedidosSiesa: mocks.sincronizar,
  leerRowIdsPdvPorCondicionSiesa: mocks.rowIds,
}));
vi.mock("./proformas-desde-pedido.service", () => ({
  crearProformaDesdePedidoServicio: mocks.crear,
}));

import {
  ACTOR_PROFORMA_AUTOMATICA,
  ejecutarCicloProformasAutomaticas,
  ejecutarProformasAutomaticasDelTenant,
} from "./proformas-automaticas.service";

describe("proformas automáticas", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.resolverCia.mockResolvedValue(1);
    mocks.sincronizar.mockResolvedValue(undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("no hace nada si el tenant no tiene condición disparadora", async () => {
    mocks.configFind.mockResolvedValue({ proformaAutoCondicionPago: null });
    expect(await ejecutarProformasAutomaticasDelTenant("t1")).toEqual({
      creadas: 0,
      omitidas: 0,
      errores: 0,
    });
    expect(mocks.sincronizar).not.toHaveBeenCalled();
    expect(mocks.crear).not.toHaveBeenCalled();
  });

  it("no hace nada si el tenant no tiene compañía Siesa", async () => {
    mocks.configFind.mockResolvedValue({ proformaAutoCondicionPago: "CON" });
    mocks.resolverCia.mockResolvedValue(null);
    await ejecutarProformasAutomaticasDelTenant("t1");
    expect(mocks.rowIds).not.toHaveBeenCalled();
  });

  it("crea la proforma de los pedidos con la condición y omite anulados y ya vinculados", async () => {
    mocks.configFind.mockResolvedValue({ proformaAutoCondicionPago: "CON" });
    mocks.rowIds.mockResolvedValue([10, 11, 12]);
    mocks.pedidosFind.mockResolvedValue([
      { id: "a", estado: "LISTO_PARA_ERP", proformaId: null },
      { id: "b", estado: "ANULADO", proformaId: null },
      { id: "c", estado: "LISTO_PARA_ERP", proformaId: "p" },
    ]);
    mocks.crear.mockResolvedValue({ ok: true, id: "pf", numero: 3890 });
    const r = await ejecutarProformasAutomaticasDelTenant("t1");
    expect(r).toEqual({ creadas: 1, omitidas: 2, errores: 0 });
    expect(mocks.crear).toHaveBeenCalledTimes(1);
    expect(mocks.crear).toHaveBeenCalledWith("t1", "a", ACTOR_PROFORMA_AUTOMATICA);
    expect(mocks.rowIds).toHaveBeenCalledWith(1, "CON", expect.any(Date));
    // La búsqueda de pedidos locales queda acotada al tenant.
    expect(mocks.pedidosFind.mock.calls[0][0].where.tenantId).toBe("t1");
  });

  it("un error en un pedido no impide procesar los demás", async () => {
    mocks.configFind.mockResolvedValue({ proformaAutoCondicionPago: "CON" });
    mocks.rowIds.mockResolvedValue([1, 2]);
    mocks.pedidosFind.mockResolvedValue([
      { id: "a", estado: "LISTO_PARA_ERP", proformaId: null },
      { id: "b", estado: "LISTO_PARA_ERP", proformaId: null },
    ]);
    mocks.crear
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce({ ok: true, id: "pf", numero: 1 });
    expect(await ejecutarProformasAutomaticasDelTenant("t1")).toEqual({
      creadas: 1,
      omitidas: 0,
      errores: 1,
    });
  });

  it("un fallo de negocio (Siesa no disponible) cuenta como error y no como creada", async () => {
    mocks.configFind.mockResolvedValue({ proformaAutoCondicionPago: "CON" });
    mocks.rowIds.mockResolvedValue([1]);
    mocks.pedidosFind.mockResolvedValue([{ id: "a", estado: "LISTO_PARA_ERP", proformaId: null }]);
    mocks.crear.mockResolvedValue({ ok: false, codigo: "SIESA_NO_DISPONIBLE", mensaje: "x" });
    expect((await ejecutarProformasAutomaticasDelTenant("t1")).errores).toBe(1);
  });

  it("el ciclo recorre los tenants con compañía Siesa y aísla el fallo de uno", async () => {
    mocks.tenantsFind.mockResolvedValue([{ id: "t1" }, { id: "t2" }]);
    mocks.configFind
      .mockRejectedValueOnce(new Error("db"))
      .mockResolvedValueOnce({ proformaAutoCondicionPago: null });
    const r = await ejecutarCicloProformasAutomaticas();
    expect(r.tenantsConError).toBe(1);
    expect(mocks.tenantsFind.mock.calls[0][0].where).toEqual({ siesaCiaId: { not: null } });
  });
});
