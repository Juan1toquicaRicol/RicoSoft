import { describe, it, expect, vi } from "vitest";

vi.mock("../../config/prisma", () => ({ prisma: {} }));
vi.mock("../integraciones-siesa/siesa-ventas.service", () => ({}));

import { actualizarObjetivo } from "./objetivos.controller";

function res() {
  const r: {
    statusCode: number;
    body: unknown;
    status: (c: number) => typeof r;
    json: (b: unknown) => typeof r;
  } = {
    statusCode: 200,
    body: undefined,
    status(c) {
      r.statusCode = c;
      return r;
    },
    json(b) {
      r.body = b;
      return r;
    },
  };
  return r;
}

const existente = (estado: string) => ({
  id: "o1",
  tenantId: "t1",
  nivel: "EMPRESA",
  vendedorSiesaRowId: null,
  estado,
  metaValor: 1000,
  metaVolumenKg: null,
  fechaInicio: new Date("2026-05-01T00:00:00Z"),
  fechaFin: new Date("2026-05-31T00:00:00Z"),
});

describe("actualizarObjetivo: reactivar un CANCELADO", () => {
  it("valida el traslape aunque el PATCH no traiga fechas -> 409", async () => {
    const tenantPrisma = {
      objetivo: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(existente("CANCELADO")) // el objetivo
          .mockResolvedValueOnce({ id: "otro" }), // traslape con otro activo
      },
    };
    const r = res();
    await actualizarObjetivo(
      {
        user: { tenantId: "t1", id: "u1", nombre: "Ana" },
        params: { id: "o1" },
        body: { estado: "ACTIVO" },
        tenantPrisma,
      } as never,
      r as never,
    );
    expect(r.statusCode).toBe(409);
    expect(tenantPrisma.objetivo.findFirst).toHaveBeenCalledTimes(2);
  });

  it("fechas inválidas -> 400 (antes: 500 de Prisma)", async () => {
    const tenantPrisma = {
      objetivo: { findFirst: vi.fn().mockResolvedValue(existente("ACTIVO")) },
    };
    const r = res();
    await actualizarObjetivo(
      {
        user: { tenantId: "t1", id: "u1", nombre: "Ana" },
        params: { id: "o1" },
        body: { fechaInicio: "no-es-fecha" },
        tenantPrisma,
      } as never,
      r as never,
    );
    expect(r.statusCode).toBe(400);
  });
});

describe("actualizarObjetivo: validación numérica del PATCH", () => {
  async function patch(body: Record<string, unknown>) {
    const tenantPrisma = {
      objetivo: { findFirst: vi.fn().mockResolvedValue(existente("ACTIVO")) },
    };
    const r = res();
    await actualizarObjetivo(
      {
        user: { tenantId: "t1", id: "u1", nombre: "Ana" },
        params: { id: "o1" },
        body,
        tenantPrisma,
      } as never,
      r as never,
    );
    return r;
  }

  it("meta de valor negativa -> 400", async () => {
    expect((await patch({ metaValor: -5 })).statusCode).toBe(400);
  });
  it("meta de volumen NaN -> 400", async () => {
    expect((await patch({ metaVolumenKg: "abc" })).statusCode).toBe(400);
  });
  it("meta fuera de rango -> 400", async () => {
    expect((await patch({ metaValor: 1e20 })).statusCode).toBe(400);
  });
  it("vaciar la única meta del objetivo -> 400", async () => {
    expect((await patch({ metaValor: "" })).statusCode).toBe(400);
  });
  it("tipoMetaInventario demasiado largo -> 400", async () => {
    expect((await patch({ tipoMetaInventario: "x".repeat(21) })).statusCode).toBe(400);
  });
});
