import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useNotificaciones } from "./use-notificaciones";

const fetchAuth = vi.fn();
vi.mock("@/lib/session", () => ({ fetchAuth: (...args: unknown[]) => fetchAuth(...args) }));
vi.mock("@/lib/session-context", () => ({ useSession: () => ({ user: { tenantId: "t1" } }) }));

function montar(opciones?: { archivadas?: boolean }) {
  let hook!: ReturnType<typeof useNotificaciones>;
  function Sonda() {
    hook = useNotificaciones(opciones);
    return null;
  }
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <Sonda />
    </QueryClientProvider>,
  );
  return hook;
}

describe("useNotificaciones", () => {
  beforeEach(() => {
    fetchAuth.mockReset();
    fetchAuth.mockResolvedValue({ data: [], noLeidas: 0 });
  });

  it("no pide la lista solo por montarse", () => {
    montar();
    expect(fetchAuth).not.toHaveBeenCalledWith("/notificaciones?limite=20");
  });

  it("refrescarLista pide la lista la primera vez que se abre la campana", async () => {
    await montar().refrescarLista();
    expect(fetchAuth).toHaveBeenCalledWith("/notificaciones?limite=20");
  });

  it("refrescarLista pide las archivadas en esa vista", async () => {
    await montar({ archivadas: true }).refrescarLista();
    expect(fetchAuth).toHaveBeenCalledWith("/notificaciones?limite=20&archivadas=true");
  });
});
