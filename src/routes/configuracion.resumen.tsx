import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CheckCircle2, AlertTriangle } from "lucide-react";
import { fetchAuth, hasPermission } from "@/lib/session";
import { useSession } from "@/lib/session-context";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import {
  alertasDepartamentos,
  alertasIncoherencias,
  alertasRoles,
  alertasUsuarios,
  type AlertaConfiguracion,
} from "@/lib/configuracion-resumen";
import { BloqueCargando } from "@/components/ui/bloque-cargando";

export const Route = createFileRoute("/configuracion/resumen")({
  component: ResumenConfiguracion,
});

/**
 * Estado de la configuración de acceso. Reutiliza /roles y /departamentos (cada
 * lectura solo se hace si el usuario tiene su permiso VER); no hay endpoints
 * nuevos y todo queda acotado al tenant de la sesión.
 */
function ResumenConfiguracion() {
  const { user } = useSession();
  const verRoles = hasPermission(user, PERMISOS_SISTEMA.ROLES_VER);
  const verDeps = hasPermission(user, PERMISOS_SISTEMA.DEPARTAMENTOS_VER);
  const verUsuarios = hasPermission(user, PERMISOS_SISTEMA.USUARIOS_VER);
  const [alertas, setAlertas] = useState<AlertaConfiguracion[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        const [roles, deps, usuarios, incoherentes] = await Promise.all([
          verRoles ? fetchAuth("/roles") : Promise.resolve([]),
          verDeps ? fetchAuth("/departamentos") : Promise.resolve([]),
          verUsuarios
            ? fetchAuth("/usuarios/resumen-acceso")
            : Promise.resolve({ sinRol: [], conRolInactivo: [] }),
          verRoles ? fetchAuth("/roles/incoherencias") : Promise.resolve([]),
        ]);
        if (cancelado) return;
        setAlertas([
          ...alertasRoles(roles),
          ...alertasIncoherencias(incoherentes),
          ...alertasDepartamentos(deps),
          ...alertasUsuarios(usuarios),
        ]);
      } catch (e) {
        if (!cancelado) setError(e instanceof Error ? e.message : "No se pudo cargar el resumen.");
      } finally {
        if (!cancelado) setCargando(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [verRoles, verDeps, verUsuarios, user?.tenantId]);

  if (cargando) return <BloqueCargando etiqueta="Cargando resumen…" />;
  if (error) return <p className="text-sm text-estado-danger-fg">{error}</p>;
  if (alertas.length === 0) {
    return (
      <div className="flex items-center gap-2 text-sm text-slate-700">
        <CheckCircle2 className="h-4 w-4 text-estado-success-fg" /> La configuración de acceso no
        tiene alertas.
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {alertas.map((a) => (
        <Link
          key={a.clave}
          to={a.to}
          className="block rounded-md border border-estado-warning-border bg-estado-warning-bg p-3 hover:bg-amber-100"
        >
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <AlertTriangle className="h-4 w-4 text-estado-warning-fg" /> {a.mensaje}
          </p>
          <p className="mt-1 text-xs text-slate-600">{a.detalle.join(", ")}</p>
        </Link>
      ))}
    </div>
  );
}
