import { describe, expect, it, vi } from "vitest";
import { contarPendientes, listarBandeja, tomarItem } from "./bandeja.controller";

function crearRes() {
  const res: any = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  res.send = vi.fn().mockReturnValue(res);
  return res;
}

function crearReq(extra: Record<string, unknown> = {}, inbox: Record<string, unknown> = {}) {
  return {
    user: { id: "u1", tenantId: "t1", permisos: ["facturas.aprobar"] },
    query: {},
    params: { id: "i1" },
    tenantPrisma: {
      inboxItem: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        ...inbox,
      },
    },
    ...extra,
  } as any;
}

describe("bandeja.controller", () => {
  it("lista solo ítems del tenant asignados al usuario o a sus permisos", async () => {
    const req = crearReq();
    await listarBandeja(req, crearRes());
    const where = req.tenantPrisma.inboxItem.findMany.mock.calls[0][0].where;
    const base = where.AND[0];
    expect(base.tenantId).toBe("t1");
    expect(base.OR).toEqual([
      { asignadoUsuarioId: "u1" },
      { asignadoPermiso: { in: ["facturas.aprobar"] } },
    ]);
  });

  it("rechaza una carpeta inválida con 400", async () => {
    const res = crearRes();
    await listarBandeja(crearReq({ query: { carpeta: "todas" } }), res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it("el contador excluye resueltos", async () => {
    const req = crearReq();
    const res = crearRes();
    await contarPendientes(req, res);
    const where = req.tenantPrisma.inboxItem.count.mock.calls[0][0].where;
    expect(where.AND[1]).toEqual({ status: { not: "RESUELTO" } });
    expect(res.json).toHaveBeenCalledWith({ pendientes: 0 });
  });

  it("tomar es atómico: valida visibilidad en el mismo update", async () => {
    const req = crearReq();
    const res = crearRes();
    await tomarItem(req, res);
    const where = req.tenantPrisma.inboxItem.updateMany.mock.calls[0][0].where;
    expect(where.AND[0]).toEqual({ id: "i1" });
    expect(where.AND[1].tenantId).toBe("t1");
    expect(where.AND[2]).toEqual({ status: "PENDIENTE" });
    expect(res.status).toHaveBeenCalledWith(204);
  });

  it("tomar devuelve 404 si el ítem es ajeno, inexistente o ya resuelto", async () => {
    const req = crearReq({}, { updateMany: vi.fn().mockResolvedValue({ count: 0 }) });
    const res = crearRes();
    await tomarItem(req, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });
});
