import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ fetchApi: vi.fn() }));

vi.mock("@/config/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/config/api")>();
  return { ...original, fetchApi: api.fetchApi };
});

import { ApiError } from "@/config/api";
import {
  EVENTO_SESION_VENCIDA,
  esSesionVencida,
  fetchAuth,
  fetchCurrentUser,
  getToken,
  setToken,
} from "./session";

const USUARIO = { id: "1", tenantId: "t1", activo: true, permisos: [], isSuperadmin: false };

describe("esSesionVencida", () => {
  it("401 siempre indica sesión vencida", () => {
    expect(esSesionVencida(401, "Usuario inválido o inactivo.")).toBe(true);
    expect(esSesionVencida(401, "cualquier cosa")).toBe(true);
  });

  it("403 solo si es el rechazo del token; un 403 de permisos NO cierra la sesión", () => {
    expect(esSesionVencida(403, "Token inválido o expirado.")).toBe(true);
    expect(esSesionVencida(403, "No tienes permiso para realizar esta acción.")).toBe(false);
  });

  it("otros códigos (400, 404, 500, 503, sin status) no cierran la sesión", () => {
    for (const s of [400, 404, 429, 500, 503, undefined]) {
      expect(esSesionVencida(s, "Token inválido o expirado.")).toBe(false);
    }
  });
});

describe("sesión vencida en el cliente", () => {
  let almacen: Record<string, string>;
  let eventos: number;

  beforeEach(() => {
    vi.clearAllMocks();
    almacen = {};
    eventos = 0;
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => (k in almacen ? almacen[k] : null),
      setItem: (k: string, v: string) => {
        almacen[k] = v;
      },
      removeItem: (k: string) => {
        delete almacen[k];
      },
    });
    vi.stubGlobal("window", {
      dispatchEvent: (e: Event) => {
        if (e.type === EVENTO_SESION_VENCIDA) eventos++;
        return true;
      },
    });
    setToken("jwt-de-prueba");
    almacen.user = JSON.stringify(USUARIO);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("fetchAuth: un 401 borra el token y avisa una sola vez, aunque fallen varias peticiones", async () => {
    api.fetchApi.mockRejectedValue(new ApiError("No autenticado.", "http", 401));
    await expect(fetchAuth("/algo")).rejects.toBeInstanceOf(ApiError);
    await expect(fetchAuth("/otra")).rejects.toBeInstanceOf(ApiError);
    expect(getToken()).toBeNull();
    expect(eventos).toBe(1);
  });

  it("fetchAuth: 403 'Token inválido o expirado.' cierra la sesión local", async () => {
    api.fetchApi.mockRejectedValue(new ApiError("Token inválido o expirado.", "http", 403));
    await expect(fetchAuth("/algo")).rejects.toBeInstanceOf(ApiError);
    expect(getToken()).toBeNull();
    expect(eventos).toBe(1);
  });

  it("fetchAuth: un 403 de permisos o un 500 conservan la sesión", async () => {
    api.fetchApi.mockRejectedValueOnce(
      new ApiError("No tienes permiso para realizar esta acción.", "http", 403),
    );
    await expect(fetchAuth("/algo")).rejects.toBeInstanceOf(ApiError);
    api.fetchApi.mockRejectedValueOnce(new ApiError("boom", "http", 500));
    await expect(fetchAuth("/algo")).rejects.toBeInstanceOf(ApiError);
    expect(getToken()).toBe("jwt-de-prueba");
    expect(eventos).toBe(0);
  });

  it("fetchCurrentUser: el servidor rechaza el token -> borra la sesión y devuelve null", async () => {
    api.fetchApi.mockRejectedValue(new ApiError("Token inválido o expirado.", "http", 403));
    expect(await fetchCurrentUser()).toBeNull();
    expect(getToken()).toBeNull();
  });

  it("fetchCurrentUser: una caída de red o un 503 NO cierran la sesión (conserva el usuario conocido)", async () => {
    api.fetchApi.mockRejectedValueOnce(new ApiError("sin red", "network"));
    expect(await fetchCurrentUser()).toMatchObject({ id: "1" });
    api.fetchApi.mockRejectedValueOnce(new ApiError("no disponible", "http", 503));
    expect(await fetchCurrentUser()).toMatchObject({ id: "1" });
    expect(getToken()).toBe("jwt-de-prueba");
  });
});
