export interface RolResumen {
  id: string;
  nombre: string;
  esSistema: boolean;
  activo: boolean;
  permisos: string[];
  usuariosAsignados: number;
}
export interface DepartamentoResumen {
  id: string;
  nombre: string;
  activo: boolean;
  usuariosAsignados: number;
}
export interface AlertaConfiguracion {
  clave: string;
  mensaje: string;
  detalle: string[];
  to: string;
}

/** Alertas de salud de la configuración a partir de los listados ya existentes. */
export function alertasRoles(roles: RolResumen[]): AlertaConfiguracion[] {
  const alertas: AlertaConfiguracion[] = [];
  const editables = roles.filter((r) => r.activo && !r.esSistema);
  const sinPermisos = editables.filter((r) => r.permisos.length === 0).map((r) => r.nombre);
  if (sinPermisos.length)
    alertas.push({
      clave: "roles-sin-permisos",
      mensaje: `${sinPermisos.length} rol(es) activos sin ningún permiso`,
      detalle: sinPermisos,
      to: "/configuracion/roles",
    });
  const sinUsuarios = editables.filter((r) => r.usuariosAsignados === 0).map((r) => r.nombre);
  if (sinUsuarios.length)
    alertas.push({
      clave: "roles-sin-usuarios",
      mensaje: `${sinUsuarios.length} rol(es) activos sin usuarios asignados`,
      detalle: sinUsuarios,
      to: "/configuracion/roles",
    });
  return alertas;
}

export function alertasDepartamentos(deps: DepartamentoResumen[]): AlertaConfiguracion[] {
  const sinUsuarios = deps
    .filter((d) => d.activo && d.usuariosAsignados === 0)
    .map((d) => d.nombre);
  return sinUsuarios.length
    ? [
        {
          clave: "departamentos-sin-usuarios",
          mensaje: `${sinUsuarios.length} departamento(s) activos sin usuarios`,
          detalle: sinUsuarios,
          to: "/configuracion/departamentos",
        },
      ]
    : [];
}

export function alertasUsuarios(r: {
  sinRol: string[];
  conRolInactivo: string[];
}): AlertaConfiguracion[] {
  const alertas: AlertaConfiguracion[] = [];
  if (r.sinRol.length)
    alertas.push({
      clave: "usuarios-sin-rol",
      mensaje: `${r.sinRol.length} usuario(s) activos sin rol (no tienen ningún permiso)`,
      detalle: r.sinRol,
      to: "/configuracion/usuarios",
    });
  if (r.conRolInactivo.length)
    alertas.push({
      clave: "usuarios-rol-inactivo",
      mensaje: `${r.conRolInactivo.length} usuario(s) activos con un rol desactivado`,
      detalle: r.conRolInactivo,
      to: "/configuracion/usuarios",
    });
  return alertas;
}

export function alertasIncoherencias(
  roles: { id: string; nombre: string; faltantes: { permiso: string; requiere: string }[] }[],
): AlertaConfiguracion[] {
  return roles.length
    ? [
        {
          clave: "roles-incoherentes",
          mensaje: `${roles.length} rol(es) con permisos a los que les falta su prerrequisito (p. ej. Gestionar sin Ver)`,
          detalle: roles.map((r) => r.nombre),
          to: "/configuracion/roles",
        },
      ]
    : [];
}
