import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { fetchAuth } from "@/lib/session";
import { useSession } from "@/lib/session-context";

export type CarpetaBandeja = "pendientes" | "en_proceso" | "resueltas" | "archivadas";

export interface ItemBandejaApi {
  id: string;
  tipo: string;
  categoria: string;
  titulo: string;
  descripcion: string | null;
  status: "PENDIENTE" | "EN_PROCESO" | "RESUELTO";
  prioridad: "CRITICA" | "ALTA" | "MEDIA" | "BAJA";
  enlace: string | null;
  createdAt: string;
  dueAt: string | null;
  /** Estado personal del usuario (no compartido). */
  leido: boolean;
}

interface RespuestaBandeja {
  data: ItemBandejaApi[];
  conteos: { pendientes: number; enProceso: number };
}

const POLL_INTERVAL_MS = 60_000;

/** Contador de trabajo abierto (pendiente + en proceso) para el menú. */
export function useContadorBandeja() {
  const { user } = useSession();
  const tenantId = user?.tenantId;
  return useQuery({
    queryKey: ["bandeja", "contador", tenantId],
    queryFn: async () => {
      const data = await fetchAuth("/bandeja/pendientes/contador");
      return (data.pendientes ?? 0) as number;
    },
    enabled: Boolean(tenantId),
    staleTime: 30_000,
    refetchInterval: POLL_INTERVAL_MS,
    retry: false,
  });
}

/** Lista de la bandeja del usuario (trabajo asignado a él o a sus permisos). */
export function useBandeja(carpeta: CarpetaBandeja, categoria?: string) {
  const { user } = useSession();
  const tenantId = user?.tenantId;
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["bandeja", "lista", tenantId, carpeta, categoria ?? null],
    queryFn: async () => {
      const params = new URLSearchParams({ carpeta });
      if (categoria) params.set("categoria", categoria);
      return (await fetchAuth(`/bandeja?${params.toString()}`)) as RespuestaBandeja;
    },
    enabled: Boolean(tenantId),
    staleTime: 15_000,
    retry: false,
  });

  const tomar = useMutation({
    mutationFn: (id: string) => fetchAuth(`/bandeja/${id}/tomar`, { method: "PATCH" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["bandeja"] }),
  });

  const tomarItem = useCallback((id: string) => tomar.mutateAsync(id), [tomar]);

  // Estado personal: leído/archivado/eliminado solo afecta a este usuario.
  const personal = useMutation({
    mutationFn: ({ id, ruta, metodo }: { id: string; ruta: string; metodo: "PATCH" | "DELETE" }) =>
      fetchAuth(`/bandeja/${id}${ruta}`, { method: metodo }),
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "No se pudo completar la acción."),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["bandeja"] }),
  });
  const marcarLeido = (id: string) =>
    personal.mutateAsync({ id, ruta: "/leido", metodo: "PATCH" }).catch(() => undefined);
  const marcarNoLeido = (id: string) =>
    personal.mutateAsync({ id, ruta: "/no-leido", metodo: "PATCH" }).catch(() => undefined);
  const archivar = (id: string) =>
    personal.mutateAsync({ id, ruta: "/archivar", metodo: "PATCH" }).catch(() => undefined);
  const desarchivar = (id: string) =>
    personal.mutateAsync({ id, ruta: "/desarchivar", metodo: "PATCH" }).catch(() => undefined);
  const eliminar = (id: string) =>
    personal.mutateAsync({ id, ruta: "", metodo: "DELETE" }).catch(() => undefined);

  return {
    items: query.data?.data ?? [],
    conteos: query.data?.conteos ?? { pendientes: 0, enProceso: 0 },
    loading: query.isLoading,
    error: query.isError,
    tomarItem,
    marcarLeido,
    marcarNoLeido,
    archivar,
    desarchivar,
    eliminar,
  };
}
