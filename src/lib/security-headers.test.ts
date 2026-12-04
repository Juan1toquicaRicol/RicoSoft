import { describe, expect, it } from "vitest";
import {
  cabecerasDeSeguridad,
  conCabecerasDeSeguridad,
  construirCsp,
  origenDe,
  peticionEsHttps,
  urlHttpsSiAplica,
} from "./security-headers";

describe("construirCsp", () => {
  it("prohíbe embeber la app, plugins y <base> externo", () => {
    const csp = construirCsp("erp.local", undefined);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
  });

  it("sin VITE_API_URL permite conectar solo al puerto 4000 del mismo host", () => {
    const csp = construirCsp("192.168.0.10", undefined);
    expect(csp).toContain("connect-src 'self' http://192.168.0.10:4000 https://192.168.0.10:4000");
  });

  it("con VITE_API_URL permite solo ese origen", () => {
    const csp = construirCsp("erp.local", "https://api.ricol.com.co/api");
    expect(csp).toContain("connect-src 'self' https://api.ricol.com.co;");
    expect(csp).not.toContain(":4000");
  });
});

describe("cabecerasDeSeguridad", () => {
  it("incluye nosniff, Referrer-Policy y X-Frame-Options", () => {
    const h = cabecerasDeSeguridad("x", { esHttps: false });
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["X-Frame-Options"]).toBe("DENY");
  });

  it("HSTS solo sobre HTTPS", () => {
    expect(
      cabecerasDeSeguridad("x", { esHttps: false })["Strict-Transport-Security"],
    ).toBeUndefined();
    expect(cabecerasDeSeguridad("x", { esHttps: true })["Strict-Transport-Security"]).toMatch(
      /max-age=\d+/,
    );
  });
});

describe("conCabecerasDeSeguridad", () => {
  it("conserva cuerpo y estado, y no pisa cabeceras ya fijadas", async () => {
    const original = new Response("hola", {
      status: 201,
      headers: { "Referrer-Policy": "no-referrer" },
    });
    const r = conCabecerasDeSeguridad(original, "x", { esHttps: false });
    expect(r.status).toBe(201);
    expect(await r.text()).toBe("hola");
    expect(r.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(r.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });
});

describe("HTTPS", () => {
  const http = new Request("http://erp.local/login");
  const proxiado = new Request("http://erp.local/login", {
    headers: { "x-forwarded-proto": "https" },
  });

  it("no redirige si FORCE_HTTPS está apagado", () => {
    expect(urlHttpsSiAplica(http, false)).toBeNull();
  });

  it("redirige HTTP a HTTPS cuando está activo", () => {
    expect(urlHttpsSiAplica(http, true)).toBe("https://erp.local/login");
  });

  it("respeta x-forwarded-proto de un proxy HTTPS", () => {
    expect(urlHttpsSiAplica(proxiado, true)).toBeNull();
    expect(peticionEsHttps(proxiado)).toBe(true);
    expect(peticionEsHttps(http)).toBe(false);
  });

  it("origenDe devuelve null para valores no URL", () => {
    expect(origenDe(undefined)).toBeNull();
    expect(origenDe("/api")).toBeNull();
    expect(origenDe("https://a.com/api")).toBe("https://a.com");
  });
});
