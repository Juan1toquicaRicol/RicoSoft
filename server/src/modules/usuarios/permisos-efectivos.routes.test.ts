import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

const permisosSesion = vi.hoisted(() => ({ lista: ["usuarios.ver"] as string[] }));
const db = vi.hoisted(() => ({
  user: { findFirst: vi.fn(), findMany: vi.fn() },
  membresia: { findFirst: vi.fn() },
  rol: { findMany: vi.fn() },
}));

vi.mock("../../config/prisma", () => ({ prisma: db }));
vi.mock("../../middleware/auth.middleware", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../middleware/auth.middleware")>();
  return {
    ...original,
    authenticateJWT: (
      req: express.Request & { user?: unknown },
      _res: express.Response,
      next: express.NextFunction,
    ) => {
      req.user = {
        id: "admin",
        nombre: "Admin",
        tenantId: "tenant-sesion",
        isSuperadmin: false,
        activo: true,
        permisos: permisosSesion.lista,
      };
      next();
    },
  };
});

import usuariosRoutes from "./usuarios.routes";
import rolesRoutes from "../roles/roles.routes";

const app = express();
app.use(express.json());
app.use("/api/usuarios", usuariosRoutes);
app.use("/api/roles", rolesRoutes);

const ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  permisosSesion.lista = ["usuarios.ver", "roles.ver"];
  vi.clearAllMocks();
});

describe("GET /usuarios/:id/permisos-efectivos", () => {
  it("exige usuarios.ver", async () => {
    permisosSesion.lista = [];
    const res = await request(app).get(`/api/usuarios/${ID}/permisos-efectivos`);
    expect(res.status).toBe(403);
    expect(db.user.findFirst).not.toHaveBeenCalled();
  });

  it("acota la búsqueda al tenant de la sesión; un usuario de otra empresa da 404", async () => {
    db.user.findFirst.mockResolvedValue(null);
    db.membresia.findFirst.mockResolvedValue(null);
    const res = await request(app).get(`/api/usuarios/${ID}/permisos-efectivos`);
    expect(res.status).toBe(404);
    expect(db.user.findFirst.mock.calls[0][0].where).toEqual({ id: ID, tenantId: "tenant-sesion" });
    expect(db.membresia.findFirst.mock.calls[0][0].where).toEqual({
      userId: ID,
      tenantId: "tenant-sesion",
    });
  });

  it("id que no es GUID -> 404 sin tocar la base", async () => {
    const res = await request(app).get("/api/usuarios/abc/permisos-efectivos");
    expect(res.status).toBe(404);
    expect(db.user.findFirst).not.toHaveBeenCalled();
  });

  it("devuelve el origen de cada permiso", async () => {
    db.user.findFirst.mockResolvedValue({
      activo: true,
      isSuperadmin: false,
      departamento: null,
      rolRel: { id: "r", nombre: "Analista", activo: true, permisos: '["usuarios.ver"]' },
      permisosDirectos: [{ permisoId: "auditoria.ver", concedido: true }],
    });
    const res = await request(app).get(`/api/usuarios/${ID}/permisos-efectivos`);
    expect(res.status).toBe(200);
    const por = Object.fromEntries(
      res.body.efectivos.map((e: { codigo: string; origen: string }) => [e.codigo, e.origen]),
    );
    expect(por["usuarios.ver"]).toBe("rol");
    expect(por["auditoria.ver"]).toBe("directo");
    expect(res.body.rol.nombre).toBe("Analista");
  });
});

describe("GET /usuarios/resumen-acceso", () => {
  it("exige usuarios.ver y filtra por el tenant de la sesión", async () => {
    permisosSesion.lista = [];
    expect((await request(app).get("/api/usuarios/resumen-acceso")).status).toBe(403);

    permisosSesion.lista = ["usuarios.ver"];
    db.user.findMany.mockResolvedValue([{ nombre: "Sin Rol" }]);
    const res = await request(app).get("/api/usuarios/resumen-acceso");
    expect(res.status).toBe(200);
    expect(res.body.sinRol).toEqual(["Sin Rol"]);
    for (const llamada of db.user.findMany.mock.calls) {
      expect(llamada[0].where.tenantId).toBe("tenant-sesion");
    }
  });
});

describe("GET /roles/incoherencias", () => {
  it("exige roles.ver y detecta GESTIONAR sin VER", async () => {
    permisosSesion.lista = [];
    expect((await request(app).get("/api/roles/incoherencias")).status).toBe(403);

    permisosSesion.lista = ["roles.ver"];
    db.rol.findMany.mockResolvedValue([
      { id: "a", nombre: "Incompleto", permisos: '["cotizaciones.gestionar"]' },
      { id: "b", nombre: "Completo", permisos: '["cotizaciones.gestionar","cotizaciones.ver"]' },
    ]);
    const res = await request(app).get("/api/roles/incoherencias");
    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      {
        id: "a",
        nombre: "Incompleto",
        faltantes: [{ permiso: "cotizaciones.gestionar", requiere: "cotizaciones.ver" }],
      },
    ]);
  });
});
