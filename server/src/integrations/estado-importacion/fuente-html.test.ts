import { afterEach, describe, expect, it, vi } from "vitest";

import {
  FuenteNoDisponibleError,
  FuenteNoPermitidaError,
  leerPaginaFuente,
  validarUrlFuente,
} from "./fuente-html";

const HOSTS = ["tracking.ejemplo.test"];
const OPC = { hostsPermitidos: HOSTS, timeoutMs: 1000, maxBytes: 1000 };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("validarUrlFuente", () => {
  it("acepta https con host permitido", () => {
    expect(validarUrlFuente("https://tracking.ejemplo.test/x", HOSTS).hostname).toBe(
      "tracking.ejemplo.test",
    );
  });
  it("rechaza http, otro host, credenciales y URL inválida", () => {
    expect(() => validarUrlFuente("http://tracking.ejemplo.test/x", HOSTS)).toThrow(
      FuenteNoPermitidaError,
    );
    expect(() => validarUrlFuente("https://evil.test/x", HOSTS)).toThrow(FuenteNoPermitidaError);
    expect(() => validarUrlFuente("https://u:p@tracking.ejemplo.test/x", HOSTS)).toThrow(
      FuenteNoPermitidaError,
    );
    expect(() => validarUrlFuente("no es url", HOSTS)).toThrow(FuenteNoPermitidaError);
  });
  it("sin hosts permitidos no consulta ninguna fuente", () => {
    expect(() => validarUrlFuente("https://tracking.ejemplo.test/x", [])).toThrow(
      FuenteNoPermitidaError,
    );
  });
});

describe("leerPaginaFuente", () => {
  it("devuelve el HTML con redirect manual", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("<table></table>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(leerPaginaFuente("https://tracking.ejemplo.test/x", OPC)).resolves.toBe(
      "<table></table>",
    );
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: "manual" });
  });

  it("trata cualquier redirección como fallo", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 302 })));
    await expect(leerPaginaFuente("https://tracking.ejemplo.test/x", OPC)).rejects.toBeInstanceOf(
      FuenteNoDisponibleError,
    );
  });

  it("rechaza respuestas que no son HTML", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response("{}", { status: 200, headers: { "content-type": "application/json" } }),
        ),
    );
    await expect(leerPaginaFuente("https://tracking.ejemplo.test/x", OPC)).rejects.toThrow(
      /no devolvió una página HTML/,
    );
  });

  it("rechaza páginas que exceden el tamaño máximo", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response("x".repeat(2000), { status: 200, headers: { "content-type": "text/html" } }),
        ),
    );
    await expect(leerPaginaFuente("https://tracking.ejemplo.test/x", OPC)).rejects.toThrow(
      /tamaño permitido/,
    );
  });

  it("convierte errores de red en FuenteNoDisponibleError sin filtrar el detalle", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ECONNREFUSED 10.0.0.5")));
    const error = await leerPaginaFuente("https://tracking.ejemplo.test/x", OPC).catch((e) => e);
    expect(error).toBeInstanceOf(FuenteNoDisponibleError);
    expect(error.message).not.toContain("10.0.0.5");
  });
});
