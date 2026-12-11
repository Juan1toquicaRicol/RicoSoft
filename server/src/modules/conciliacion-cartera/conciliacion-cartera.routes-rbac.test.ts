import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Conciliación de cartera (copia de trabajo): permisos, aislamiento por tenant y
 * comportamiento de la sincronización con el router REAL y el requirePermission
 * REAL, sin base de datos ni SIESA (ambos simulados). La autenticación se
 * sustituye solo para fijar los permisos de la sesión.
 *
 * Lo crítico que se demuestra:
 *  - creditos.conciliar SOLO (sin creditos.ver) NO permite mutar.
 *  - el tenant y la compañía de SIESA salen de la sesión, nunca del cuerpo.
 *  - todo lo escrito lleva el tenantId de la sesión.
 *  - SIESA solo se LEE: ninguna función de escritura existe ni se invoca.
 */
const m = vi.hoisted(() => {
  const db = {
    carteraConciliacionFactura: {
      count: vi.fn(),
      findMany: vi.fn(),
      aggregate: vi.fn(),
      groupBy: vi.fn(),
      createMany: vi.fn(),
      updateMany: vi.fn(),
    },
    carteraConciliacionSincronizacion: {
      create: vi.fn(),
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    carteraConciliacionTerceroExcluido: { findMany: vi.fn() },
    carteraConciliacionAplicacion: { findMany: vi.fn(), updateMany: vi.fn() },
    auditoria: { create: vi.fn() },
    $transaction: vi.fn(),
  };
  return {
    permisos: [] as string[],
    isSuperadmin: false,
    db,
    resolverCiaSiesa: vi.fn(),
    leerFacturas: vi.fn(),
    leerEstados: vi.fn(),
  };
});

vi.mock("../../config/prisma", () => ({ prisma: {} }));
vi.mock("../../lib/tenant-prisma", () => ({ getTenantPrisma: vi.fn(() => m.db) }));
vi.mock("../../lib/siesa-tenant", () => ({ resolverCiaSiesa: m.resolverCiaSiesa }));
vi.mock("../integraciones-siesa/siesa-cartera-conciliacion.service", () => ({
  leerFacturasVentaAbiertasSiesa: m.leerFacturas,
  leerEstadoFilasSiesa: m.leerEstados,
}));
vi.mock("../../middleware/auth.middleware", async () => {
  const real = await vi.importActual<typeof import("../../middleware/auth.middleware")>(
    "../../middleware/auth.middleware",
  );
  return {
    ...real,
    authenticateJWT: (req: { user?: unknown }, _res: unknown, next: () => void) => {
      req.user = {
        id: "u1",
        tenantId: "ten-A",
        nombre: "Usuario A",
        isSuperadmin: m.isSuperadmin,
        permisos: m.permisos,
      };
      next();
    },
  };
});

const { default: router } = await import("./conciliacion-cartera.routes");
const { permisosRequeridos } = await import("../../lib/catalogo-permisos");
const { PERMISOS_SISTEMA } = await import("../../lib/permissions");

const app = express();
app.use(express.json());
app.use("/api/conciliacion-cartera", router);

const conPermiso = (permiso: string) => permisosRequeridos(permiso);
const fecha = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const factura = (rowId: number, extra: Record<string, unknown> = {}) => ({
  siesaRowId: rowId,
  terceroRowId: 100,
  terceroNit: "900111222",
  terceroNombre: "CLIENTE UNO SAS",
  tipoDocto: "FVE",
  prefijo: null,
  consecutivo: 5000 + rowId,
  nroCuota: 0,
  fechaDocumento: fecha("2026-10-01"),
  fechaVencimiento: fecha("2026-11-30"),
  monedaDocumento: "COP",
  saldo: 1000,
  ...extra,
});

beforeEach(() => {
  m.permisos = [];
  m.isSuperadmin = false;
  vi.clearAllMocks();
  m.resolverCiaSiesa.mockResolvedValue(1);
  m.leerFacturas.mockResolvedValue([]);
  m.leerEstados.mockResolvedValue(new Map());
  m.db.carteraConciliacionSincronizacion.create.mockResolvedValue({
    id: "sync-1",
    iniciadaEn: new Date(),
  });
  m.db.carteraConciliacionSincronizacion.findFirst.mockResolvedValue(null);
  m.db.carteraConciliacionSincronizacion.updateMany.mockResolvedValue({ count: 1 });
  m.db.carteraConciliacionFactura.findMany.mockResolvedValue([]);
  m.db.carteraConciliacionFactura.createMany.mockResolvedValue({ count: 0 });
  m.db.carteraConciliacionFactura.updateMany.mockResolvedValue({ count: 1 });
  m.db.carteraConciliacionTerceroExcluido.findMany.mockResolvedValue([]);
  m.db.auditoria.create.mockResolvedValue({});
  m.db.carteraConciliacionAplicacion.findMany.mockResolvedValue([]);
  m.db.$transaction.mockImplementation(async (fn: (tx: typeof m.db) => unknown) => fn(m.db));
});

describe("permisos", () => {
  it("GET /facturas: 403 sin creditos.ver, sin tocar la base de datos", async () => {
    const res = await request(app).get("/api/conciliacion-cartera/facturas");
    expect(res.status).toBe(403);
    expect(m.resolverCiaSiesa).not.toHaveBeenCalled();
  });

  it("POST /sincronizar: 403 sin permisos y 403 con solo creditos.ver (sin tocar SIESA ni la BD)", async () => {
    let res = await request(app).post("/api/conciliacion-cartera/sincronizar");
    expect(res.status).toBe(403);

    m.permisos = [PERMISOS_SISTEMA.CREDITOS_VER];
    res = await request(app).post("/api/conciliacion-cartera/sincronizar");
    expect(res.status).toBe(403);
    expect(m.leerFacturas).not.toHaveBeenCalled();
    expect(m.db.carteraConciliacionSincronizacion.create).not.toHaveBeenCalled();
  });

  it("POST /sincronizar: creditos.conciliar SIN creditos.ver también da 403 (dependencia del catálogo)", async () => {
    m.permisos = [PERMISOS_SISTEMA.CREDITOS_CONCILIAR];
    const res = await request(app).post("/api/conciliacion-cartera/sincronizar");
    expect(res.status).toBe(403);
    expect(m.leerFacturas).not.toHaveBeenCalled();
    expect(m.db.carteraConciliacionSincronizacion.create).not.toHaveBeenCalled();
  });

  it("creditos.conciliar exige creditos.ver, y creditos.gestionar NO cambió (sigue sin exigirlo)", () => {
    expect(permisosRequeridos(PERMISOS_SISTEMA.CREDITOS_CONCILIAR)).toEqual([
      "creditos.conciliar",
      "creditos.ver",
    ]);
    expect(permisosRequeridos(PERMISOS_SISTEMA.CREDITOS_GESTIONAR)).toEqual(["creditos.gestionar"]);
    expect(permisosRequeridos(PERMISOS_SISTEMA.CREDITOS_ELIMINAR)).toEqual(["creditos.eliminar"]);
  });

  it("con ambos permisos la sincronización llega al controlador", async () => {
    m.permisos = conPermiso(PERMISOS_SISTEMA.CREDITOS_CONCILIAR);
    const res = await request(app).post("/api/conciliacion-cartera/sincronizar");
    expect(res.status).toBe(200);
  });
});

describe("GET /facturas", () => {
  it("responde disponible:false (200) sin tocar la copia cuando el tenant no tiene compañía SIESA", async () => {
    m.permisos = [PERMISOS_SISTEMA.CREDITOS_VER];
    m.resolverCiaSiesa.mockResolvedValue(null);
    const res = await request(app).get("/api/conciliacion-cartera/facturas");
    expect(res.status).toBe(200);
    expect(res.body.disponible).toBe(false);
    expect(m.db.carteraConciliacionFactura.findMany).not.toHaveBeenCalled();
  });

  it("filtra SIEMPRE por el tenant de la sesión, ignorando un tenantId enviado por el cliente", async () => {
    m.permisos = [PERMISOS_SISTEMA.CREDITOS_VER];
    m.db.carteraConciliacionFactura.count.mockResolvedValue(0);
    m.db.carteraConciliacionFactura.findMany.mockResolvedValue([]);
    m.db.carteraConciliacionFactura.aggregate.mockResolvedValue({
      _sum: { saldoSiesa: null },
      _count: 0,
    });
    m.db.carteraConciliacionFactura.groupBy.mockResolvedValue([]);
    const res = await request(app).get(
      "/api/conciliacion-cartera/facturas?tenantId=ten-B&search=ACME&estado=TODAS",
    );
    expect(res.status).toBe(200);
    const where = m.db.carteraConciliacionFactura.findMany.mock.calls[0][0].where;
    expect(where.tenantId).toBe("ten-A");
    expect(JSON.stringify(where)).not.toContain("ten-B");
    expect(where.estadoSiesa).toBeUndefined(); // TODAS
    expect(where.OR).toEqual([
      { terceroNombre: { contains: "ACME" } },
      { terceroNit: { contains: "ACME" } },
    ]);
    for (const llamada of m.db.carteraConciliacionFactura.aggregate.mock.calls) {
      expect(llamada[0].where.tenantId).toBe("ten-A");
    }
  });

  it("clasifica estado y mora solo en filas abiertas, con la misma regla que la cartera en vivo", async () => {
    m.permisos = [PERMISOS_SISTEMA.CREDITOS_VER];
    // 9,5 días atrás: la mora se redondea hacia arriba (misma regla que la
    // cartera en vivo), así que son 10 días sin caer justo en la frontera.
    const vencida = new Date(Date.now() - 9.5 * 24 * 60 * 60 * 1000);
    m.db.carteraConciliacionFactura.count.mockResolvedValue(2);
    m.db.carteraConciliacionFactura.findMany.mockResolvedValue([
      {
        id: "f1",
        ...factura(1, { fechaVencimiento: vencida }),
        saldoSiesa: 500,
        estadoSiesa: "ABIERTA",
        canceladaEnSiesa: null,
        sincronizadoEn: new Date(),
      },
      {
        id: "f2",
        ...factura(2),
        saldoSiesa: 0,
        estadoSiesa: "CANCELADA",
        canceladaEnSiesa: fecha("2026-11-20"),
        sincronizadoEn: new Date(),
      },
    ]);
    m.db.carteraConciliacionFactura.aggregate.mockResolvedValue({
      _sum: { saldoSiesa: 500 },
      _count: 1,
    });
    m.db.carteraConciliacionFactura.groupBy.mockResolvedValue([{ terceroRowId: 100 }]);
    const res = await request(app).get("/api/conciliacion-cartera/facturas?estado=TODAS");
    expect(res.body.items[0]).toMatchObject({ estado: "Vencido", diasMora: 10, saldoSiesa: 500 });
    expect(res.body.items[1]).toMatchObject({
      estado: null,
      diasMora: 0,
      estadoSiesa: "CANCELADA",
    });
  });
});

describe("POST /sincronizar", () => {
  beforeEach(() => {
    m.permisos = conPermiso(PERMISOS_SISTEMA.CREDITOS_CONCILIAR);
  });

  it("400 y NO consulta SIESA cuando el tenant no tiene compañía configurada", async () => {
    m.resolverCiaSiesa.mockResolvedValue(null);
    const res = await request(app).post("/api/conciliacion-cartera/sincronizar");
    expect(res.status).toBe(400);
    expect(m.leerFacturas).not.toHaveBeenCalled();
    expect(m.db.carteraConciliacionSincronizacion.create).not.toHaveBeenCalled();
  });

  it("usa la compañía del tenant de la sesión, no una enviada en el cuerpo", async () => {
    const res = await request(app)
      .post("/api/conciliacion-cartera/sincronizar")
      .send({ ciaId: 99, tenantId: "ten-B" });
    expect(res.status).toBe(200);
    expect(m.resolverCiaSiesa).toHaveBeenCalledWith("ten-A");
    expect(m.leerFacturas).toHaveBeenCalledWith(1);
    expect(m.leerEstados).toHaveBeenCalledWith(1, []);
  });

  it("crea las facturas con el tenant de la sesión, audita en la MISMA transacción y registra el resumen", async () => {
    m.leerFacturas.mockResolvedValue([factura(1), factura(2, { saldo: 250.5 })]);
    const res = await request(app).post("/api/conciliacion-cartera/sincronizar");
    expect(res.status).toBe(200);
    expect(res.body.resumen).toMatchObject({ filasAbiertas: 2, creadas: 2, saldoTotal: 1250.5 });

    const datos = m.db.carteraConciliacionFactura.createMany.mock.calls[0][0].data;
    expect(datos).toHaveLength(2);
    expect(datos.every((d: { tenantId: string }) => d.tenantId === "ten-A")).toBe(true);

    expect(m.db.$transaction).toHaveBeenCalledTimes(1);
    const auditoria = m.db.auditoria.create.mock.calls[0][0].data;
    expect(auditoria).toMatchObject({
      tenantId: "ten-A",
      usuarioId: "u1",
      accion: "CARTERA_SINCRONIZADA",
      entidadTipo: "CarteraConciliacionSincronizacion",
      entidadId: "sync-1",
    });
    const cierre = m.db.carteraConciliacionSincronizacion.updateMany.mock.calls.find(
      (c) => c[0].data.estado === "OK",
    );
    expect(cierre?.[0].where).toEqual({ id: "sync-1", tenantId: "ten-A" });
  });

  it("no crea filas de terceros excluidos", async () => {
    m.db.carteraConciliacionTerceroExcluido.findMany.mockResolvedValue([{ terceroRowId: 777 }]);
    m.leerFacturas.mockResolvedValue([factura(1, { terceroRowId: 777 }), factura(2)]);
    await request(app).post("/api/conciliacion-cartera/sincronizar");
    const datos = m.db.carteraConciliacionFactura.createMany.mock.calls[0][0].data;
    expect(datos.map((d: { siesaRowId: number }) => d.siesaRowId)).toEqual([2]);
    expect(m.db.carteraConciliacionTerceroExcluido.findMany.mock.calls[0][0].where).toEqual({
      tenantId: "ten-A",
    });
  });

  it("una factura saldada se consulta por clave y queda CANCELADA (no desaparecida)", async () => {
    m.db.carteraConciliacionFactura.findMany.mockResolvedValue([
      {
        id: "f9",
        ...factura(9),
        saldoSiesa: 1000,
        estadoSiesa: "ABIERTA",
        canceladaEnSiesa: null,
      },
    ]);
    m.leerFacturas.mockResolvedValue([]);
    m.leerEstados.mockResolvedValue(new Map([[9, { canceladaEn: fecha("2026-11-25"), saldo: 0 }]]));
    const res = await request(app).post("/api/conciliacion-cartera/sincronizar");
    expect(res.status).toBe(200);
    expect(m.leerEstados).toHaveBeenCalledWith(1, [9]);
    expect(res.body.resumen.canceladas).toBe(1);
    const actualizacion = m.db.carteraConciliacionFactura.updateMany.mock.calls[0][0];
    expect(actualizacion.where).toEqual({ id: "f9", tenantId: "ten-A" });
    expect(actualizacion.data).toMatchObject({
      estadoSiesa: "CANCELADA",
      canceladaEnSiesa: fecha("2026-11-25"),
      saldoSiesa: 0,
    });
  });

  it("un pago enviado que SIESA ya registró pasa solo a REFLEJADA", async () => {
    m.db.carteraConciliacionAplicacion.findMany.mockResolvedValue([
      {
        id: "a1",
        facturaId: "f1",
        estado: "MARCADA_EN_SIESA",
        valorAplicado: 400,
        saldoSiesaAlMarcar: 1000,
        factura: { saldoSiesa: 600, estadoSiesa: "ABIERTA" },
      },
      {
        id: "a2",
        facturaId: "f2",
        estado: "MARCADA_EN_SIESA",
        valorAplicado: 400,
        saldoSiesaAlMarcar: 1000,
        factura: { saldoSiesa: 1000, estadoSiesa: "ABIERTA" }, // aún no se importó
      },
    ]);
    m.db.carteraConciliacionAplicacion.updateMany.mockResolvedValue({ count: 1 });
    const res = await request(app).post("/api/conciliacion-cartera/sincronizar");
    expect(res.body.resumen.reflejadas).toBe(1);
    expect(m.db.carteraConciliacionAplicacion.updateMany).toHaveBeenCalledTimes(1);
    const cambio = m.db.carteraConciliacionAplicacion.updateMany.mock.calls[0][0];
    expect(cambio.where).toEqual({ id: "a1", tenantId: "ten-A", estado: "MARCADA_EN_SIESA" });
    expect(cambio.data.estado).toBe("REFLEJADA");
  });

  it("409 sin consultar SIESA si ya hay otra sincronización en curso, y cierra la propia como ERROR", async () => {
    m.db.carteraConciliacionSincronizacion.findFirst.mockResolvedValue({ id: "otra" });
    const res = await request(app).post("/api/conciliacion-cartera/sincronizar");
    expect(res.status).toBe(409);
    expect(m.leerFacturas).not.toHaveBeenCalled();
    expect(m.db.carteraConciliacionFactura.createMany).not.toHaveBeenCalled();
    const cierre = m.db.carteraConciliacionSincronizacion.updateMany.mock.calls[0][0];
    expect(cierre.data.estado).toBe("ERROR");
    expect(cierre.where).toEqual({ id: "sync-1", tenantId: "ten-A" });
  });

  it("si SIESA falla responde 502, NO escribe en la copia y deja la sincronización en ERROR", async () => {
    const { marcarErrorSiesa } = await import("../../lib/siesa-errores");
    m.leerFacturas.mockRejectedValue(
      marcarErrorSiesa(
        Object.assign(new Error("ECONNRESET"), { name: "ConnectionError", code: "ESOCKET" }),
      ),
    );
    const res = await request(app).post("/api/conciliacion-cartera/sincronizar");
    expect(res.status).toBe(502);
    expect(m.db.$transaction).not.toHaveBeenCalled();
    expect(m.db.carteraConciliacionFactura.createMany).not.toHaveBeenCalled();
    expect(m.db.auditoria.create).not.toHaveBeenCalled();
    const cierre = m.db.carteraConciliacionSincronizacion.updateMany.mock.calls[0][0];
    expect(cierre.data.estado).toBe("ERROR");
  });

  it("si falla la transacción no se audita ni se marca OK (todo o nada)", async () => {
    m.leerFacturas.mockResolvedValue([factura(1)]);
    m.db.$transaction.mockRejectedValue(new Error("deadlock"));
    const res = await request(app).post("/api/conciliacion-cartera/sincronizar");
    expect(res.status).toBe(500);
    expect(m.db.auditoria.create).not.toHaveBeenCalled();
    const estados = m.db.carteraConciliacionSincronizacion.updateMany.mock.calls.map(
      (c) => c[0].data.estado,
    );
    expect(estados).toEqual(["ERROR"]);
  });
});
