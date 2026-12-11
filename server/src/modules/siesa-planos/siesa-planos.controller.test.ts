import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  tenant: { findUnique: vi.fn() },
  auditoria: { create: vi.fn() },
}));
const datosMock = vi.hoisted(() => ({
  facturasAbiertas: vi.fn(),
  buscarClientes: vi.fn(),
  listarBancosYCajas: vi.fn(),
}));
vi.mock("../../config/prisma", () => ({ prisma: prismaMock }));
vi.mock("./siesa-planos.datos", () => datosMock);

import { generarPlanoCheque } from "./siesa-planos.controller";

const abierta = {
  rowid: 10,
  tercero: "900000001",
  terceroNombre: "CLIENTE DE PRUEBA",
  auxiliar: "13050505",
  co: "001",
  un: "99",
  sucursal: "001",
  tipoDocto: "FVE",
  consecutivo: 100,
  cuota: 0,
  fecha: null,
  vence: null,
  saldo: 1000,
  vendedor: "DR",
};

const cuerpo = (valor = 1000, rowid = 10) => ({
  terceroRowId: 5,
  fecha: "2026-12-10",
  co: "001",
  caja: "005",
  cheques: [{ banco: "07", numero: "1", cuenta: "123", valor, fechaConsignacion: "2027-01-10" }],
  facturas: [{ rowid, valor }],
});

async function pedir(body: unknown) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
  await generarPlanoCheque(
    { user: { id: "u1", tenantId: "t1", nombre: "Conta" }, body } as never,
    res as never,
  );
  return res;
}

describe("generarPlanoCheque", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.tenant.findUnique.mockResolvedValue({ siesaCiaId: 1 });
    datosMock.facturasAbiertas.mockResolvedValue([abierta]);
  });

  it("usa la compañía del tenant, entrega el archivo y deja auditoría", async () => {
    const res = await pedir(cuerpo());
    expect(prismaMock.tenant.findUnique.mock.calls[0][0].where).toEqual({ id: "t1" });
    expect(datosMock.facturasAbiertas).toHaveBeenCalledWith(1, 5);
    const respuesta = res.json.mock.calls[0][0];
    expect(respuesta.nombreArchivo).toBe("CH-POSFECHADO_900000001_20261210.txt");
    expect(respuesta.lineas.map((l: { longitud: number }) => l.longitud)).toEqual([
      18, 449, 466, 121, 18,
    ]);
    expect(prismaMock.auditoria.create).toHaveBeenCalledOnce();
  });

  it.each([
    ["factura que no es de ese cliente", cuerpo(1000, 999), /ya no tiene saldo/],
    ["valor mayor que el saldo", cuerpo(1000.01), /no se le puede aplicar más/],
  ])("rechaza %s", async (_n, body, mensaje) => {
    const res = await pedir(body);
    expect(res.status).toHaveBeenCalledWith(422);
    expect(res.json.mock.calls[0][0].message).toMatch(mensaje);
    expect(prismaMock.auditoria.create).not.toHaveBeenCalled();
  });

  it("sin vendedor no genera: el cobrador es obligatorio", async () => {
    datosMock.facturasAbiertas.mockResolvedValue([{ ...abierta, vendedor: null }]);
    const res = await pedir(cuerpo());
    expect(res.status).toHaveBeenCalledWith(422);
  });

  it("sin compañía de Siesa no consulta nada", async () => {
    prismaMock.tenant.findUnique.mockResolvedValue({ siesaCiaId: null });
    const res = await pedir(cuerpo());
    expect(res.status).toHaveBeenCalledWith(409);
    expect(datosMock.facturasAbiertas).not.toHaveBeenCalled();
  });
});
