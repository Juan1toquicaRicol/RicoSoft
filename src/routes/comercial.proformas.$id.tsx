import { createFileRoute } from "@tanstack/react-router";

import { ProformaDocumento } from "@/components/proforma-documento";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { requirePermisoGuard } from "@/lib/route-guards";

export const Route = createFileRoute("/comercial/proformas/$id")({
  // Pedido desde el que se abrió la proforma: Volver regresa a ese pedido.
  validateSearch: (search: Record<string, unknown>): { desdePedido?: string } => ({
    desdePedido: typeof search.desdePedido === "string" ? search.desdePedido : undefined,
  }),
  // Antes esta ruta no tenía guard de frontend: se apoyaba enteramente en
  // que el backend rechazara el fetch. Se agrega el mismo patrón que
  // cotizaciones/$id y pedidos/$id para bloquear también la navegación
  // directa por URL antes de intentar cargar datos.
  beforeLoad: requirePermisoGuard(PERMISOS_SISTEMA.PROFORMAS_VER),
  head: () => ({
    meta: [{ title: "Proforma | RicoSoft" }],
  }),
  component: ProformaImpresion,
});

function ProformaImpresion() {
  const { id } = Route.useParams();
  const { desdePedido } = Route.useSearch();
  return <ProformaDocumento id={id} desdePedido={desdePedido} />;
}
