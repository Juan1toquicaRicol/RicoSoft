import { createFileRoute } from "@tanstack/react-router";
import { Banknote, Cloud, Landmark } from "lucide-react";
import { useState } from "react";

import { AppShell } from "@/components/app-shell";
import { InformeClienteCartera } from "@/components/creditos/informe-cliente-cartera";
import { PanelCarteraSiesa } from "@/components/creditos/panel-cartera-siesa";
import { PanelChequesPosfechados } from "@/components/creditos/panel-cheques-posfechados";
import { PanelConciliacion } from "@/components/creditos/conciliacion/panel-conciliacion";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PERMISOS_SISTEMA } from "@/lib/auth-permissions";
import { requirePermisoGuard } from "@/lib/route-guards";
import { hasPermission } from "@/lib/session";
import { useSession } from "@/lib/session-context";

const PESTANA =
  "h-9 gap-2 px-4 text-xs font-semibold text-slate-600 data-[state=active]:bg-blue-800 data-[state=active]:text-white";

export const Route = createFileRoute("/creditos")({
  beforeLoad: requirePermisoGuard(PERMISOS_SISTEMA.CREDITOS_VER),
  // ?buscar=<NIT o nombre> abre la cartera ya filtrada (p. ej. desde el icono de retención).
  validateSearch: (search: Record<string, unknown>): { buscar?: string; cliente?: number } => ({
    buscar: typeof search.buscar === "string" && search.buscar.trim() ? search.buscar : undefined,
    cliente:
      typeof search.cliente === "number" && Number.isInteger(search.cliente)
        ? search.cliente
        : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Cartera | RicoSoft" },
      {
        name: "description",
        content:
          "Saldos y vencimientos de la cartera de clientes desde Siesa y conciliación bancaria.",
      },
      { property: "og:title", content: "Cartera | RicoSoft" },
      {
        property: "og:description",
        content: "Cartera por cliente, vencida y por vencer, en un solo panel.",
      },
    ],
  }),
  component: Creditos,
});

function Creditos() {
  const [pestana, setPestana] = useState("cartera");
  const { buscar, cliente } = Route.useSearch();
  const { user } = useSession();
  const puedeGenerarPlanos = hasPermission(user, PERMISOS_SISTEMA.CREDITOS_CONCILIAR);

  // Llegando desde el icono de retención de un pedido: SOLO el informe de ese cliente.
  if (cliente != null) {
    return (
      <AppShell title="Cartera" description="Informe de cartera del cliente">
        <InformeClienteCartera clienteRowId={cliente} />
      </AppShell>
    );
  }

  return (
    <AppShell title="Cartera" description="Saldos y vencimientos de la cartera de clientes">
      <Tabs value={pestana} onValueChange={setPestana}>
        <TabsList className="flex h-auto w-fit max-w-full flex-wrap justify-start gap-1 bg-slate-100 p-1">
          <TabsTrigger value="cartera" className={PESTANA}>
            <Cloud className="h-4 w-4" aria-hidden="true" /> Cartera Siesa
          </TabsTrigger>
          <TabsTrigger value="conciliacion" className={PESTANA}>
            <Landmark className="h-4 w-4" aria-hidden="true" /> Conciliación bancaria
          </TabsTrigger>
          {puedeGenerarPlanos && (
            <TabsTrigger value="cheques" className={PESTANA}>
              <Banknote className="h-4 w-4" aria-hidden="true" /> Cheques posfechados
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="cartera" className="mt-4">
          <PanelCarteraSiesa busquedaInicial={buscar} />
        </TabsContent>

        <TabsContent value="conciliacion" className="mt-4">
          <PanelConciliacion />
        </TabsContent>

        {puedeGenerarPlanos && (
          <TabsContent value="cheques" className="mt-4">
            <PanelChequesPosfechados />
          </TabsContent>
        )}
      </Tabs>
    </AppShell>
  );
}
