import { describe, it, expect } from "vitest";
import { detallarPermisosUsuario } from "./permisos-detalle";

const rol = (permisos: string[], activo = true) => ({
  id: "r1",
  nombre: "Rol",
  permisos: JSON.stringify(permisos),
  activo,
});
const base = { activo: true, isSuperadmin: false, departamento: null };

describe("detallarPermisosUsuario", () => {
  it("rol + directo concedido + revocación", () => {
    const d = detallarPermisosUsuario({
      ...base,
      rolRel: rol(["usuarios.ver", "roles.ver"]),
      permisosDirectos: [
        { permisoId: "auditoria.ver", concedido: true },
        { permisoId: "roles.ver", concedido: false },
      ],
    });
    const por = Object.fromEntries(d.efectivos.map((e) => [e.codigo, e.origen]));
    expect(por["usuarios.ver"]).toBe("rol");
    expect(por["auditoria.ver"]).toBe("directo");
    expect(por["roles.ver"]).toBeUndefined();
    expect(d.revocados.map((r) => r.codigo)).toEqual(["roles.ver"]);
  });
  it("rol inactivo no concede; usuario inactivo no tiene nada", () => {
    expect(
      detallarPermisosUsuario({
        ...base,
        rolRel: rol(["usuarios.ver"], false),
        permisosDirectos: [],
      }).efectivos,
    ).toEqual([]);
    expect(
      detallarPermisosUsuario({
        ...base,
        activo: false,
        rolRel: rol(["usuarios.ver"]),
        permisosDirectos: [],
      }).efectivos,
    ).toEqual([]);
  });
  it("superadmin: todo con origen superadmin", () => {
    const d = detallarPermisosUsuario({
      ...base,
      isSuperadmin: true,
      rolRel: null,
      permisosDirectos: [],
    });
    expect(d.efectivos.length).toBeGreaterThan(100);
    expect(new Set(d.efectivos.map((e) => e.origen))).toEqual(new Set(["superadmin"]));
  });
  it("membresía (sin permisosDirectos) usa solo el rol", () => {
    const d = detallarPermisosUsuario({ ...base, rolRel: rol(["usuarios.ver"]) });
    expect(d.efectivos.map((e) => e.codigo)).toContain("usuarios.ver");
  });
});
