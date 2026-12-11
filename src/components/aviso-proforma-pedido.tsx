import { FileCheck2, FileX2 } from "lucide-react";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * Icono que indica si un pedido ya tiene proforma. Mismo patrón que
 * AvisoRetencionPedido: al pasar el cursor (o enfocarlo) explica qué significa.
 */
export function AvisoProformaPedido({ proformaNumero }: { proformaNumero: string | null }) {
  const tiene = !!proformaNumero;
  const etiqueta = tiene ? `Tiene proforma ${proformaNumero}` : "Sin proforma";

  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            aria-label={etiqueta}
            className="inline-flex shrink-0 items-center rounded-sm p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
          >
            {tiene ? (
              <FileCheck2 className="h-4 w-4 text-estado-success-fg" aria-hidden="true" />
            ) : (
              <FileX2 className="h-4 w-4 text-slate-500" aria-hidden="true" />
            )}
          </span>
        </TooltipTrigger>
        <TooltipContent
          side="top"
          className="max-w-xs border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 shadow-md"
        >
          <p className="font-semibold text-slate-900">{etiqueta}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
