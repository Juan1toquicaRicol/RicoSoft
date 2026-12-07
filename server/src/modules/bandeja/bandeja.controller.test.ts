import { describe, expect, it, vi } from "vitest";
import {
  archivarItem,
  contarPendientes,
  eliminarItem,
  listarBandeja,
  marcarItemLeido,
  tomarItem,
} from "./bandeja.controller";

function crearRes() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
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
        findFirst: vi.fn().mockResolvedValue({ id: "i1" }),
        ...inbox,
      },
      inboxItemUsuario: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
        update: vi.fn().mockResolvedValue({}),
      },
    },
    ...extra,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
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
    expect(where.AND[2]).toEqual({ status: { not: "RESUELTO" } });
    // Además excluye lo que el usuario archivó o eliminó.
    expect(JSON.stringify(where.AND[1])).toContain("eliminado");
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

  it("archivar crea el estado PERSONAL la primera vez, nunca toca el ítem compartido", async () => {
    const req = crearReq();
    const res = crearRes();
    await archivarItem(req, res);
    expect(req.tenantPrisma.inboxItem.updateMany).not.toHaveBeenCalled();
    expect(req.tenantPrisma.inboxItemUsuario.create).toHaveBeenCalledWith({
      data: { tenantId: "t1", usuarioId: "u1", itemId: "i1", archivado: true, leido: true },
    });
    expect(res.status).toHaveBeenCalledWith(204);
  });

  it("eliminar actualiza el estado existente (eliminado=true) sin borrar el ítem", async () => {
    const req = crearReq();
    req.tenantPrisma.inboxItemUsuario.findFirst.mockResolvedValue({ id: "e1" });
    await eliminarItem(req, crearRes());
    expect(req.tenantPrisma.inboxItemUsuario.update).toHaveBeenCalledWith({
      where: { id: "e1" },
      data: { eliminado: true, leido: true },
    });
    expect(req.tenantPrisma.inboxItemUsuario.create).not.toHaveBeenCalled();
  });

  it("ante una carrera (P2002) reintenta como actualización", async () => {
    const req = crearReq();
    const db = req.tenantPrisma.inboxItemUsuario;
    db.create.mockRejectedValueOnce({ code: "P2002" });
    db.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "e1" });
    const res = crearRes();
    await marcarItemLeido(req, res);
    expect(db.update).toHaveBeenCalledWith({ where: { id: "e1" }, data: { leido: true } });
    expect(res.status).toHaveBeenCalledWith(204);
  });

  it("estado personal sobre un ítem no visible (ajeno/otro tenant) da 404 y no escribe", async () => {
    const req = crearReq({}, { findFirst: vi.fn().mockResolvedValue(null) });
    const res = crearRes();
    await marcarItemLeido(req, res);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(req.tenantPrisma.inboxItemUsuario.create).not.toHaveBeenCalled();
    const where = req.tenantPrisma.inboxItem.findFirst.mock.calls[0][0].where;
    expect(where.AND[1].tenantId).toBe("t1");
  });

  it("la lista excluye lo archivado o eliminado por el usuario fuera de Archivadas", async () => {
    const req = crearReq({ query: { carpeta: "pendientes" } });
    await listarBandeja(req, crearRes());
    const carpeta = req.tenantPrisma.inboxItem.findMany.mock.calls[0][0].where.AND[1];
    expect(JSON.stringify(carpeta)).toContain('"eliminado":true');
    expect(JSON.stringify(carpeta)).toContain('"archivado":true');
  });
});
