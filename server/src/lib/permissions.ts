import { prisma } from "../config/prisma";

// Catálogo de claves de permiso. Debe mantenerse en sincronía con
// PERMISOS_SISTEMA en src/lib/auth-permissions.ts (frontend).
export const PERMISOS_SISTEMA = {
  USUARIOS_VER: "usuarios.ver",
  USUARIOS_CREAR: "usuarios.crear",
  USUARIOS_EDITAR: "usuarios.editar",
  USUARIOS_DESACTIVAR: "usuarios.desactivar",
  USUARIOS_CAMBIAR_ROL: "usuarios.cambiar_rol",
  USUARIOS_CAMBIAR_DEPARTAMENTO: "usuarios.cambiar_departamento",
  USUARIOS_ASIGNAR_PERMISOS: "usuarios.asignar_permisos",
  USUARIOS_RESET_PASSWORD: "usuarios.reset_password",
  USUARIOS_ELIMINAR: "usuarios.eliminar",
  ROLES_VER: "roles.ver",
  ROLES_CREAR: "roles.crear",
  ROLES_EDITAR: "roles.editar",
  ROLES_ELIMINAR: "roles.eliminar",
  ROLES_ASIGNAR_PERMISOS: "roles.asignar_permisos",
  PERMISOS_VER: "permisos.ver",
  PERMISOS_GESTIONAR: "permisos.gestionar",
  DEPARTAMENTOS_VER: "departamentos.ver",
  DEPARTAMENTOS_CREAR: "departamentos.crear",
  DEPARTAMENTOS_EDITAR: "departamentos.editar",
  DEPARTAMENTOS_ELIMINAR: "departamentos.eliminar",
  PERFILES_FUNCIONALES_VER: "perfiles_funcionales.ver",
  PERFILES_FUNCIONALES_CREAR: "perfiles_funcionales.crear",
  PERFILES_FUNCIONALES_EDITAR: "perfiles_funcionales.editar",
  PERFILES_FUNCIONALES_ELIMINAR: "perfiles_funcionales.eliminar",
  PERFILES_FUNCIONALES_ASIGNAR: "perfiles_funcionales.asignar",
  REGLAS_DESTINATARIOS_VER: "reglas_destinatarios.ver",
  REGLAS_DESTINATARIOS_CREAR: "reglas_destinatarios.crear",
  REGLAS_DESTINATARIOS_EDITAR: "reglas_destinatarios.editar",
  REGLAS_DESTINATARIOS_ELIMINAR: "reglas_destinatarios.eliminar",
  PROVEEDORES_VER: "proveedores.ver",
  PROVEEDORES_CREAR: "proveedores.crear",
  PROVEEDORES_EDITAR: "proveedores.editar",
  PROVEEDORES_ELIMINAR: "proveedores.eliminar",
  CONFIGURACION_VER: "configuracion.ver",
  CONFIGURACION_EDITAR: "configuracion.editar",
  CONFIGURACION_CATALOGOS: "configuracion.catalogos",
  CONFIGURACION_PLANTILLAS_NOTIFICACION: "configuracion.plantillas_notificacion",
  PUBLICACIONES_GESTIONAR: "publicaciones.gestionar",
  MODULOS_VER: "modulos.ver",
  MODULOS_GESTIONAR: "modulos.gestionar",
  AUDITORIA_VER: "auditoria.ver",
  AUDITORIA_EXPORTAR: "auditoria.exportar",
  FACTURAS_VER: "facturas.ver",
  FACTURAS_CREAR: "facturas.crear",
  FACTURAS_APROBAR: "facturas.aprobar",
  FACTURAS_RECHAZAR: "facturas.rechazar",
  FACTURAS_PAGAR: "facturas.pagar",
  FACTURAS_ELIMINAR: "facturas.eliminar",
  SOLICITUDES_VER: "solicitudes.ver",
  SOLICITUDES_CREAR: "solicitudes.crear",
  SOLICITUDES_APROBAR: "solicitudes.aprobar",
  SOLICITUDES_RECHAZAR: "solicitudes.rechazar",
  SOLICITUDES_COMPRAR: "solicitudes.comprar",
  SOLICITUDES_ELIMINAR: "solicitudes.eliminar",
  SERVICIOS_VER: "servicios.ver",
  SERVICIOS_CREAR: "servicios.crear",
  SERVICIOS_EDITAR: "servicios.editar",
  SERVICIOS_ELIMINAR: "servicios.eliminar",
  REGLAS_VER: "reglas.ver",
  REGLAS_CREAR: "reglas.crear",
  REGLAS_EDITAR: "reglas.editar",
  REGLAS_ELIMINAR: "reglas.eliminar",
  CREDITOS_VER: "creditos.ver",
  CREDITOS_GESTIONAR: "creditos.gestionar",
  CREDITOS_ELIMINAR: "creditos.eliminar",
  // Conciliación bancaria de cartera (copia de trabajo de la cartera de SIESA).
  // Exige además creditos.ver (ver la sección "creditos_conciliacion" en
  // catalogo-permisos.ts): sin ver no se puede operar.
  CREDITOS_CONCILIAR: "creditos.conciliar",
  EMPLEADOS_VER: "empleados.ver",
  EMPLEADOS_CREAR: "empleados.crear",
  EMPLEADOS_EDITAR_SALARIO: "empleados.editar_salario",
  EMPLEADOS_LIQUIDAR: "empleados.liquidar",
  EMPLEADOS_ELIMINAR: "empleados.eliminar",
  PERMISOS_LABORALES_VER: "permisos_laborales.ver",
  PERMISOS_LABORALES_CREAR: "permisos_laborales.crear",
  PERMISOS_LABORALES_APROBAR: "permisos_laborales.aprobar",
  FALTAS_VER: "faltas.ver",
  FALTAS_CREAR: "faltas.crear",
  ANALITICA_VER: "analitica.ver",
  PROYECCION_GESTIONAR: "proyeccion.gestionar",
  IMPORTACIONES_VER: "importaciones.ver",
  IMPORTACIONES_CREAR: "importaciones.crear",
  IMPORTACIONES_GESTIONAR_TRANSITO: "importaciones.gestionar_transito",
  IMPORTACIONES_RECIBIR: "importaciones.recibir",
  IMPORTACIONES_LIQUIDAR: "importaciones.liquidar",
  IMPORTACIONES_ELIMINAR: "importaciones.eliminar",
  IMPORTACIONES_REQUISITOS_VER: "importaciones.requisitos_ver",
  IMPORTACIONES_REQUISITOS_CREAR: "importaciones.requisitos_crear",
  IMPORTACIONES_REQUISITOS_EDITAR: "importaciones.requisitos_editar",
  IMPORTACIONES_REQUISITOS_ELIMINAR: "importaciones.requisitos_eliminar",
  IMPORTACIONES_CORREOS_VER: "importaciones.correos_ver",
  IMPORTACIONES_CORREOS_PROCESAR: "importaciones.correos_procesar",
  IMPORTACIONES_CORREOS_RESOLVER: "importaciones.correos_resolver",
  IMPORTACIONES_CORREOS_CONFIGURAR: "importaciones.correos_configurar",
  INTEGRACION_SIESA_VER: "integracion_siesa.ver",
  INTEGRACION_SIESA_SINCRONIZAR: "integracion_siesa.sincronizar",
  INVENTARIO_VER: "inventario.ver",
  INVENTARIO_CONFIGURAR: "inventario.configurar",
  TOMA_FISICA_VER: "toma_fisica.ver",
  TOMA_FISICA_GESTIONAR: "toma_fisica.gestionar",
  PLAN_PRODUCCION_VER: "plan_produccion.ver",
  PLAN_PRODUCCION_GESTIONAR: "plan_produccion.gestionar",
  GESTION_LIQUIDACION_VER: "gestion_liquidacion.ver",
  GESTION_LIQUIDACION_GESTIONAR: "gestion_liquidacion.gestionar",
  VENTAS_VER: "ventas.ver",
  // Modelo Módulo → Sección → VER / GESTIONAR / ESPECIALES.
  // VER  = acceso a la sección (menú, ruta y lectura).
  // GESTIONAR = operaciones ordinarias de escritura (crear, editar, enviar,
  //   anular, vincular ERP). Requiere VER — ver DEPENDENCIAS_PERMISO.
  // ESPECIAL (aprobar/confirmar) = autoridad de decisión sobre el flujo, NO
  //   incluida en GESTIONAR: permite un "aprobador puro" (ve y aprueba, no
  //   edita). También requiere VER, nunca GESTIONAR.
  // El verbo del sistema es "gestionar" (ya usado por créditos, despachos,
  //   toma física, plan de producción...); los códigos ".manipular" del
  //   piloto inicial quedan como alias legacy en PERMISOS_LEGACY.
  COTIZACIONES_VER: "cotizaciones.ver",
  COTIZACIONES_GESTIONAR: "cotizaciones.gestionar",
  COTIZACIONES_APROBAR: "cotizaciones.aprobar",
  PEDIDOS_COMERCIALES_VER: "pedidos_comerciales.ver",
  PEDIDOS_COMERCIALES_GESTIONAR: "pedidos_comerciales.gestionar",
  PEDIDOS_COMERCIALES_CONFIRMAR: "pedidos_comerciales.confirmar",
  // Proformas tenía TODO (leer y escribir) detrás del permiso genérico de la
  // pantalla Ventas ("ventas.ver") — se separa en su propia sección.
  // "ventas.ver" se conserva intacto para la pantalla Centro Comercial
  // (/ventas) y para Clientes (comercial.clientes).
  PROFORMAS_VER: "proformas.ver",
  PROFORMAS_GESTIONAR: "proformas.gestionar",
  /** Aceptar una proforma (ENVIADA -> ACEPTADA): decisión comercial separada de gestionarla. */
  PROFORMAS_ACEPTAR: "comercial.proformas.aceptar",
  DESPACHOS_VER: "despachos.ver",
  DESPACHOS_GESTIONAR: "despachos.gestionar",
  OBJETIVOS_VER: "objetivos.ver",
  OBJETIVOS_CREAR: "objetivos.crear",
  OBJETIVOS_EDITAR: "objetivos.editar",
  OBJETIVOS_ELIMINAR: "objetivos.eliminar",
  // Reservado: ninguna ruta lo exige hoy (ver permisos-huerfanos.test.ts).
  OBJETIVOS_ASIGNAR: "objetivos.asignar",
  BIOMETRICO_VER: "biometrico.ver",
  BIOMETRICO_SINCRONIZAR: "biometrico.sincronizar",
  BIOMETRICO_ASOCIAR: "biometrico.asociar",
  BIOMETRICO_CONFIGURAR: "biometrico.configurar",
  CARGOS_VER: "cargos.ver",
  CARGOS_GESTIONAR: "cargos.gestionar",
  EMPLEADOS_EDITAR: "empleados.editar",
  EMPLEADOS_DETALLES_VER: "empleados.detalles_ver",
  EMPLEADOS_DETALLES_EDITAR: "empleados.detalles_editar",
  EMPLEADOS_DOCUMENTOS_VER: "empleados.documentos_ver",
  EMPLEADOS_DOCUMENTOS_GESTIONAR: "empleados.documentos_gestionar",
  GESTION_INFORMACION_VER: "gestion_informacion.ver",
  GESTION_INFORMACION_GESTIONAR: "gestion_informacion.gestionar",
} as const;

export type PermisoKey = (typeof PERMISOS_SISTEMA)[keyof typeof PERMISOS_SISTEMA];

/**
 * Códigos retirados del catálogo que SIGUEN siendo válidos: si un rol o un
 * permiso directo todavía los tiene guardados, conceden el código nuevo al
 * que equivalen (ver expandirLegacy). Deliberadamente NO se borran de la
 * base ni de los roles: la compatibilidad se resuelve en lectura, así que
 * migrar un tenant nunca puede dejar a nadie sin acceso, y revertir este
 * cambio no requiere tocar datos.
 *
 * Se ocultan del catálogo asignable (ver permisos.service.ts) para que un
 * administrador no pueda seguir asignando códigos muertos ni vea duplicados
 * ("Cotizaciones Manipular" junto a "Cotizaciones Gestionar").
 */
export const PERMISOS_LEGACY: Record<string, string> = {
  // Piloto inicial de Comercial: se unifica el verbo en "gestionar".
  "cotizaciones.manipular": PERMISOS_SISTEMA.COTIZACIONES_GESTIONAR,
  "proformas.manipular": PERMISOS_SISTEMA.PROFORMAS_GESTIONAR,
  "pedidos_comerciales.manipular": PERMISOS_SISTEMA.PEDIDOS_COMERCIALES_GESTIONAR,
  // CRUD granular previo al modelo VER/GESTIONAR: ninguna ruta los exigía ya.
  "cotizaciones.crear": PERMISOS_SISTEMA.COTIZACIONES_GESTIONAR,
  "cotizaciones.editar": PERMISOS_SISTEMA.COTIZACIONES_GESTIONAR,
  "pedidos_comerciales.crear": PERMISOS_SISTEMA.PEDIDOS_COMERCIALES_GESTIONAR,
  "pedidos_comerciales.editar": PERMISOS_SISTEMA.PEDIDOS_COMERCIALES_GESTIONAR,
};

/** Agrega a un conjunto de permisos el código nuevo de cada alias legacy que
 * contenga, sin quitar el viejo (un rol guardado sigue siendo válido tal cual). */
function expandirLegacy(permisos: Set<string>): Set<string> {
  for (const [viejo, nuevo] of Object.entries(PERMISOS_LEGACY)) {
    if (permisos.has(viejo)) permisos.add(nuevo);
  }
  return permisos;
}

export function parseRolPermisos(permisos: string | null | undefined): string[] {
  if (!permisos) return [];
  try {
    const parsed = JSON.parse(permisos);
    return Array.isArray(parsed) ? parsed.filter((p) => typeof p === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Guard anti-escalación de privilegios: nadie puede otorgar (al crear un
 * usuario o reasignarle el rol) un permiso que él mismo no posee — un
 * superadmin, o alguien con "todos" los permisos vía isSuperadmin, siempre
 * puede. Sin este chequeo, un actor con un permiso puntual y aislado como
 * "usuarios.crear" (pensado para altas de personal, ej. RR.HH.) podía crear
 * una cuenta y asignarle de una vez el rol más privilegiado del tenant.
 * Devuelve el primer permiso "de más" encontrado, o null si el rol es un
 * subconjunto válido de lo que el actor ya tiene.
 */
export function primerPermisoQueExcedeAlActor(
  actor: { isSuperadmin: boolean; permisos: string[] },
  permisosDelRol: string[],
): string | null {
  if (actor.isSuperadmin) return null;
  const propios = new Set(actor.permisos);
  return permisosDelRol.find((p) => !propios.has(p)) ?? null;
}

export interface SessionUser {
  id: string;
  tenantId: string;
  /** Nombre de la empresa (tenant) activa en esta sesión — para mostrar
   * "Estás en: X" en el menú principal, ver switchTenantService. */
  tenantNombre: string;
  nombre: string;
  /** null en cuentas antiguas aún sin completar (ver lib/nombre-persona.ts). */
  nombres: string | null;
  apellidos: string | null;
  email: string;
  telefono: string | null;
  rol: string | null;
  isSuperadmin: boolean;
  activo: boolean;
  permisos: string[];
}

interface UsuarioConPermisosCrudos {
  isSuperadmin: boolean;
  activo: boolean;
  departamento: { esSistemas: boolean } | null;
  rolRel: { permisos: string; activo: boolean } | null;
  permisosDirectos: { permisoId: string; concedido: boolean }[];
}

export interface TenantAccesible {
  id: string;
  nombre: string;
  subdomain: string;
}

/**
 * Calcula el conjunto de permisos efectivos de un usuario: rol heredado +
 * permisos directos (que pueden agregar o revocar sobre lo que da el rol).
 * Solo `isSuperadmin` da acceso total. Un usuario inactivo nunca tiene
 * permisos, sin importar rol o permisos directos.
 *
 * `departamento.esSistemas` YA NO concede permisos: era una segunda vía de
 * acceso total, paralela a isSuperadmin, que no se reflejaba en la pantalla
 * de Roles y por tanto era invisible para quien administra permisos. La
 * bandera se conserva en Departamento (con sus guards de superadmin y su
 * etiqueta en Configuración) como marca organizativa, no como autorización.
 * Compartida por loadSessionUser (un usuario) y listarUsuariosConPermiso
 * (en bloque, para saber a quién notificar), para no calcular esto dos veces.
 */
export function calcularPermisosEfectivos(user: UsuarioConPermisosCrudos): Set<string> {
  const permisos = new Set<string>();
  if (!user.activo) return permisos;

  if (user.isSuperadmin) {
    Object.values(PERMISOS_SISTEMA).forEach((p) => permisos.add(p));
  } else {
    // Un rol desactivado no debe seguir concediendo permisos a quienes lo
    // tengan asignado — desactivarlo era, hasta ahora, un no-op silencioso.
    if (user.rolRel && user.rolRel.activo) {
      parseRolPermisos(user.rolRel.permisos).forEach((p) => permisos.add(p));
    }
    for (const directo of user.permisosDirectos) {
      if (directo.concedido) permisos.add(directo.permisoId);
      else permisos.delete(directo.permisoId);
    }
  }
  return expandirLegacy(permisos);
}

/**
 * Variante de calcularPermisosEfectivos para una Membresia (acceso a un
 * tenant adicional al "hogar" del usuario). A diferencia del tenant hogar,
 * una membresía NO tiene permisos directos propios (PermisoUsuario está
 * ligado al usuario, no a la membresía) — sus permisos vienen solo de su rol
 * o de isSuperadmin dentro de ese tenant.
 */
export function calcularPermisosEfectivosMembresia(membresia: {
  activo: boolean;
  isSuperadmin: boolean;
  departamento: { esSistemas: boolean } | null;
  rolRel: { permisos: string; activo: boolean } | null;
}): Set<string> {
  const permisos = new Set<string>();
  if (!membresia.activo) return permisos;

  if (membresia.isSuperadmin) {
    Object.values(PERMISOS_SISTEMA).forEach((p) => permisos.add(p));
  } else if (membresia.rolRel && membresia.rolRel.activo) {
    parseRolPermisos(membresia.rolRel.permisos).forEach((p) => permisos.add(p));
  }
  return expandirLegacy(permisos);
}

/**
 * Carga el usuario y calcula sus permisos efectivos directamente desde la
 * base de datos (rol heredado + permisos directos, con revocación explícita).
 * Se recalcula en cada request para reflejar de inmediato desactivaciones,
 * cambios de rol o revocaciones de permisos.
 *
 * Si se pasa `tenantId` y es distinto al tenant "hogar" del usuario
 * (user.tenantId), se resuelve la sesión a través de su Membresia en ese
 * tenant en vez de los datos del usuario — así una persona con acceso a
 * varias empresas del grupo tiene rol/permisos independientes en cada una.
 */
export async function loadSessionUser(
  userId: string,
  tenantId?: string,
): Promise<SessionUser | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      rolRel: true,
      permisosDirectos: true,
      departamento: true,
      tenant: { select: { activo: true, nombre: true } },
    },
  });

  if (!user) return null;

  if (tenantId && tenantId !== user.tenantId) {
    const membresia = await prisma.membresia.findUnique({
      where: { userId_tenantId: { userId, tenantId } },
      include: {
        rolRel: true,
        departamento: true,
        tenant: { select: { activo: true, nombre: true } },
      },
    });
    // Sin membresía, o la empresa a la que apunta el token está desactivada:
    // se trata como sesión inválida en ambos casos, aunque el JWT en sí
    // siga siendo válido (firma y expiración correctas).
    if (!membresia || !membresia.tenant.activo) return null;

    const permisos = calcularPermisosEfectivosMembresia(membresia);

    return {
      id: user.id,
      tenantId,
      tenantNombre: membresia.tenant.nombre,
      nombre: user.nombre,
      nombres: user.nombres,
      apellidos: user.apellidos,
      email: user.email,
      telefono: user.telefono,
      rol: membresia.rolRel?.nombre ?? null,
      isSuperadmin: membresia.isSuperadmin,
      activo: user.activo && membresia.activo,
      permisos: Array.from(permisos),
    };
  }

  // El tenant hogar también puede haber sido desactivado después de que se
  // emitió el JWT — se revalida en cada request, no solo al loguearse.
  if (!user.tenant.activo) return null;

  const permisos = calcularPermisosEfectivos(user);

  return {
    id: user.id,
    tenantId: user.tenantId,
    tenantNombre: user.tenant.nombre,
    nombre: user.nombre,
    nombres: user.nombres,
    apellidos: user.apellidos,
    email: user.email,
    telefono: user.telefono,
    rol: user.rolRel?.nombre ?? user.rol,
    isSuperadmin: user.isSuperadmin,
    activo: user.activo,
    permisos: Array.from(permisos),
  };
}

/**
 * Todos los tenants a los que un usuario puede entrar: su tenant "hogar"
 * (User.tenantId, siempre) más cualquier tenant donde tenga una Membresia
 * activa. Se usa en el login para decidir si hay que pedirle que elija con
 * cuál empresa entrar (más de un tenant accesible) o si se puede entrar
 * directo (uno solo).
 */
export async function listarTenantsAccesibles(userId: string): Promise<TenantAccesible[]> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { tenant: { select: { id: true, nombre: true, subdomain: true, activo: true } } },
  });
  if (!user) return [];

  const membresias = await prisma.membresia.findMany({
    where: { userId, activo: true },
    select: { tenant: { select: { id: true, nombre: true, subdomain: true, activo: true } } },
  });

  // Un tenant desactivado nunca es "accesible", ni como hogar ni por
  // membresía: no aparece para elegir en el login, y select-tenant lo
  // rechaza igual porque revalida contra esta misma función.
  const vistos = new Set<string>();
  const tenants: TenantAccesible[] = [];
  for (const t of [user.tenant, ...membresias.map((m) => m.tenant)]) {
    if (!t.activo || vistos.has(t.id)) continue;
    vistos.add(t.id);
    tenants.push({ id: t.id, nombre: t.nombre, subdomain: t.subdomain });
  }
  return tenants;
}

/**
 * Ids de todos los usuarios con acceso efectivo al tenant (nativos + vía
 * Membresia activa) que tienen un permiso concreto (por rol, por acceso
 * total de Sistemas/superadmin, o por permiso directo), usado para saber a
 * quién avisarle de un evento (p. ej. "nueva solicitud de compra pendiente
 * de aprobar"). H6: antes solo consideraba `User.tenantId` nativo, así que
 * alguien con acceso a este tenant solo por Membresia nunca era notificado
 * aunque tuviera el permiso ahí. Carga usuarios/membresías del tenant una
 * sola vez y calcula en memoria: en un ERP interno el volumen por tenant es
 * lo bastante chico para que esto sea más simple que replicar la lógica en SQL.
 */
export async function listarUsuariosConPermiso(
  tenantId: string,
  permiso: string,
): Promise<string[]> {
  const [nativos, membresias] = await Promise.all([
    prisma.user.findMany({
      where: { tenantId, activo: true },
      include: { rolRel: true, permisosDirectos: true, departamento: true },
    }),
    prisma.membresia.findMany({
      where: { tenantId, activo: true, user: { activo: true } },
      include: { rolRel: true, departamento: true },
    }),
  ]);

  const ids = new Set<string>();
  nativos.filter((u) => calcularPermisosEfectivos(u).has(permiso)).forEach((u) => ids.add(u.id));
  membresias
    .filter((m) => calcularPermisosEfectivosMembresia(m).has(permiso))
    .forEach((m) => ids.add(m.userId));
  return Array.from(ids);
}

/**
 * Usuarios ACTIVOS del tenant cuyo permiso efectivo cubre AL MENOS UNO de los
 * `conjuntos` (cada conjunto = todos sus permisos a la vez, p. ej. un permiso
 * de acción más sus prerrequisitos "ver"). Usa exactamente el mismo cálculo
 * que la sesión (rol heredado, permisos directos con revocación, rol inactivo,
 * isSuperadmin, membresías con su propio rol): sirve para elegir "quién puede
 * hacer X" (p. ej. responsable de una importación) sin reimplementar permisos.
 */
export async function listarUsuariosConAlgunConjuntoDePermisos(
  tenantId: string,
  conjuntos: string[][],
): Promise<{ id: string; nombre: string }[]> {
  const [nativos, membresias] = await Promise.all([
    prisma.user.findMany({
      where: { tenantId, activo: true },
      include: { rolRel: true, permisosDirectos: true, departamento: true },
    }),
    prisma.membresia.findMany({
      where: { tenantId, activo: true, user: { activo: true } },
      include: { rolRel: true, departamento: true, user: { select: { id: true, nombre: true } } },
    }),
  ]);
  const cubre = (permisos: Set<string>) => conjuntos.some((c) => c.every((p) => permisos.has(p)));

  const porId = new Map<string, string>();
  for (const u of nativos) {
    if (cubre(calcularPermisosEfectivos(u))) porId.set(u.id, u.nombre);
  }
  for (const m of membresias) {
    if (cubre(calcularPermisosEfectivosMembresia(m))) porId.set(m.user.id, m.user.nombre);
  }
  return Array.from(porId, ([id, nombre]) => ({ id, nombre })).sort((a, b) =>
    a.nombre.localeCompare(b.nombre, "es"),
  );
}

/**
 * Compara la versión de sesión (`tv`) que trae el JWT contra la almacenada en
 * la base de datos. Cambiar la contraseña incrementa `tokenVersion`, así que
 * cualquier token emitido antes deja de ser válido de inmediato, sin esperar
 * a que expire por tiempo (8h). Un `tv` ausente (tokens emitidos antes de
 * este cambio) también se rechaza, porque nunca coincide con un entero real.
 */
export async function verificarTokenVersion(userId: string, tv: unknown): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { tokenVersion: true },
  });
  return !!user && user.tokenVersion === tv;
}
