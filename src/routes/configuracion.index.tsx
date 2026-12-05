import { createFileRoute, redirect } from "@tanstack/react-router";
import { getCachedUser, hasPermission } from "@/lib/session";
import { seccionesVisibles } from "@/lib/configuracion-secciones";

// Entra directo a la primera sección que el usuario realmente puede ver (misma
// definición y orden que la navegación de /configuracion, ver
// lib/configuracion-secciones.ts), en vez de forzar siempre /perfil (que ya
// tiene su propio enlace en el sidebar y no es parte de esta sección).
//
// getCachedUser() es un no-op en SSR/hard-refresh (no hay localStorage en el
// servidor) — en ese caso cae a /perfil como antes; una vez el cliente
// hidrata, una navegación normal a /configuracion sí resuelve la sección
// correcta. Mismo caveat documentado en requirePermisoGuard (route-guards.ts).
export const Route = createFileRoute("/configuracion/")({
  beforeLoad: () => {
    const user = getCachedUser();
    const primera = seccionesVisibles((p) => hasPermission(user, p))[0];
    throw redirect({ to: primera?.to ?? "/perfil" });
  },
});
