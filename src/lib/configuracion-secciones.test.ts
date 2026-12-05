import { describe, it, expect } from "vitest";
import {
  SECCIONES_CONFIGURACION,
  GRUPOS_CONFIGURACION,
  seccionesVisibles,
  filtrarSecciones,
} from "./configuracion-secciones";

describe("secciones de configuración", () => {
  it("rutas únicas y cada sección pertenece a un grupo declarado", () => {
    const rutas = SECCIONES_CONFIGURACION.map((s) => s.to);
    expect(new Set(rutas).size).toBe(rutas.length);
    const grupos = new Set(GRUPOS_CONFIGURACION.map((g) => g.clave));
    for (const s of SECCIONES_CONFIGURACION) expect(grupos.has(s.grupo)).toBe(true);
  });
  it("sin permisos no se ve ninguna sección; con todos, todas", () => {
    expect(seccionesVisibles(() => false)).toEqual([]);
    expect(seccionesVisibles(() => true)).toHaveLength(SECCIONES_CONFIGURACION.length);
  });
  it("solo muestra las secciones cuyo permiso se tiene", () => {
    const vis = seccionesVisibles((p) => p === "usuarios.ver");
    expect(vis.map((s) => s.label)).toEqual(["Resumen", "Usuarios"]);
  });
  it("el buscador ignora tildes y mayúsculas y usa palabras clave", () => {
    const todas = seccionesVisibles(() => true);
    expect(filtrarSecciones(todas, "AUDITORIA").map((s) => s.label)).toContain("Auditoría");
    expect(filtrarSecciones(todas, "retenciones").map((s) => s.label)).toEqual([
      "Config. de negocio",
    ]);
    expect(filtrarSecciones(todas, "")).toHaveLength(todas.length);
  });
});
