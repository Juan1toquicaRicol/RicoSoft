import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { toast } from "sonner";

import { fetchApi } from "@/config/api";

import {
  clearSession,
  EVENTO_SESION_VENCIDA,
  fetchCurrentUser,
  fetchAuth,
  getCachedUser,
  getToken,
  setToken,
  setUltimaEmpresaPreferida,
  SessionUser,
} from "./session";

interface SessionContextType {
  user: SessionUser | null;
  loading: boolean;
  refresh: () => Promise<void>;
  logout: () => void;
  /** Cambia de empresa activa (tenant) sin tener que volver a loguearse:
   * pide un JWT nuevo escogido para ese tenant (el backend valida de nuevo
   * que el usuario tenga membresía) y refresca la sesión. */
  switchTenant: (tenantId: string) => Promise<void>;
}

const SessionContext = createContext<SessionContextType | undefined>(undefined);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    const current = await fetchCurrentUser();
    setUser(current);
    setLoading(false);
  }, []);

  // Arranque: si hay token y un usuario en caché, se pinta la app de inmediato con ese usuario y se
  // revalida con /auth/me en segundo plano (si el servidor rechaza el token, fetchCurrentUser
  // devuelve null y AppShell lleva al login). El caché se lee en el efecto —no en el estado
  // inicial— para no desajustar la hidratación SSR. Los permisos reales los revalida el backend en
  // cada endpoint; esto solo evita esperar la red para mostrar el layout.
  useEffect(() => {
    let activo = true;
    const cacheado = getToken() ? getCachedUser() : null;
    if (cacheado) {
      setUser(cacheado);
      setLoading(false);
    }
    void fetchCurrentUser().then((current) => {
      if (!activo) return;
      setUser(current);
      setLoading(false);
    });
    return () => {
      activo = false;
    };
  }, []);

  // El servidor rechazó el token (venció, se revocó o cambió la contraseña): se saca al
  // usuario de la sesión; AppShell lo lleva al login.
  useEffect(() => {
    const alVencer = () => {
      setUser(null);
      toast.error("Tu sesión expiró. Inicia sesión de nuevo.");
    };
    window.addEventListener(EVENTO_SESION_VENCIDA, alVencer);
    return () => window.removeEventListener(EVENTO_SESION_VENCIDA, alVencer);
  }, []);

  const logout = useCallback(() => {
    const token = getToken();
    clearSession();
    setUser(null);
    // Cierre real: el servidor invalida el token (tokenVersion). Es "dispara y olvida": la sesión
    // local ya se cerró y, si el servidor no responde, el token igual vence en 8 h. Se usa fetchApi
    // (no fetchAuth) para que un fallo aquí no se confunda con una sesión vencida.
    if (token) {
      void fetchApi("/auth/logout", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => undefined);
    }
  }, []);

  const switchTenant = useCallback(
    async (tenantId: string) => {
      const response = await fetchAuth("/auth/switch-tenant", {
        method: "POST",
        body: JSON.stringify({ tenantId }),
      });
      setToken(response.token);
      if (response.user?.tenantId) setUltimaEmpresaPreferida(response.user.tenantId);
      await refresh();
    },
    [refresh],
  );

  return (
    <SessionContext.Provider value={{ user, loading, refresh, logout, switchTenant }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error("useSession debe usarse dentro de un SessionProvider");
  }
  return ctx;
}
