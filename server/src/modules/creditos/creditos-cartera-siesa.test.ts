import { describe, it, expect, vi } from "vitest";

const m = vi.hoisted(() => ({ facturas: vi.fn(), todos: vi.fn() }));

vi.mock("../../config/prisma", () => ({ prisma: {} }));
vi.mock("../../lib/siesa-tenant", () => ({ resolverCiaSiesa: vi.fn(async () => 1) }));
vi.mock("../integraciones-siesa/siesa-cartera-conciliacion.service", () => ({
  leerFacturasVentaAbiertasSiesa: m.facturas,
}));
vi.mock("../integraciones-siesa/siesa-financiero.service", () => ({
  leerSaldosAbiertosSiesa: m.todos,
  leerDetalleFacturaCliente: vi.fn(),
}));

const { listarCarteraSiesa } = await import("./creditos.controller");

describe("GET /creditos/cartera-siesa", () => {
  it("suma solo las facturas de venta de la compañía del tenant", async () => {
    m.facturas.mockResolvedValue([
      {
        siesaRowId: 1,
        terceroRowId: 100,
        terceroNit: "900111222",
        terceroNombre: "CLIENTE UNO SAS",
        tipoDocto: "FVE",
        prefijo: null,
        consecutivo: 5001,
        nroCuota: 0,
        fechaDocumento: new Date("2026-10-01"),
        fechaVencimiento: new Date("2026-10-31"),
        monedaDocumento: "COP",
        saldo: 1500,
      },
    ]);
    const json = vi.fn();

    await listarCarteraSiesa(
      { user: { tenantId: "ten-A" }, query: {} } as never,
      { json } as never,
    );

    expect(m.facturas).toHaveBeenCalledWith(1);
    expect(m.todos).not.toHaveBeenCalled();
    const cuerpo = json.mock.calls[0][0];
    expect(cuerpo.resumen.porRecaudar).toBe(1500);
    expect(cuerpo.items[0]).toMatchObject({ cliente: "CLIENTE UNO SAS", saldo: 1500 });
    expect(cuerpo.items[0].documentos).toHaveLength(1);
  });
});
