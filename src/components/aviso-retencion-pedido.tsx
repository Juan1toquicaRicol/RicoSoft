import { Link } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { formatearFechaDocumento } from "@/lib/fecha-local";
import { hasPermission } from "@/lib/session";
import { useSession } from "@/lib/session-context";

/**
 * Icono de retención de un pedido (cupo, mora, margen, bloqueo, anticipo). Al pasar el
 * cursor (o enfocarlo) muestra el motivo, quién la puso y cuándo, todo desde Siesa (solo
 * lectura). Al hacer clic abre la pantalla Cartera con el cliente ya buscado, para que
 * cartera y facturación verifiquen su estado de cuenta. Solo exige `creditos.ver` (el
 * mismo permiso de Cartera); sin él el icono sigue mostrando el motivo, pero no navega.
 */
export function AvisoRetencionPedido({
  motivos,
  retenidoPor,
  retenidoEl,
  clienteBusqueda,
  clienteRowId,
}: {
  motivos: string[];
  retenidoPor?: string | null;
  retenidoEl?: string | null;
  /** Ver terminoBusquedaCartera. */
  clienteBusqueda?: string | null;
  /** Cliente Siesa; Cartera lo usa para mostrar su cupo si no tiene saldo abierto. */
  clienteRowId?: number | null;
}) {
  const { user } = useSession();
  if (motivos.length === 0) return null;

  const puedeIrACartera = !!clienteBusqueda && hasPermission(user, PERMISOS_SISTEMA.CREDITOS_VER);

  const detalle = [
    retenidoPor ? `Por ${retenidoPor}` : null,
    retenidoEl ? `el ${formatearFechaDocumento(retenidoEl)}` : null,
  ]
    .filter(Boolean)
    .join(" ");

  const icono = <ShieldAlert className="h-4 w-4 text-estado-warning-fg" aria-hidden="true" />;
  const etiqueta = `Retenido por ${motivos.join(", ")}`;
  const claseBase =
    "inline-flex shrink-0 items-center rounded-sm bg-transparent p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-slate-400";

  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          {puedeIrACartera ? (
            <Link
              to="/creditos"
              search={{ buscar: clienteBusqueda, cliente: clienteRowId ?? undefined }}
              aria-label={`${etiqueta}. Ver cartera del cliente`}
              onClick={(e) => e.stopPropagation()}
              className={`${claseBase} hover:opacity-70`}
            >
              {icono}
            </Link>
          ) : (
            <span tabIndex={0} aria-label={etiqueta} className={claseBase}>
              {icono}
            </span>
          )}
        </TooltipTrigger>
        <TooltipContent
          side="top"
          className="max-w-xs border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 shadow-md"
        >
          <p className="font-semibold text-slate-900">{etiqueta}</p>
          {detalle && <p className="mt-0.5 text-slate-600">{detalle}</p>}
          {puedeIrACartera && (
            <p className="mt-1 text-xs text-slate-500">Clic para ver la cartera del cliente</p>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
