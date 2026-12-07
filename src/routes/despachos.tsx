import { createFileRoute, Outlet } from "@tanstack/react-router";

import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { requirePermisoGuard } from "@/lib/route-guards";

/**
 * Layout de Despachos: el listado vive en despachos.index.tsx y el detalle en
 * despachos.$id.tsx (hija de esta ruta, por eso renderiza el <Outlet />).
 */
export const Route = createFileRoute("/despachos")({
  beforeLoad: requirePermisoGuard(PERMISOS_SISTEMA.DESPACHOS_VER),
  component: Outlet,
});
