import {
  ShieldCheck,
  Users,
  Key,
  Building2,
  Award,
  Bell,
  LayoutGrid,
  Truck,
  Cloud,
  ListChecks,
  SlidersHorizontal,
  Tags,
  Megaphone,
  History,
  Activity,
  ClipboardCheck,
  type LucideIcon,
} from "lucide-react";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { accesoConfigNegocio } from "@/lib/config-negocio-permisos";

/**
 * ÚNICA definición de las secciones de Configuración. La usan el layout
 * (configuracion.tsx: navegación, buscador y guard por sub-ruta) y el
 * redirector (configuracion.index.tsx), de modo que ruta, permiso y grupo no
 * puedan divergir. Los permisos son los mismos que exigían las pestañas
 * anteriores; solo se agruparon.
 */
export type GrupoConfiguracion = "acceso" | "datos" | "negocio" | "control" | "comunicacion";

export const GRUPOS_CONFIGURACION: { clave: GrupoConfiguracion; nombre: string }[] = [
  { clave: "acceso", nombre: "Acceso" },
  { clave: "datos", nombre: "Datos maestros" },
  { clave: "negocio", nombre: "Negocio" },
  { clave: "control", nombre: "Integraciones y control" },
  { clave: "comunicacion", nombre: "Comunicación" },
];

export type TienePermiso = (permiso: string) => boolean;

export interface SeccionConfiguracion {
  to: string;
  label: string;
  icon: LucideIcon;
  grupo: GrupoConfiguracion;
  /** Palabras extra para el buscador. */
  palabras?: string;
  acceso: (tiene: TienePermiso) => boolean;
}

const P = PERMISOS_SISTEMA;

export const SECCIONES_CONFIGURACION: SeccionConfiguracion[] = [
  {
    to: "/configuracion/resumen",
    label: "Resumen",
    icon: ClipboardCheck,
    grupo: "acceso",
    palabras: "alertas estado salud",
    acceso: (t) => t(P.ROLES_VER) || t(P.DEPARTAMENTOS_VER) || t(P.USUARIOS_VER),
  },
  {
    to: "/configuracion/usuarios",
    label: "Usuarios",
    icon: Users,
    grupo: "acceso",
    acceso: (t) => t(P.USUARIOS_VER),
  },
  {
    to: "/configuracion/roles",
    label: "Roles",
    icon: ShieldCheck,
    grupo: "acceso",
    palabras: "permisos matriz",
    acceso: (t) => t(P.ROLES_VER),
  },
  {
    to: "/configuracion/permisos",
    label: "Permisos",
    icon: Key,
    grupo: "acceso",
    acceso: (t) => t(P.PERMISOS_VER),
  },
  {
    to: "/configuracion/departamentos",
    label: "Departamentos",
    icon: Building2,
    grupo: "acceso",
    palabras: "areas",
    acceso: (t) => t(P.DEPARTAMENTOS_VER),
  },
  {
    to: "/configuracion/perfiles-funcionales",
    label: "Perfiles Funcionales",
    icon: Award,
    grupo: "acceso",
    acceso: (t) => t(P.PERFILES_FUNCIONALES_VER),
  },
  {
    to: "/configuracion/proveedores",
    label: "Proveedores",
    icon: Truck,
    grupo: "datos",
    acceso: (t) => t(P.PROVEEDORES_VER),
  },
  {
    to: "/configuracion/catalogos",
    label: "Catálogos",
    icon: ListChecks,
    grupo: "datos",
    palabras: "tipos valores",
    acceso: (t) => t(P.CONFIGURACION_CATALOGOS),
  },
  {
    to: "/configuracion/clasificacion-items",
    label: "Clasificación de Items",
    icon: Tags,
    grupo: "datos",
    palabras: "inventario categorias",
    acceso: (t) => t(P.CONFIGURACION_VER),
  },
  {
    to: "/configuracion/negocio",
    label: "Config. de negocio",
    icon: SlidersHorizontal,
    grupo: "negocio",
    palabras: "retenciones consecutivo umbrales",
    acceso: (t) => accesoConfigNegocio(t).puedeEntrar,
  },
  {
    to: "/configuracion/reglas-destinatarios",
    label: "Reglas de Destinatarios",
    icon: Bell,
    grupo: "negocio",
    palabras: "notificaciones correos",
    acceso: (t) => t(P.REGLAS_DESTINATARIOS_VER),
  },
  {
    to: "/configuracion/modulos",
    label: "Módulos",
    icon: LayoutGrid,
    grupo: "negocio",
    palabras: "menu",
    acceso: (t) => t(P.MODULOS_VER),
  },
  {
    to: "/configuracion/integraciones-siesa",
    label: "Integraciones",
    icon: Cloud,
    grupo: "control",
    palabras: "siesa erp",
    acceso: (t) => t(P.INTEGRACION_SIESA_VER),
  },
  {
    to: "/configuracion/monitoreo",
    label: "Monitoreo",
    icon: Activity,
    grupo: "control",
    palabras: "biometrico correos estado",
    acceso: (t) =>
      t(P.INTEGRACION_SIESA_VER) || t(P.BIOMETRICO_VER) || t(P.IMPORTACIONES_CORREOS_CONFIGURAR),
  },
  {
    to: "/configuracion/auditoria",
    label: "Auditoría",
    icon: History,
    grupo: "control",
    palabras: "bitacora historial",
    acceso: (t) => t(P.AUDITORIA_VER),
  },
  {
    to: "/configuracion/publicaciones",
    label: "Publicaciones",
    icon: Megaphone,
    grupo: "comunicacion",
    palabras: "home anuncios",
    acceso: (t) => t(P.PUBLICACIONES_GESTIONAR),
  },
];

/** Secciones que el usuario puede abrir, en el orden de los grupos. */
export function seccionesVisibles(tiene: TienePermiso): SeccionConfiguracion[] {
  return GRUPOS_CONFIGURACION.flatMap((g) =>
    SECCIONES_CONFIGURACION.filter((s) => s.grupo === g.clave && s.acceso(tiene)),
  );
}

/** Sin tildes y en minúscula, para comparar en el buscador. */
export function normalizarBusqueda(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function filtrarSecciones(
  secciones: SeccionConfiguracion[],
  consulta: string,
): SeccionConfiguracion[] {
  const q = normalizarBusqueda(consulta);
  if (!q) return secciones;
  return secciones.filter((s) => normalizarBusqueda(`${s.label} ${s.palabras ?? ""}`).includes(q));
}
