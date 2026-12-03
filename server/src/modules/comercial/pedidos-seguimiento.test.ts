import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Seguimiento del pedido: la función pura que arma el historial y la ruta REAL
 * GET /comercial/pedidos/:id/seguimiento (requirePermission real; se sustituyen
 * solo la autenticación JWT, tenantPrisma y la base de datos).
 */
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
import { construirSeguimiento, type EventoAuditoriaPedido } from "./pedidos-seguimiento";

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

describe("construirSeguimiento", () => {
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

  it("un id que no es UUID -> 400", async () => {
    const res = await request(app)
      .get("/api/comercial/pedidos/no-es-uuid/seguimiento")
      .set("x-test-user", usuario(["pedidos_comerciales.ver"]));
    expect(res.status).toBe(400);
  });
});
