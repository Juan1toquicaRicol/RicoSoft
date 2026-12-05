import { describe, it, expect } from "vitest";
import {
  alertasRoles,
  alertasDepartamentos,
  alertasUsuarios,
  alertasIncoherencias,
} from "./configuracion-resumen";

const rol = (o: Partial<Parameters<typeof alertasRoles>[0][number]>) => ({
  id: "1",
  nombre: "R",
  esSistema: false,
  activo: true,
  permisos: ["a"],
  usuariosAsignados: 1,
  ...o,
});

describe("alertas de configuración", () => {
  it("sin problemas no hay alertas", () => {
    expect(alertasRoles([rol({})])).toEqual([]);
    expect(
      alertasDepartamentos([{ id: "1", nombre: "D", activo: true, usuariosAsignados: 2 }]),
    ).toEqual([]);
  });
  it("detecta roles sin permisos y sin usuarios; ignora de sistema e inactivos", () => {
    const a = alertasRoles([
      rol({ nombre: "Vacío", permisos: [], usuariosAsignados: 0 }),
      rol({ nombre: "Sistema", esSistema: true, permisos: [], usuariosAsignados: 0 }),
      rol({ nombre: "Inactivo", activo: false, permisos: [], usuariosAsignados: 0 }),
    ]);
    expect(a.map((x) => x.clave)).toEqual(["roles-sin-permisos", "roles-sin-usuarios"]);
    expect(a[0].detalle).toEqual(["Vacío"]);
  });
  it("detecta departamentos activos sin usuarios", () => {
    const a = alertasDepartamentos([
      { id: "1", nombre: "Vacío", activo: true, usuariosAsignados: 0 },
      { id: "2", nombre: "Off", activo: false, usuariosAsignados: 0 },
    ]);
    expect(a[0].detalle).toEqual(["Vacío"]);
  });
});

describe("alertas de usuarios e incoherencias", () => {
  it("usuarios sin rol / rol inactivo", () => {
    expect(alertasUsuarios({ sinRol: [], conRolInactivo: [] })).toEqual([]);
    const a = alertasUsuarios({ sinRol: ["Ana"], conRolInactivo: ["Luis"] });
    expect(a.map((x) => x.clave)).toEqual(["usuarios-sin-rol", "usuarios-rol-inactivo"]);
  });
  it("incoherencias de roles", () => {
    expect(alertasIncoherencias([])).toEqual([]);
    const a = alertasIncoherencias([
      { id: "1", nombre: "R", faltantes: [{ permiso: "a.gestionar", requiere: "a.ver" }] },
    ]);
    expect(a[0].detalle).toEqual(["R"]);
  });
});
