import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { PERMISOS_SISTEMA } from "./permissions";

/**
 * Un permiso del catálogo que ninguna ruta/controlador del backend exige es
 * decorativo: el administrador lo asigna creyendo que protege algo. Este test
 * obliga a que cada permiso nuevo tenga uso real, o a justificarlo aquí.
 */
const RESERVADOS_SIN_USO: Record<string, string> = {
  "objetivos.asignar":
    "Reservado: hoy no existe una función de 'asignar' objetivos (los vendedores se derivan de Siesa). No se elimina sin decisión del responsable; si se crea esa función, debe exigir este permiso y salir de esta lista.",
};

function archivos(dir: string, salida: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) archivos(p, salida);
    else if (/\.ts$/.test(e.name) && !/\.test\.ts$/.test(e.name)) salida.push(p);
  }
  return salida;
}

describe("permisos huérfanos", () => {
  const raiz = path.resolve(__dirname, "..");
  const texto = archivos(raiz)
    .filter((f) => !/\/lib\/(permissions|catalogo-permisos)\.ts$/.test(f.split(path.sep).join("/")))
    .map((f) => fs.readFileSync(f, "utf8"))
    .join("\n");

  const sinUso = Object.entries(PERMISOS_SISTEMA)
    .filter(([clave, codigo]) => {
      return (
        !texto.includes(`PERMISOS_SISTEMA.${clave}`) &&
        !texto.includes(`"${codigo}"`) &&
        !texto.includes(`'${codigo}'`)
      );
    })
    .map(([, codigo]) => codigo);

  it("todo permiso se exige en el backend, salvo los reservados justificados", () => {
    expect(sinUso.filter((c) => !(c in RESERVADOS_SIN_USO))).toEqual([]);
  });
  it("la lista de reservados no queda obsoleta", () => {
    expect(Object.keys(RESERVADOS_SIN_USO).filter((c) => !sinUso.includes(c))).toEqual([]);
  });
});
