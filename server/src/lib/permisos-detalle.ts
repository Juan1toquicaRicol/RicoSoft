import {
  PERMISOS_LEGACY,
  calcularPermisosEfectivos,
  calcularPermisosEfectivosMembresia,
  parseRolPermisos,
} from "./permissions";
import { nombrePermiso, resolverPermiso } from "./catalogo-permisos";

/**
 * Detalle "¿qué puede hacer este usuario y por qué?": cada permiso efectivo
 * con su origen. Se apoya en las MISMAS funciones que la autorización real
 * (calcularPermisosEfectivos*), de modo que lo que se muestra no puede
 * divergir de lo que se aplica. Solo describe permisos del catálogo vigente
 * (los alias LEGACY no se listan).
 */
export type OrigenPermiso = "superadmin" | "rol" | "directo";

export interface PermisoEfectivoDetalle {
  codigo: string;
  nombre: string;
  moduloNombre: string;
  areaNombre: string;
  origen: OrigenPermiso;
}

export interface DetallePermisosUsuario {
  activo: boolean;
  isSuperadmin: boolean;
  rol: { id: string; nombre: string; activo: boolean } | null;
  efectivos: PermisoEfectivoDetalle[];
  /** Permisos que el rol da pero una revocación directa le quitó. */
  revocados: { codigo: string; nombre: string }[];
}

interface EntradaDetalle {
  activo: boolean;
  isSuperadmin: boolean;
  departamento: { esSistemas: boolean } | null;
  rolRel: { id: string; nombre: string; permisos: string; activo: boolean } | null;
  /** Una membresía no tiene permisos directos propios. */
  permisosDirectos?: { permisoId: string; concedido: boolean }[];
}

export function detallarPermisosUsuario(entrada: EntradaDetalle): DetallePermisosUsuario {
  const directos = entrada.permisosDirectos ?? [];
  const efectivos = entrada.permisosDirectos
    ? calcularPermisosEfectivos({ ...entrada, permisosDirectos: directos })
    : calcularPermisosEfectivosMembresia(entrada);

  const delRol = new Set(entrada.rolRel?.activo ? parseRolPermisos(entrada.rolRel.permisos) : []);
  const concedidos = new Set(directos.filter((d) => d.concedido).map((d) => d.permisoId));
  const revocadosSet = new Set(directos.filter((d) => !d.concedido).map((d) => d.permisoId));

  const lista: PermisoEfectivoDetalle[] = [];
  for (const codigo of efectivos) {
    if (codigo in PERMISOS_LEGACY) continue;
    const ubicacion = resolverPermiso(codigo);
    if (!ubicacion) continue;
    const origen: OrigenPermiso = entrada.isSuperadmin
      ? "superadmin"
      : delRol.has(codigo)
        ? "rol"
        : concedidos.has(codigo)
          ? "directo"
          : "rol";
    lista.push({
      codigo,
      nombre: nombrePermiso(codigo),
      moduloNombre: ubicacion.moduloNombre,
      areaNombre: ubicacion.areaNombre,
      origen,
    });
  }

  return {
    activo: entrada.activo,
    isSuperadmin: entrada.isSuperadmin,
    rol: entrada.rolRel
      ? { id: entrada.rolRel.id, nombre: entrada.rolRel.nombre, activo: entrada.rolRel.activo }
      : null,
    efectivos: lista,
    revocados: entrada.isSuperadmin
      ? []
      : Array.from(revocadosSet)
          .filter((c) => delRol.has(c))
          .map((codigo) => ({ codigo, nombre: nombrePermiso(codigo) })),
  };
}
