import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { crearLimitadorPorUsuario, llaveLimitePorUsuario } from "./rate-limit-usuario";

function appConUsuario(limit: number) {
  const app = express();
  app.use((req, _res, next) => {
    const id = req.header("x-test-user");
    if (id) {
      (req as unknown as { user: { id: string; tenantId: string } }).user = {
        id,
        tenantId: req.header("x-test-tenant") ?? "t1",
      };
    }
    next();
  });
  app.use(crearLimitadorPorUsuario(limit));
  app.get("/x", (_req, res) => res.json({ ok: true }));
  return app;
}

describe("limitador por usuario", () => {
  it("responde 429 al pasar el tope, solo para ese usuario", async () => {
    const app = appConUsuario(2);
    await request(app).get("/x").set("x-test-user", "a").expect(200);
    await request(app).get("/x").set("x-test-user", "a").expect(200);
    const bloqueado = await request(app).get("/x").set("x-test-user", "a").expect(429);
    expect(bloqueado.body.message).toMatch(/Demasiadas consultas/);
    // Otro usuario de la misma IP no se ve afectado.
    await request(app).get("/x").set("x-test-user", "b").expect(200);
  });

  it("el mismo usuario en otra empresa tiene su propio contador", async () => {
    const app = appConUsuario(1);
    await request(app).get("/x").set("x-test-user", "a").set("x-test-tenant", "t1").expect(200);
    await request(app).get("/x").set("x-test-user", "a").set("x-test-tenant", "t1").expect(429);
    await request(app).get("/x").set("x-test-user", "a").set("x-test-tenant", "t2").expect(200);
  });

  it("la llave sale de la sesión; sin sesión cae a la IP", () => {
    expect(
      llaveLimitePorUsuario({ user: { id: "u1", tenantId: "t1" }, ip: "1.2.3.4" } as never),
    ).toBe("u:t1:u1");
    expect(llaveLimitePorUsuario({ user: undefined, ip: "1.2.3.4" } as never)).toMatch(/^ip:/);
  });
});
