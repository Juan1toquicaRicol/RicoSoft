import { describe, it, expect } from "vitest";
import {
  AREAS_PERMISO,
  CATALOGO_MODULOS,
  areaDeModulo,
  listarPermisosResueltos,
} from "./catalogo-permisos";

describe("áreas (departamentos) del catálogo de permisos", () => {
  it("cada módulo pertenece a exactamente un área", () => {
    for (const m of CATALOGO_MODULOS) {
      const dueñas = AREAS_PERMISO.filter((a) => a.modulos.includes(m.clave));
      expect(
        dueñas.map((a) => a.clave),
        `módulo ${m.clave}`,
      ).toHaveLength(1);
    }
  });
  it("las áreas no referencian módulos inexistentes", () => {
    const claves = new Set(CATALOGO_MODULOS.map((m) => m.clave));
    for (const a of AREAS_PERMISO) for (const m of a.modulos) expect(claves.has(m)).toBe(true);
  });
  it("todo permiso resuelto trae su área", () => {
    for (const p of listarPermisosResueltos()) {
      expect(p.areaClave).toBe(areaDeModulo(p.moduloClave)!.clave);
    }
  });
});
