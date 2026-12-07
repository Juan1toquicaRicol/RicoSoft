/**
 * Rutas que NO exigen un permiso del catálogo, con su razón. Es la ÚNICA lista
 * de excepciones de la prueba de cobertura RBAC (rbac-cobertura-rutas.test.ts):
 * una ruta nueva que no esté aquí y no responda 403 a un usuario sin permisos
 * hace fallar el test. Mantenerla corta y justificada.
 */
export interface ExcepcionRbac {
  /** Prefijo de ruta (se compara contra la ruta completa registrada). */
  prefijo: string;
  /** Si se indica, solo aplica a ese método. */
  metodo?: string;
  /** Si se indica, la ruta debe coincidir exactamente (en vez de por prefijo). */
  exacta?: boolean;
  razon: string;
  coincide(metodo: string, ruta: string): boolean;
}

function excepcion(
  prefijo: string,
  razon: string,
  opciones: { metodo?: string; exacta?: boolean } = {},
): ExcepcionRbac {
  return {
    prefijo,
    razon,
    ...opciones,
    coincide(metodo, ruta) {
      if (opciones.metodo && opciones.metodo !== metodo) return false;
      return opciones.exacta ? ruta === prefijo : ruta.startsWith(prefijo);
    },
  };
}

export const EXCEPCIONES_RBAC: ExcepcionRbac[] = [
  // ── Autenticación y sesión ────────────────────────────────────────────────
  excepcion(
    "/api/auth/",
    "Autenticación: registro, login, MFA, recuperación de contraseña, selección de empresa y sesión. Son anteriores a tener permisos o operan sobre la propia sesión.",
  ),
  excepcion(
    "/api/modulos/menu",
    "Menú de la propia sesión: el controlador lo filtra por los permisos del usuario.",
    { metodo: "GET", exacta: true },
  ),

  // ── Autoservicio: el usuario actúa SOLO sobre su propia cuenta ────────────
  excepcion("/api/usuarios/me", "Editar el propio perfil.", { metodo: "PATCH", exacta: true }),
  excepcion("/api/usuarios/me/password", "Cambiar la propia contraseña (exige la actual).", {
    metodo: "PATCH",
    exacta: true,
  }),
  excepcion(
    "/api/notificaciones/",
    "Notificaciones PROPIAS (siempre acotadas por usuarioId y tenantId).",
    {},
  ),

  excepcion(
    "/api/bandeja",
    "Bandeja PROPIA: solo devuelve/modifica ítems asignados al usuario o a permisos que posee (acotados por tenantId).",
    {},
  ),

  // ── Datos de referencia del propio tenant (solo lectura) ──────────────────
  excepcion(
    "/api/departamentos/publico",
    "Formulario de registro: lista departamentos sin sesión (diseño aprobado).",
    { metodo: "GET", exacta: true },
  ),
  excepcion(
    "/api/departamentos/mi-empresa",
    "Departamentos (id + nombre) del tenant para el selector de Área en formularios operativos.",
    { metodo: "GET", exacta: true },
  ),
  excepcion(
    "/api/usuarios/por-departamento/",
    "Usuarios activos (id + nombre) de un departamento del tenant, para elegir responsable en formularios operativos.",
    { metodo: "GET" },
  ),
  excepcion(
    "/api/catalogos/",
    "Catálogos de referencia (valores y definición de tipos); escribir exige configuracion.catalogos.",
    { metodo: "GET" },
  ),
  excepcion(
    "/api/plantillas-notificacion/",
    "Lectura de plantillas de notificación (configuración de referencia); escribir exige configuracion.plantillas_notificacion.",
    { metodo: "GET", exacta: true },
  ),
  excepcion(
    "/api/publicaciones/",
    "Contenido del Home de la empresa; el controlador valida alcance y vigencia. Administrar exige publicaciones.gestionar.",
    { metodo: "GET", exacta: true },
  ),
  excepcion(
    "/api/publicaciones/:id/archivos/:archivoId",
    "Adjuntos del Home: el controlador valida alcance y vigencia.",
    { metodo: "GET", exacta: true },
  ),

  // ── La autorización depende de datos del request o de la fila ─────────────
  excepcion(
    "/api/facturas/:id/estado",
    "El permiso exigido depende del estado destino: el controlador lo valida por transición (403 si falta).",
    { metodo: "PATCH", exacta: true },
  ),
  excepcion(
    "/api/solicitudes-compra/:id/estado",
    "El permiso exigido depende del estado destino: el controlador lo valida por transición (403 si falta).",
    { metodo: "PATCH", exacta: true },
  ),
  excepcion(
    "/api/solicitudes-compra/:id/confirmar-recepcion",
    "Solo el SOLICITANTE de la fila puede confirmar: autorización por dueño de fila, no por permiso de catálogo.",
    { metodo: "POST", exacta: true },
  ),
];
