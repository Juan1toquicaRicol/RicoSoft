import { useEffect } from "react";
import { createFileRoute, Outlet, Link, useLocation, useNavigate } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { useSession } from "@/lib/session-context";
import { hasPermission } from "@/lib/session";
import { SECCIONES_CONFIGURACION } from "@/lib/configuracion-secciones";

export const Route = createFileRoute("/configuracion")({
  head: () => ({
    meta: [
      { title: "Configuración y Administración | RicoSoft" },
      {
        name: "description",
        content: "Perfil, gestión de usuarios, roles y permisos de RicoSoft.",
      },
    ],
  }),
  component: Configuracion,
});

function Configuracion() {
  const { user, loading } = useSession();
  const pathname = useLocation({ select: (location) => location.pathname });
  const navigate = useNavigate();

  const tiene = (permiso: string) => hasPermission(user, permiso);

  // Enforcement real de permiso por sub-ruta, contra la sesión ya verificada
  // por el backend (useSession, no localStorage cacheado): el guard SSR de
  // `beforeLoad` (requirePermisoGuard) no puede proteger un hard-refresh
  // porque el servidor no tiene acceso al token guardado en localStorage.
  // Este efecto es lo que de verdad cierra ese hueco una vez el cliente
  // hidrata y resuelve /auth/me. No actúa mientras la sesión está cargando,
  // y deja el caso "no autenticado en absoluto" en manos de AppShell (que ya
  // redirige a /login) para no competir con esa redirección.
  useEffect(() => {
    if (loading || !user) return;
    const actual = SECCIONES_CONFIGURACION.find((s) => pathname.startsWith(s.to));
    if (actual && !actual.acceso(tiene)) {
      navigate({ to: "/" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, user, pathname]);

  return (
    <AppShell
      title="Configuración"
      description="Perfil, administración de usuarios y control de accesos"
    >
      <div className="min-w-0">
        <Outlet />
      </div>
    </AppShell>
  );
}
