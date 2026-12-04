import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Seguimiento del pedido: la función pura que arma el historial y la ruta REAL
 * GET /comercial/pedidos/:id/seguimiento (requirePermission real; se sustituyen
 * solo la autenticación JWT, tenantPrisma y la base de datos).
 */
const siesa = vi.hoisted(() => ({ cia: vi.fn(), hechos: vi.fn() }));
vi.mock("../../lib/siesa-tenant", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../lib/siesa-tenant")>();
  return { ...original, resolverCiaSiesa: siesa.cia };
});
vi.mock("./pedidos-seguimiento-siesa.service", () => ({
  leerHechosSiesaPedido: siesa.hechos,
}));

const db = vi.hoisted(() => ({
  pedidoComercial: { findFirst: vi.fn() },
  auditoria: { findMany: vi.fn() },
  user: { findMany: vi.fn() },
}));

vi.mock("../../config/prisma", () => ({ prisma: db }));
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
import {
  construirEventosSiesa,
  construirSeguimiento,
  instanteDesdeSiesa,
  sinConsecutivoInterno,
  unirSeguimiento,
  type HechosSiesaPedido,
  type EventoAuditoriaPedido,
} from "./pedidos-seguimiento";

const evento = (over: Partial<EventoAuditoriaPedido>): EventoAuditoriaPedido => ({
  id: "e1",
  accion: "PEDIDO_COMERCIAL_CONFIRMADO",
  detalle: "Ana confirmó el pedido.",
  datosAnteriores: null,
  datosNuevos: null,
  createdAt: new Date("2026-12-01T10:00:00Z"),
  usuario: { nombre: "Ana" },
  ...over,
});

describe("sinConsecutivoInterno", () => {
  it("quita PC-xxxxx del texto sin dejar espacios ni puntuación rara", () => {
    expect(sinConsecutivoInterno("Ana confirmó el pedido PC-00001.")).toBe(
      "Ana confirmó el pedido.",
    );
    expect(sinConsecutivoInterno("vinculó el pedido PC-12345 con la proforma 7")).toBe(
      "vinculó el pedido con la proforma 7",
    );
    expect(sinConsecutivoInterno("Sin consecutivo.")).toBe("Sin consecutivo.");
  });
});

describe("construirSeguimiento", () => {
  it("pedido traído del CRM: 'Pedido creado', 'Desde el CRM', a nombre de quien lo creó allá", () => {
    const [e] = construirSeguimiento(
      [
        evento({
          accion: "PEDIDO_COMERCIAL_SIESA_CREADO",
          detalle: "Ana ingresó el pedido PC-001234 desde Siesa (56690, rowid 128091).",
          usuario: { nombre: "Ana Quien Abrió La Bandeja" },
        }),
      ],
      "  Vendedora CRM ",
    );
    expect(e.etiqueta).toBe("Pedido creado");
    expect(e.detalle).toBe("Desde el CRM");
    expect(e.actor).toBe("Vendedora CRM");
    expect(JSON.stringify(e)).not.toMatch(/PC-|Siesa/);
  });

  it("pedido del CRM: 'Pedido creado' usa la fecha de creación en Siesa, no la de ingreso a RicoSoft", () => {
    const [e] = construirSeguimiento(
      [
        evento({
          accion: "PEDIDO_COMERCIAL_SIESA_CREADO",
          createdAt: new Date("2026-12-05T10:00:00Z"),
        }),
      ],
      null,
      new Date("2026-12-04T14:09:28Z"),
    );
    expect(e.fecha.toISOString()).toBe("2026-12-04T19:09:28.000Z");
    // Un evento que no es del CRM conserva su fecha.
    const [otro] = construirSeguimiento(
      [evento({ createdAt: new Date("2026-12-05T10:00:00Z") })],
      null,
      new Date("2026-12-04T14:09:28Z"),
    );
    expect(otro.fecha.toISOString()).toBe("2026-12-05T10:00:00.000Z");
  });

  it("pedido del CRM sin vendedor conserva el actor de la auditoría; otros eventos no cambian", () => {
    const [crm, otro] = construirSeguimiento(
      [
        evento({ id: "1", accion: "PEDIDO_COMERCIAL_SIESA_CREADO", usuario: { nombre: "Ana" } }),
        evento({
          id: "2",
          detalle: "Ana confirmó el pedido PC-00001.",
          createdAt: new Date("2026-12-02T10:00:00Z"),
        }),
      ],
      "Vendedora CRM",
    );
    expect(
      construirSeguimiento([evento({ accion: "PEDIDO_COMERCIAL_SIESA_CREADO" })])[0].actor,
    ).toBe("Ana");
    expect(crm.actor).toBe("Vendedora CRM");
    expect(otro.actor).toBe("Ana");
    // El consecutivo interno que traen los eventos ya guardados no se muestra.
    expect(otro.detalle).toBe("Ana confirmó el pedido.");
  });

  it("ordena cronológicamente y traduce las acciones conocidas", () => {
    const r = construirSeguimiento([
      evento({
        id: "b",
        accion: "PEDIDO_COMERCIAL_LISTO_PARA_ERP",
        createdAt: new Date("2026-12-02T10:00:00Z"),
      }),
      evento({
        id: "a",
        accion: "PEDIDO_COMERCIAL_CREADO",
        createdAt: new Date("2026-12-01T09:00:00Z"),
      }),
    ]);
    expect(r.map((e) => e.id)).toEqual(["a", "b"]);
    expect(r.map((e) => e.etiqueta)).toEqual(["Pedido creado", "Marcado listo para ERP"]);
  });

  it("extrae el estado anterior y el nuevo; un JSON ilegible o sin estado da null", () => {
    const [ok, roto, sin] = construirSeguimiento([
      evento({
        id: "1",
        datosAnteriores: JSON.stringify({ estado: "BORRADOR" }),
        datosNuevos: JSON.stringify({ estado: "CONFIRMADO" }),
        createdAt: new Date("2026-12-01T10:00:00Z"),
      }),
      evento({
        id: "2",
        datosAnteriores: "{no es json",
        createdAt: new Date("2026-12-01T11:00:00Z"),
      }),
      evento({
        id: "3",
        datosNuevos: JSON.stringify({ proformaEstado: "PEDIDO_CREADO" }),
        createdAt: new Date("2026-12-01T12:00:00Z"),
      }),
    ]);
    expect(ok).toMatchObject({ estadoAnterior: "BORRADOR", estadoNuevo: "CONFIRMADO" });
    expect(roto).toMatchObject({ estadoAnterior: null, estadoNuevo: null });
    expect(sin).toMatchObject({ estadoAnterior: null, estadoNuevo: null });
  });

  it("una acción desconocida se muestra tal cual; sin actor figura como Sistema", () => {
    const [e] = construirSeguimiento([evento({ accion: "OTRA_COSA", usuario: null })]);
    expect(e.etiqueta).toBe("OTRA_COSA");
    expect(e.actor).toBe("Sistema");
  });

  it("no incluye el evento de borrado definitivo", () => {
    expect(construirSeguimiento([evento({ accion: "PEDIDO_COMERCIAL_ELIMINADO" })])).toEqual([]);
  });
});

const hechos = (over: Partial<HechosSiesaPedido> = {}): HechosSiesaPedido => ({
  creadoEl: new Date("2026-12-04T14:09:28Z"),
  aprobadoEl: new Date("2026-12-04T14:09:52Z"),
  aprobadoPor: "cartera",
  cantidadPedida: 150,
  cantidadComprometida: 150,
  motivosRetencion: [],
  retenidoPor: null,
  retenidoEl: null,
  remisiones: [],
  ...over,
});

describe("construirEventosSiesa", () => {
  it("la hora de Siesa (local, etiquetada UTC) se corrige a UTC-5", () => {
    expect(instanteDesdeSiesa(new Date("2026-12-04T14:19:00Z")).toISOString()).toBe(
      "2026-12-04T19:19:00.000Z",
    );
  });

  it("aprobado + comprometido: 'Cantidad comprometida' con lo comprometido sobre lo pedido", () => {
    const r = construirEventosSiesa(hechos({ cantidadComprometida: 100 }));
    expect(r.map((e) => e.etiqueta)).toEqual(["Aprobado en Siesa", "Cantidad comprometida"]);
    expect(r[1].detalle).toBe("100 de 150 comprometidas en inventario.");
    expect(r.every((e) => e.origen === "siesa")).toBe(true);
  });

  it("sin cantidad comprometida (ya remisionada o sin inventario) no inventa el compromiso", () => {
    const r = construirEventosSiesa(hechos({ cantidadComprometida: 0 }));
    expect(r.map((e) => e.etiqueta)).toEqual(["Aprobado en Siesa"]);
  });

  it("sin aprobación no hay eventos de aprobación ni compromiso", () => {
    expect(construirEventosSiesa(hechos({ aprobadoEl: null }))).toEqual([]);
  });

  it("retención activa: motivo, quién y cuándo; sin motivos no hay evento", () => {
    const con = construirEventosSiesa(
      hechos({
        aprobadoEl: null,
        motivosRetencion: ["Cupo", "Mora"],
        retenidoPor: "cartera",
        retenidoEl: new Date("2026-12-04T10:00:00Z"),
      }),
    );
    expect(con).toHaveLength(1);
    expect(con[0]).toMatchObject({
      etiqueta: "Retenido en Siesa",
      detalle: "Motivo: Cupo, Mora.",
      actor: "cartera",
    });
    expect(construirEventosSiesa(hechos({ aprobadoEl: null, retenidoEl: new Date() }))).toEqual([]);
  });

  it("remisiones parciales: acumulado por remisión; una factura por documento con sus remisiones", () => {
    const r = construirEventosSiesa(
      hechos({
        cantidadComprometida: 0,
        remisiones: [
          {
            rowId: 1,
            numero: "REM 10",
            fecha: new Date("2026-12-04T15:00:00Z"),
            actor: "bodega",
            cantidad: 100,
            facturaRowId: 9,
            facturaNumero: "FVE 5",
            facturaFecha: new Date("2026-12-04T16:00:00Z"),
            facturaActor: "factu",
          },
          {
            rowId: 2,
            numero: "REM 11",
            fecha: new Date("2026-12-04T15:30:00Z"),
            actor: null,
            cantidad: 50,
            facturaRowId: 9,
            facturaNumero: "FVE 5",
            facturaFecha: new Date("2026-12-04T16:00:00Z"),
            facturaActor: "factu",
          },
        ],
      }),
    );
    expect(r.map((e) => e.etiqueta)).toEqual([
      "Aprobado en Siesa",
      "Remisión REM 10",
      "Remisión REM 11",
      "Factura FVE 5",
    ]);
    expect(r[1].detalle).toBe("Se remisionaron 100 (acumulado 100 de 150).");
    expect(r[2]).toMatchObject({
      actor: "Siesa",
      detalle: "Se remisionaron 50 (acumulado 150 de 150).",
    });
    expect(r[3]).toMatchObject({
      actor: "factu",
      detalle: "Factura de las remisiones REM 10, REM 11.",
    });
  });

  it("remisión aún sin factura: solo el evento de remisión", () => {
    const r = construirEventosSiesa(
      hechos({
        remisiones: [
          {
            rowId: 1,
            numero: "REM 10",
            fecha: new Date("2026-12-04T15:00:00Z"),
            actor: null,
            cantidad: 150,
            facturaRowId: null,
            facturaNumero: null,
            facturaFecha: null,
            facturaActor: null,
          },
        ],
      }),
    );
    expect(r.some((e) => e.accion === "SIESA_FACTURA")).toBe(false);
  });
});

describe("unirSeguimiento", () => {
  it("mezcla RicoSoft y Siesa en orden cronológico", () => {
    const rico = construirSeguimiento([
      evento({ id: "r1", createdAt: new Date("2026-12-04T19:00:00Z") }),
      evento({ id: "r2", createdAt: new Date("2026-12-04T22:00:00Z") }),
    ]);
    const sies = construirEventosSiesa(hechos());
    const ids = unirSeguimiento(rico, sies).map((e) => e.id);
    // Aprobado en Siesa = 14:09 local = 19:09Z: entre r1 (19:00Z) y r2 (22:00Z).
    expect(ids).toEqual(["r1", "siesa-aprobado", "siesa-comprometido", "r2"]);
  });
});

const app = express();
app.use(express.json());
app.use("/api/comercial", comercialRoutes);

const usuario = (permisos: string[], tenantId = "tenant-A") =>
  JSON.stringify({ id: "u1", nombre: "Ana", tenantId, isSuperadmin: false, permisos });
const ID = "11111111-1111-4111-8111-111111111111";
const RUTA = `/api/comercial/pedidos/${ID}/seguimiento`;

describe("GET /comercial/pedidos/:id/seguimiento", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.pedidoComercial.findFirst.mockResolvedValue({ id: ID });
    db.auditoria.findMany.mockResolvedValue([
      {
        id: "e1",
        usuarioId: "u1",
        accion: "PEDIDO_COMERCIAL_CREADO",
        detalle: "Ana creó el pedido.",
        datosAnteriores: null,
        datosNuevos: null,
        createdAt: new Date("2026-12-01T10:00:00Z"),
      },
    ]);
    db.user.findMany.mockResolvedValue([{ id: "u1", nombre: "Ana", email: "ana@x.co" }]);
  });

  it("sin sesión -> 401", async () => {
    expect((await request(app).get(RUTA)).status).toBe(401);
  });

  it("sin pedidos_comerciales.ver -> 403 y no consulta nada", async () => {
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["proformas.ver"]));
    expect(res.status).toBe(403);
    expect(db.pedidoComercial.findFirst).not.toHaveBeenCalled();
  });

  it("con permiso devuelve los eventos con el actor resuelto", async () => {
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["pedidos_comerciales.ver"]));
    expect(res.status).toBe(200);
    expect(res.body.eventos).toHaveLength(1);
    expect(res.body.eventos[0]).toMatchObject({
      etiqueta: "Pedido creado",
      actor: "Ana",
    });
  });

  it("pedido del CRM: la ruta muestra 'Desde el CRM' a nombre del vendedor del pedido", async () => {
    db.pedidoComercial.findFirst.mockResolvedValue({ id: ID, vendedorNombre: "Vendedora CRM" });
    db.auditoria.findMany.mockResolvedValue([
      {
        id: "e1",
        usuarioId: "u1",
        accion: "PEDIDO_COMERCIAL_SIESA_CREADO",
        detalle: "Ana ingresó el pedido PC-001234 desde Siesa (56690, rowid 128091).",
        datosAnteriores: null,
        datosNuevos: null,
        createdAt: new Date("2026-12-01T10:00:00Z"),
      },
    ]);
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["pedidos_comerciales.ver"]));
    expect(res.body.eventos[0]).toMatchObject({
      etiqueta: "Pedido creado",
      detalle: "Desde el CRM",
      actor: "Vendedora CRM",
    });
  });

  it("el tenant sale de la sesión: valida el pedido y filtra los eventos por ese tenant", async () => {
    await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["pedidos_comerciales.ver"], "tenant-A"));
    expect(db.pedidoComercial.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: ID, tenantId: "tenant-A" } }),
    );
    expect(db.auditoria.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: "tenant-A", entidadTipo: "PedidoComercial", entidadId: ID },
      }),
    );
  });

  it("un pedido de otro tenant (no existe para el llamador) -> 404 sin consultar eventos", async () => {
    db.pedidoComercial.findFirst.mockResolvedValue(null);
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["pedidos_comerciales.ver"], "tenant-B"));
    expect(res.status).toBe(404);
    expect(db.auditoria.findMany).not.toHaveBeenCalled();
  });

  it("pedido vinculado: suma los eventos de Siesa usando la compañía del tenant de la sesión", async () => {
    db.pedidoComercial.findFirst.mockResolvedValue({
      id: ID,
      vendedorNombre: null,
      erpRowId: 128112,
    });
    siesa.cia.mockResolvedValue(1);
    siesa.hechos.mockResolvedValue(hechos());
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["pedidos_comerciales.ver"], "tenant-A"));
    expect(res.status).toBe(200);
    expect(siesa.cia).toHaveBeenCalledWith("tenant-A");
    expect(siesa.hechos).toHaveBeenCalledWith(1, 128112);
    expect(res.body.siesaDisponible).toBe(true);
    expect(res.body.eventos.map((e: { accion: string }) => e.accion)).toEqual(
      expect.arrayContaining(["PEDIDO_COMERCIAL_CREADO", "SIESA_APROBADO", "SIESA_COMPROMETIDO"]),
    );
  });

  it("pedido sin vínculo ERP: no consulta Siesa", async () => {
    db.pedidoComercial.findFirst.mockResolvedValue({
      id: ID,
      vendedorNombre: null,
      erpRowId: null,
    });
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["pedidos_comerciales.ver"]));
    expect(res.status).toBe(200);
    expect(siesa.hechos).not.toHaveBeenCalled();
    expect(res.body.siesaDisponible).toBe(true);
  });

  it("Siesa falla: responde 200 con los eventos de RicoSoft y siesaDisponible=false", async () => {
    db.pedidoComercial.findFirst.mockResolvedValue({ id: ID, vendedorNombre: null, erpRowId: 5 });
    siesa.cia.mockResolvedValue(1);
    siesa.hechos.mockRejectedValue(new Error("timeout"));
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["pedidos_comerciales.ver"]));
    expect(res.status).toBe(200);
    expect(res.body.siesaDisponible).toBe(false);
    expect(res.body.eventos).toHaveLength(1);
  });

  it("tenant sin compañía Siesa: no consulta y marca siesaDisponible=false", async () => {
    db.pedidoComercial.findFirst.mockResolvedValue({ id: ID, vendedorNombre: null, erpRowId: 5 });
    siesa.cia.mockResolvedValue(null);
    const res = await request(app)
      .get(RUTA)
      .set("x-test-user", usuario(["pedidos_comerciales.ver"]));
    expect(siesa.hechos).not.toHaveBeenCalled();
    expect(res.body.siesaDisponible).toBe(false);
  });

  it("un id que no es UUID -> 400", async () => {
    const res = await request(app)
      .get("/api/comercial/pedidos/no-es-uuid/seguimiento")
      .set("x-test-user", usuario(["pedidos_comerciales.ver"]));
    expect(res.status).toBe(400);
  });
});
