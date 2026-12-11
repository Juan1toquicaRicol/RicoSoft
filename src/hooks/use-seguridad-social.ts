import { useCallback, useEffect, useState } from "react";
import { fetchAuth } from "@/lib/session";

export type TipoSeguridadSocial = "EPS" | "ARL" | "FONDO_PENSIONES" | "TIPO_CONTRATO";

export interface ItemSeguridadSocial {
  id: string;
  tipo: TipoSeguridadSocial;
  nombre: string;
  activo: boolean;
}

export interface OpcionesSeguridadSocial {
  eps: string[];
  arl: string[];
  fondosPensiones: string[];
  tiposContrato: string[];
}

const VACIO: OpcionesSeguridadSocial = { eps: [], arl: [], fondosPensiones: [], tiposContrato: [] };

/** Se emite al cambiar el catálogo para que los selectores abiertos se actualicen. */
const EVENTO_ACTUALIZADO = "seguridad-social:actualizada";

/** EPS/ARL/fondos ACTIVOS del tenant para los selectores del colaborador. */
export function useOpcionesSeguridadSocial(habilitado: boolean) {
  const [opciones, setOpciones] = useState<OpcionesSeguridadSocial>(VACIO);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!habilitado) return;
    const recargar = () => setVersion((v) => v + 1);
    window.addEventListener(EVENTO_ACTUALIZADO, recargar);
    return () => window.removeEventListener(EVENTO_ACTUALIZADO, recargar);
  }, [habilitado]);

  useEffect(() => {
    if (!habilitado) {
      setOpciones(VACIO);
      return;
    }
    let cancelado = false;
    (async () => {
      try {
        const data = await fetchAuth("/gestion-humana/catalogo-seguridad-social/opciones");
        if (!cancelado) setOpciones(data);
      } catch {
        if (!cancelado) setOpciones(VACIO);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [habilitado, version]);

  return opciones;
}

/** Catálogo completo (activos e inactivos) de un tipo, para administrarlo. */
export function useCatalogoSeguridadSocial(tipo: TipoSeguridadSocial) {
  const [items, setItems] = useState<ItemSeguridadSocial[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setItems(await fetchAuth(`/gestion-humana/catalogo-seguridad-social?tipo=${tipo}`));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Error al obtener el catálogo.");
    } finally {
      setLoading(false);
    }
  }, [tipo]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const crear = useCallback(
    async (nombre: string) => {
      await fetchAuth("/gestion-humana/catalogo-seguridad-social", {
        method: "POST",
        body: JSON.stringify({ tipo, nombre }),
      });
      await refresh();
      window.dispatchEvent(new Event(EVENTO_ACTUALIZADO));
    },
    [refresh, tipo],
  );

  const actualizar = useCallback(
    async (id: string, data: { nombre?: string; activo?: boolean }) => {
      await fetchAuth(`/gestion-humana/catalogo-seguridad-social/${id}`, {
        method: "PATCH",
        body: JSON.stringify(data),
      });
      await refresh();
      window.dispatchEvent(new Event(EVENTO_ACTUALIZADO));
    },
    [refresh],
  );

  return { items, loading, error, crear, actualizar };
}
