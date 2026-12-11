/**
 * Lógica pura de las listas de Gestión Humana (colaboradores, permisos y faltas):
 * filtro por empresa, búsqueda, vigencia, días de un permiso y resumen.
 */
import type { Empleado, FaltaStrike, Permiso } from "@/lib/data";

/** Tipos de permiso que ofrece el formulario (el backend acepta texto libre). */
export const TIPOS_PERMISO = [
  "Vacaciones",
  "Licencia Médica",
  "Cita Médica",
  "Calamidad Doméstica",
] as const;

export const GRAVEDADES_FALTA = [
  { valor: "Leve", etiqueta: "Leve (llamado de atención verbal)" },
  { valor: "Grave", etiqueta: "Grave (amonestación escrita)" },
  { valor: "Muy Grave", etiqueta: "Muy grave (suspensión / strike directo)" },
] as const;

/** "ALL" = todas las empresas del grupo. */
export function filtrarPorEmpresa<T extends { empresaId: string }>(
  lista: T[],
  empresaActiva: string,
): T[] {
  return empresaActiva === "ALL" ? lista : lista.filter((x) => x.empresaId === empresaActiva);
}

const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Busca por cédula, nombre, correo, cargo o departamento (sin distinguir mayúsculas ni tildes). */
export function buscarColaboradores(empleados: Empleado[], texto: string): Empleado[] {
  const t = normalizar(texto);
  if (!t) return empleados;
  return empleados.filter((e) =>
    [e.documento, `${e.nombres} ${e.apellidos}`, e.correo, e.cargo, e.area]
      .filter((v): v is string => !!v)
      .some((v) => normalizar(v).includes(t)),
  );
}

/** Busca por nombre del colaborador y por los textos propios del registro. */
export function buscarPorColaborador<T extends { nombreEmpleado: string }>(
  lista: T[],
  texto: string,
  otros: (x: T) => (string | undefined | null)[] = () => [],
): T[] {
  const t = normalizar(texto);
  if (!t) return lista;
  return lista.filter((x) =>
    [x.nombreEmpleado, ...otros(x)]
      .filter((v): v is string => !!v)
      .some((v) => normalizar(v).includes(t)),
  );
}

/** Colaboradores que pueden recibir permisos o faltas nuevos (los liquidados no: 409). */
export function colaboradoresVigentes(empleados: Empleado[]): Empleado[] {
  return empleados.filter((e) => e.estado !== "Liquidado");
}

/**
 * Días calendario entre dos fechas YYYY-MM-DD, ambos extremos incluidos.
 * 0 si alguna no es válida o el fin es anterior al inicio.
 */
export function diasEntreFechas(inicio: string, fin: string): number {
  const a = Date.parse(`${inicio}T00:00:00Z`);
  const b = Date.parse(`${fin}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return 0;
  return Math.round((b - a) / 86_400_000) + 1;
}

export interface ResumenGestionHumana {
  activos: number;
  liquidados: number;
  permisosPendientes: number;
  faltas: number;
}

export function resumenGestionHumana(
  empleados: Empleado[],
  permisos: Permiso[],
  faltas: FaltaStrike[],
): ResumenGestionHumana {
  const liquidados = empleados.filter((e) => e.estado === "Liquidado").length;
  return {
    activos: empleados.length - liquidados,
    liquidados,
    permisosPendientes: permisos.filter((p) => p.estado === "Pendiente").length,
    faltas: faltas.length,
  };
}
