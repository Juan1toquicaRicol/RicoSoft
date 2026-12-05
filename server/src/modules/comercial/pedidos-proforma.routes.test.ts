import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Proforma de un pedido: POST (crear), PATCH (editar) y DELETE, con el router
 * REAL y requireAllPermissions REAL. Se sustituyen autenticación, base de datos,
 * Siesa y consecutivos.
 */
const db = vi.hoisted(() => ({
  pedidoComercial: { findFirst: vi.fn(), updateMany: vi.fn() },
  proforma: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn(), delete: vi.fn() },
  proformaItem: { deleteMany: vi.fn(), count: vi.fn(), updateMany: vi.fn() },
  auditoria: { create: vi.fn(), findFirst: vi.fn() },
  configuracionComercial: { findFirst: vi.fn() },
  transaction: vi.fn(),
}));
const siesa = vi.hoisted(() => ({
  resolverCia: vi.fn(),
  leerLineasPdv: vi.fn(),
  leerConfiguracionRetencionSiesa: vi.fn(),
  leerCotizacionOrigenPdv: vi.fn(),
}));
const consecutivo = vi.hoisted(() => ({ siguiente: vi.fn(), avanzar: vi.fn() }));

vi.mock("../../config/prisma", () => ({
  prisma: { ...db, $transaction: db.transaction },
}));
vi.mock("../../lib/siesa-tenant", () => ({ resolverCiaSiesa: siesa.resolverCia }));
vi.mock("./pedidos-estado-unoee.service", () => ({ leerLineasPdv: siesa.leerLineasPdv }));
vi.mock("./pedidos-siesa.service", async (importOriginal) => {
  const original = await importOriginal<typeof import("./pedidos-siesa.service")>();
  return {
    ...original,
    leerConfiguracionRetencionSiesa: siesa.leerConfiguracionRetencionSiesa,
    leerCotizacionOrigenPdv: siesa.leerCotizacionOrigenPdv,
  };
});
vi.mock("../proformas/proformas-consecutivo", () => ({
  siguienteNumeroProforma: consecutivo.siguiente,
  avanzarContadorProforma: consecutivo.avanzar,
}));
vi.mock("../../middleware/auth.middleware", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../middleware/auth.middleware")>();
  return {
    ...original,
    authenticateJWT: (
      req: express.Request & { user?: unknown },
      res: express.Response,
      next: express.NextFunction,
    ) => {
      const cabecera = req.header("x-test-user");
      if (!cabecera) return res.status(401).json({ message: "No autenticado." });
      req.user = JSON.parse(cabecera);
      return next();
    },
  };
});
vi.mock("../../middleware/tenant-prisma.middleware", () => ({
  attachTenantPrisma: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import comercialRoutes from "./comercial.routes";

const app = express();
app.use(express.json());
app.use("/api/comercial", comercialRoutes);
app.use(
  (_err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(502).json({ message: "No fue posible conectar con Siesa en este momento." });
  },
);

const usuario = (permisos: string[], tenantId = "tenant-A") =>
  JSON.stringify({ id: "u1", nombre: "Ana", tenantId, isSuperadmin: false, permisos });
const ID = "11111111-1111-4111-8111-111111111111";
const RUTA = `/api/comercial/pedidos/${ID}/proforma`;
const AMBOS = [
  "proformas.ver",
  "proformas.gestionar",
  "pedidos_comerciales.ver",
  "pedidos_comerciales.gestionar",
];
const ITEM_ID = "22222222-2222-4222-8222-222222222222";

const itemPedido = {
  orden: 0,
  itemRowId: 7265,
  referencia: "REF-1",
  descripcion: "Producto",
  bodegaRowId: 4,
  bodega: null,
  unidadMedida: "KG",
  cantidad: 2000,
  precioUnitario: 11000,
  descuentoPct: 0,
  ivaPct: 19,
};
const pedidoBase = {
  id: ID,
  tenantId: "tenant-A",
  numero: 115,
  proformaId: null,
  erpRowId: 127950,
  erpNumero: "PDV-56573",
  clienteRowId: 450,
  clienteNombre: "Cliente Uno",
  clienteNit: "900123456",
  vendedorNombre: "Vendedora",
  moneda: "COP",
  observaciones: null,
  items: [itemPedido],
};
/** Configuración de retenciones de Siesa: clases activas con la llave de renta/IVA/ICA de siempre. */
const configRetencion = (clases: [number, boolean][]) => ({
  clientes: clases.map(([clase, aplica]) => ({ clase, aplica, llave: `L${clase}` })),
  grupoPorItem: new Map<number, string | null>(),
  reglasGrupo: [],
  llaves: new Map([
    ["L1", { tasa: 2.5, porcentajeBase: 100, baseMinima: 0 }],
    ["L2", { tasa: 15, porcentajeBase: 100, baseMinima: 0 }],
    ["L3", { tasa: 0.7, porcentajeBase: 100, baseMinima: 0 }],
    ["L34", { tasa: 0.7, porcentajeBase: 100, baseMinima: 0 }],
  ]),
});
const lineaSiesa = (cantidadRemisionada: number) => ({
  item: { itemRowId: 7265, cantidadRemisionada },
  impuesto: 0,
  valorNeto: 0,
});

beforeEach(() => {
  vi.clearAllMocks();
  db.pedidoComercial.findFirst.mockResolvedValue(pedidoBase);
  db.pedidoComercial.updateMany.mockResolvedValue({ count: 1 });
  db.proforma.create.mockResolvedValue({ id: "prof-1", numero: 75 });
  db.proforma.findFirst.mockResolvedValue({ id: "prof-1", numero: 75, estado: "PEDIDO_CREADO" });
  db.proforma.update.mockResolvedValue({});
  db.proforma.delete.mockResolvedValue({});
  db.proformaItem.deleteMany.mockResolvedValue({ count: 1 });
  db.proformaItem.count.mockResolvedValue(1);
  db.proformaItem.updateMany.mockResolvedValue({ count: 1 });
  db.configuracionComercial.findFirst.mockResolvedValue({
    retencionFuentePct: 2.5,
    retencionIvaPct: 15,
    retencionIcaPct: 0.7,
  });
  db.transaction.mockImplementation(async (arg: unknown) =>
    typeof arg === "function"
      ? (arg as (tx: unknown) => unknown)({
          proforma: db.proforma,
          proformaItem: db.proformaItem,
          pedidoComercial: db.pedidoComercial,
          auditoria: db.auditoria,
        })
      : Promise.all(arg as Promise<unknown>[]),
  );
  db.auditoria.create.mockResolvedValue({});
  db.auditoria.findFirst.mockResolvedValue({ id: "aud-1" });
  consecutivo.siguiente.mockResolvedValue(75);
  consecutivo.avanzar.mockResolvedValue(undefined);
  siesa.resolverCia.mockResolvedValue(7);
  siesa.leerLineasPdv.mockResolvedValue([lineaSiesa(250)]);
  siesa.leerConfiguracionRetencionSiesa.mockResolvedValue(configRetencion([[1, true]]));
  siesa.leerCotizacionOrigenPdv.mockResolvedValue("COT-35483");
});

describe("POST /comercial/pedidos/:id/proforma", () => {
  it("sin sesión -> 401", async () => {
    expect((await request(app).post(RUTA)).status).toBe(401);
  });

  it("necesita los permisos de proformas y de pedidos en gestionar", async () => {
    const res = await request(app)
      .post(RUTA)
      .set("x-test-user", usuario(["proformas.ver", "proformas.gestionar"]));
    expect(res.status).toBe(403);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("pedido de otra empresa -> 404 sin crear nada", async () => {
    db.pedidoComercial.findFirst.mockResolvedValue(null);
    const res = await request(app).post(RUTA).set("x-test-user", usuario(AMBOS, "tenant-B"));
    expect(res.status).toBe(404);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("pedido que ya tiene proforma -> 409", async () => {
    db.pedidoComercial.findFirst.mockResolvedValue({ ...pedidoBase, proformaId: "otra" });
    const res = await request(app).post(RUTA).set("x-test-user", usuario(AMBOS));
    expect(res.status).toBe(409);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("pedido sin vínculo con Siesa: no hay remisiones, se factura lo pedido", async () => {
    db.pedidoComercial.findFirst.mockResolvedValue({
      ...pedidoBase,
      erpRowId: null,
      erpNumero: null,
    });
    const res = await request(app).post(RUTA).set("x-test-user", usuario(AMBOS));
    expect(res.status).toBe(201);
    expect(siesa.leerLineasPdv).not.toHaveBeenCalled();
    expect(siesa.leerCotizacionOrigenPdv).not.toHaveBeenCalled();
    const data = db.proforma.create.mock.calls[0][0].data;
    expect(data.cotizacionNumero).toBeNull();
    expect(data.items.create).toEqual([expect.objectContaining({ cantidad: 2000 })]);
  });

  it("pedido sin remisiones todavía: la proforma sale con las cantidades del pedido", async () => {
    siesa.leerLineasPdv.mockResolvedValue([lineaSiesa(0)]);
    const res = await request(app).post(RUTA).set("x-test-user", usuario(AMBOS));
    expect(res.status).toBe(201);
    expect(db.proforma.create.mock.calls[0][0].data.items.create).toEqual([
      expect.objectContaining({ cantidad: 2000 }),
    ]);
  });

  it("factura solo lo remisionado: 250 de 2000 pedidos", async () => {
    const res = await request(app).post(RUTA).set("x-test-user", usuario(AMBOS));

    expect(res.status).toBe(201);
    expect(siesa.leerLineasPdv).toHaveBeenCalledWith(7, 127950);
    const data = db.proforma.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      numero: 75,
      estado: "PEDIDO_CREADO",
      clienteRowId: 450,
      cotizacionNumero: "COT-35483",
      cotizacionOrigen: "siesa",
      erpDocumentoNumero: "PDV-56573",
    });
    expect(data.items.create).toEqual([
      expect.objectContaining({ orden: 0, itemRowId: 7265, cantidad: 250, precioUnitario: 11000 }),
    ]);
    expect(db.pedidoComercial.updateMany.mock.calls[0][0].data).toEqual({ proformaId: "prof-1" });
  });

  it("omite los ítems sin nada remisionado y numera solo los que sí", async () => {
    db.pedidoComercial.findFirst.mockResolvedValue({
      ...pedidoBase,
      items: [itemPedido, { ...itemPedido, orden: 1, itemRowId: 9001 }],
    });
    siesa.leerLineasPdv.mockResolvedValue([
      lineaSiesa(0),
      { item: { itemRowId: 9001, cantidadRemisionada: 40 }, impuesto: 0, valorNeto: 0 },
    ]);
    const res = await request(app).post(RUTA).set("x-test-user", usuario(AMBOS));
    expect(res.status).toBe(201);
    const items = db.proforma.create.mock.calls[0][0].data.items.create;
    expect(items).toEqual([expect.objectContaining({ orden: 0, itemRowId: 9001, cantidad: 40 })]);
  });

  it("líneas que no cuadran con Siesa -> 409 (no se adivina)", async () => {
    siesa.leerLineasPdv.mockResolvedValue([
      { item: { itemRowId: 1, cantidadRemisionada: 5 }, impuesto: 0, valorNeto: 0 },
    ]);
    const res = await request(app).post(RUTA).set("x-test-user", usuario(AMBOS));
    expect(res.status).toBe(409);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("trae las retenciones del cliente: renta y IVA sí, ICA no, con los porcentajes de la empresa", async () => {
    siesa.leerConfiguracionRetencionSiesa.mockResolvedValue(
      configRetencion([
        [1, true],
        [2, true],
        [3, false],
      ]),
    );
    await request(app).post(RUTA).set("x-test-user", usuario(AMBOS));
    expect(db.proforma.create.mock.calls[0][0].data).toMatchObject({
      aplicaRetencion: true,
      retencionPct: 2.5,
      aplicaRetencionIva: true,
      retencionIvaPct: 15,
      aplicaIca: false,
      icaPct: 0.7,
    });
  });

  it("sin configuración de empresa usa los porcentajes por defecto", async () => {
    db.configuracionComercial.findFirst.mockResolvedValue(null);
    await request(app).post(RUTA).set("x-test-user", usuario(AMBOS));
    expect(db.proforma.create.mock.calls[0][0].data).toMatchObject({
      retencionPct: 2.5,
      retencionIvaPct: 15,
      icaPct: 0.7,
    });
  });

  it("si Siesa no responde no crea nada (502)", async () => {
    siesa.leerLineasPdv.mockRejectedValue(new Error("timeout"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await request(app).post(RUTA).set("x-test-user", usuario(AMBOS));
    expect(res.status).toBe(502);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("si otra petición vinculó el pedido primero, se revierte (409)", async () => {
    db.pedidoComercial.updateMany.mockResolvedValue({ count: 0 });
    const res = await request(app).post(RUTA).set("x-test-user", usuario(AMBOS));
    expect(res.status).toBe(409);
    expect(db.auditoria.create).not.toHaveBeenCalled();
  });
});

describe("PATCH /comercial/pedidos/:id/proforma", () => {
  const RUTA_PATCH = RUTA;
  const proformaCreadaDesdePedido = () => {
    db.pedidoComercial.findFirst.mockResolvedValue({ ...pedidoBase, proformaId: "prof-1" });
  };
  const retenciones = {
    aplicaRetencion: false,
    retencionPct: 3.5,
    aplicaRetencionIva: true,
    retencionIvaPct: 15,
    aplicaIca: true,
    icaPct: 0.7,
  };

  it("necesita los permisos de gestionar", async () => {
    proformaCreadaDesdePedido();
    const res = await request(app)
      .patch(RUTA_PATCH)
      .set("x-test-user", usuario(["proformas.ver", "proformas.gestionar"]))
      .send({ retenciones });
    expect(res.status).toBe(403);
  });

  it("sin nada que editar -> 400", async () => {
    proformaCreadaDesdePedido();
    const res = await request(app).patch(RUTA_PATCH).set("x-test-user", usuario(AMBOS)).send({});
    expect(res.status).toBe(400);
  });

  it("un porcentaje fuera de rango -> 400", async () => {
    proformaCreadaDesdePedido();
    const res = await request(app)
      .patch(RUTA_PATCH)
      .set("x-test-user", usuario(AMBOS))
      .send({ retenciones: { ...retenciones, retencionPct: 150 } });
    expect(res.status).toBe(400);
  });

  it("pedido sin proforma -> 404", async () => {
    const res = await request(app)
      .patch(RUTA_PATCH)
      .set("x-test-user", usuario(AMBOS))
      .send({ retenciones });
    expect(res.status).toBe(404);
  });

  it("proforma que no se creó desde el pedido -> 409 y no se toca", async () => {
    proformaCreadaDesdePedido();
    db.auditoria.findFirst.mockResolvedValue(null);
    const res = await request(app)
      .patch(RUTA_PATCH)
      .set("x-test-user", usuario(AMBOS))
      .send({ retenciones });
    expect(res.status).toBe(409);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("edita las retenciones y audita, sin tocar el pedido", async () => {
    proformaCreadaDesdePedido();
    const res = await request(app)
      .patch(RUTA_PATCH)
      .set("x-test-user", usuario(AMBOS))
      .send({ retenciones });
    expect(res.status).toBe(200);
    expect(db.proforma.update.mock.calls[0][0]).toEqual({
      where: { id: "prof-1" },
      data: retenciones,
    });
    expect(db.pedidoComercial.updateMany).not.toHaveBeenCalled();
    const acciones = db.auditoria.create.mock.calls.map((c) => c[0].data.accion);
    expect(acciones).toEqual([
      "PROFORMA_EDITADA_DESDE_PEDIDO",
      "PEDIDO_COMERCIAL_PROFORMA_EDITADA",
    ]);
  });

  it("cambia la cantidad de un ítem de la proforma", async () => {
    proformaCreadaDesdePedido();
    const res = await request(app)
      .patch(RUTA_PATCH)
      .set("x-test-user", usuario(AMBOS))
      .send({ items: [{ id: ITEM_ID, cantidad: 180 }] });
    expect(res.status).toBe(200);
    expect(db.proformaItem.updateMany.mock.calls[0][0]).toEqual({
      where: { id: ITEM_ID, proformaId: "prof-1" },
      data: { cantidad: 180 },
    });
  });

  it("un ítem que no es de la proforma -> 400 y no se edita nada", async () => {
    proformaCreadaDesdePedido();
    db.proformaItem.count.mockResolvedValue(0);
    const res = await request(app)
      .patch(RUTA_PATCH)
      .set("x-test-user", usuario(AMBOS))
      .send({ items: [{ id: ITEM_ID, cantidad: 180 }] });
    expect(res.status).toBe(400);
    expect(db.transaction).not.toHaveBeenCalled();
  });
});

describe("DELETE /comercial/pedidos/:id/proforma", () => {
  it("necesita los mismos permisos que crear la proforma", async () => {
    const res = await request(app)
      .delete(RUTA)
      .set("x-test-user", usuario(["proformas.ver", "proformas.gestionar"]));
    expect(res.status).toBe(403);
  });

  it("pedido de otra empresa -> 404 sin tocar nada", async () => {
    db.pedidoComercial.findFirst.mockResolvedValue(null);
    const res = await request(app).delete(RUTA).set("x-test-user", usuario(AMBOS, "tenant-B"));
    expect(res.status).toBe(404);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("pedido sin proforma -> 404", async () => {
    const res = await request(app).delete(RUTA).set("x-test-user", usuario(AMBOS));
    expect(res.status).toBe(404);
  });

  it("proforma que no se creó desde el pedido -> 409 y no se borra", async () => {
    db.pedidoComercial.findFirst.mockResolvedValue({ ...pedidoBase, proformaId: "prof-1" });
    db.auditoria.findFirst.mockResolvedValue(null);
    const res = await request(app).delete(RUTA).set("x-test-user", usuario(AMBOS));
    expect(res.status).toBe(409);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("elimina la proforma, desvincula el pedido y audita ambos cambios", async () => {
    db.pedidoComercial.findFirst.mockResolvedValue({ ...pedidoBase, proformaId: "prof-1" });
    const res = await request(app).delete(RUTA).set("x-test-user", usuario(AMBOS));

    expect(res.status).toBe(204);
    expect(db.pedidoComercial.updateMany.mock.calls[0][0]).toEqual({
      where: { id: ID, tenantId: "tenant-A", proformaId: "prof-1" },
      data: { proformaId: null },
    });
    expect(db.proformaItem.deleteMany).toHaveBeenCalledWith({ where: { proformaId: "prof-1" } });
    expect(db.proforma.delete).toHaveBeenCalledWith({ where: { id: "prof-1" } });
    const acciones = db.auditoria.create.mock.calls.map((c) => c[0].data.accion);
    expect(acciones).toEqual([
      "PROFORMA_ELIMINADA_DESDE_PEDIDO",
      "PEDIDO_COMERCIAL_PROFORMA_DESVINCULADA",
    ]);
  });
});
