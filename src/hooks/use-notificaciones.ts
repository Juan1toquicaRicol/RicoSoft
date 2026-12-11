import { useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { fetchAuth } from "@/lib/session";
import { useSession } from "@/lib/session-context";

export interface NotificacionApi {
  id: string;
  tipo: string;
  /** ACCION | ALERTA | INFO (catálogo del backend). */
  categoria?: "ACCION" | "ALERTA" | "INFO";
  titulo: string;
  mensaje: string;
  enlace: string | null;
  leida: boolean;
  createdAt: string;
}

interface ListaNotificaciones {
  notificaciones: NotificacionApi[];
  noLeidas: number;
}

const STALE_TIME_MS = 15_000;
const POLL_INTERVAL_MS = 30_000;

/**
 * Centro de notificaciones del usuario en sesión. Refresca el contador de no
 * leídas cada 30s (más liviano que el polling de Facturas: esto no necesita
 * la misma frecuencia) y trae la lista completa solo cuando se pide
 * explícitamente (al abrir la campana, o desde "Mi actividad" en el Home),
 * para no pedir 20 notificaciones en cada refresco de fondo.
 *
 * Cacheado con React Query, keyeado por tenantId: `NotificationBell` y
 * `PanelMiActividad` (Home) instancian este hook por separado, pero al usar
 * la MISMA query key, React Query deduplica — antes eran dos peticiones
 * independientes a /notificaciones/no-leidas/contador en cada carga de Home.
 */
export function useNotificaciones(opciones: { archivadas?: boolean } = {}) {
  const archivadas = opciones.archivadas ?? false;
  const { user } = useSession();
  const queryClient = useQueryClient();
  const tenantId = user?.tenantId;
  const qkContador = ["notificaciones", "contador", tenantId] as const;
  const qkLista = ["notificaciones", "lista", tenantId, archivadas] as const;

  const contadorQuery = useQuery({
    queryKey: qkContador,
    queryFn: async () => {
      const data = await fetchAuth("/notificaciones/no-leidas/contador");
      return (data.noLeidas ?? 0) as number;
    },
    enabled: Boolean(tenantId),
    staleTime: STALE_TIME_MS,
    refetchInterval: POLL_INTERVAL_MS,
    retry: false,
  });

  const listaQuery = useQuery({
    queryKey: qkLista,
    queryFn: async () => {
      const data = await fetchAuth(
        `/notificaciones?limite=20${archivadas ? "&archivadas=true" : ""}`,
      );
      return {
        notificaciones: (data.data ?? []) as NotificacionApi[],
        noLeidas: (data.noLeidas ?? 0) as number,
      };
    },
    // Solo se popula bajo demanda (refrescarLista), no al montar — mismo
    // comportamiento que antes: no pedir 20 notificaciones en cada carga.
    enabled: false,
    staleTime: STALE_TIME_MS,
    retry: false,
  });

  // El contador es la fuente única para el badge (bell + Home); cuando la
  // lista completa trae un noLeidas más reciente, se sincroniza ahí también.
  useEffect(() => {
    if (listaQuery.data) {
      queryClient.setQueryData(qkContador, listaQuery.data.noLeidas);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listaQuery.data]);

  // `refetch` de la propia consulta: `queryClient.refetchQueries` ignora las
  // consultas con `enabled: false` y la lista nunca llegaba a cargarse.
  const { refetch } = listaQuery;
  const refrescarLista = useCallback(() => refetch(), [refetch]);

  const marcarLeida = useCallback(
    async (id: string) => {
      queryClient.setQueryData(qkLista, (old: ListaNotificaciones | undefined) =>
        old
          ? {
              notificaciones: old.notificaciones.map((n) =>
                n.id === id ? { ...n, leida: true } : n,
              ),
              noLeidas: Math.max(0, old.noLeidas - 1),
            }
          : old,
      );
      queryClient.setQueryData(qkContador, (old: number | undefined) =>
        Math.max(0, (old ?? 1) - 1),
      );
      try {
        await fetchAuth(`/notificaciones/${id}/leida`, { method: "PATCH" });
      } catch {
        // No revertimos el optimismo por un fallo puntual; el próximo refresco corrige el estado real.
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queryClient, tenantId, archivadas],
  );

  const marcarTodasLeidas = useCallback(async () => {
    queryClient.setQueryData(qkLista, (old: ListaNotificaciones | undefined) =>
      old
        ? { notificaciones: old.notificaciones.map((n) => ({ ...n, leida: true })), noLeidas: 0 }
        : old,
    );
    queryClient.setQueryData(qkContador, 0);
    try {
      await fetchAuth("/notificaciones/leer-todas", { method: "PATCH" });
    } catch {
      // Idem: el próximo refresco corrige el estado real si esto falló.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryClient, tenantId, archivadas]);

  /** Quita la notificación de la lista visible y resincroniza el contador real. */
  const quitarDeLista = (id: string) => {
    queryClient.setQueryData(qkLista, (old: ListaNotificaciones | undefined) =>
      old ? { ...old, notificaciones: old.notificaciones.filter((n) => n.id !== id) } : old,
    );
  };
  const resincronizarContador = () =>
    queryClient.invalidateQueries({ queryKey: ["notificaciones", "contador", tenantId] });

  const accion = useCallback(
    async (id: string, ruta: string, metodo: "PATCH" | "DELETE", quitar: boolean) => {
      if (quitar) quitarDeLista(id);
      try {
        await fetchAuth(`/notificaciones/${id}${ruta}`, { method: metodo });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "No se pudo completar la acción.");
        await refrescarLista();
      }
      await resincronizarContador();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queryClient, tenantId, archivadas],
  );

  const archivar = useCallback((id: string) => accion(id, "/archivar", "PATCH", true), [accion]);
  const desarchivar = useCallback(
    (id: string) => accion(id, "/desarchivar", "PATCH", true),
    [accion],
  );
  const eliminar = useCallback((id: string) => accion(id, "", "DELETE", true), [accion]);
  const marcarNoLeida = useCallback(
    async (id: string) => {
      queryClient.setQueryData(qkLista, (old: ListaNotificaciones | undefined) =>
        old
          ? {
              ...old,
              notificaciones: old.notificaciones.map((n) =>
                n.id === id ? { ...n, leida: false } : n,
              ),
            }
          : old,
      );
      await accion(id, "/no-leida", "PATCH", false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [accion, queryClient, tenantId, archivadas],
  );

  return {
    archivar,
    desarchivar,
    eliminar,
    marcarNoLeida,
    notificaciones: listaQuery.data?.notificaciones ?? [],
    noLeidas: contadorQuery.data ?? 0,
    loading: listaQuery.isFetching,
    refrescarLista,
    marcarLeida,
    marcarTodasLeidas,
  };
}
