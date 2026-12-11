import { beforeEach, describe, expect, it, vi } from "vitest";
import { ExtractorIaError } from "../../integrations/document-extraction/extractor-ia-schema";
import { GeminiLectorCorreo } from "../../integrations/document-extraction/gemini-lector-correo";

const m = vi.hoisted(() => ({ find: vi.fn(), create: vi.fn() }));
vi.mock("../../config/prisma", () => ({
  prisma: { auditoria: { findMany: m.find, create: m.create } },
}));

import { leerAvisosDeCorreos, listarAvisosCorreo } from "./importaciones-avisos-correo";

const AHORA = new Date("2026-12-10T12:00:00Z");
const correo = (mensajeId: string, fecha = "2026-12-09") => ({
  mensajeId,
  fecha: new Date(fecha),
  asunto: "IMP 1000",
  texto: "Buen día, ya se obtuvo el levante de la carga.",
});
const aviso = { tipo: "levante" as const, fecha: "2026-12-09", frase: "ya se obtuvo el levante" };
const fila = (mensaje: string, fecha: string, avisos: object[] = [aviso], version = 3) => ({
  datosNuevos: JSON.stringify({ version, mensaje, fecha, asunto: "IMP 1000", avisos }),
});

beforeEach(() => {
  m.find.mockReset().mockResolvedValue([]);
  m.create.mockReset();
});

describe("leerAvisosDeCorreos", () => {
  const correr = (textos: ReturnType<typeof correo>[], leer = vi.fn()) =>
    leerAvisosDeCorreos("t-1", "o-1", textos, {
      lector: { leer },
      presupuesto: { restantes: 5 },
      ahora: AHORA,
    });

  it("lee un correo reciente y lo guarda para el tenant y la orden", async () => {
    const leer = vi.fn().mockResolvedValue({ avisos: [aviso], modelo: "m" });
    expect(await correr([correo("a")], leer)).toBe(1);
    expect(m.find.mock.calls[0][0].where).toMatchObject({ tenantId: "t-1", entidadId: "o-1" });
    expect(m.create.mock.calls[0][0].data).toMatchObject({ tenantId: "t-1", entidadId: "o-1" });
  });

  it("no relee un mensaje ya leído ni lee correos viejos", async () => {
    m.find.mockResolvedValue([fila("a", "2026-12-09")]);
    const leer = vi.fn();
    await correr([correo("a"), correo("viejo", "2026-08-01")], leer);
    expect(leer).not.toHaveBeenCalled();
  });

  it("relee un correo leído con la versión anterior", async () => {
    m.find.mockResolvedValue([fila("a", "2026-12-09", [], 2)]);
    const leer = vi.fn().mockResolvedValue({ avisos: [], modelo: "m" });
    await correr([correo("a")], leer);
    expect(leer).toHaveBeenCalledTimes(1);
  });

  it("con saturación no marca el correo como leído; con otro fallo sí", async () => {
    await correr([correo("a")], vi.fn().mockRejectedValue(new ExtractorIaError("sobrecarga")));
    expect(m.create).not.toHaveBeenCalled();
    await correr([correo("a")], vi.fn().mockRejectedValue(new ExtractorIaError("json_invalido")));
    expect(m.create).toHaveBeenCalledTimes(1);
  });
});

describe("listarAvisosCorreo", () => {
  it("no repite la misma novedad y oculta las vencidas", async () => {
    m.find.mockResolvedValue([
      fila("a", "2026-12-08T00:00:00.000Z"),
      fila("b", "2026-12-09T00:00:00.000Z"),
      fila("c", "2026-10-01T00:00:00.000Z", [{ ...aviso, fecha: "2026-10-01" }]),
    ]);
    const r = await listarAvisosCorreo("t-1", "o-1", AHORA);
    expect(r).toHaveLength(1);
    expect(r[0].correoFecha).toBe("2026-12-09T00:00:00.000Z");
  });
});

describe("causa de un retraso", () => {
  it("sigue visible cuando un aviso normal ya venció", async () => {
    const vieja = "2026-11-01T00:00:00.000Z";
    m.find.mockResolvedValue([
      fila("a", vieja, [aviso, { tipo: "causa_retraso", fecha: null, frase: "cambio de buque" }]),
    ]);
    const r = await listarAvisosCorreo("t-1", "o-1", AHORA);
    expect(r.map((a) => a.tipo)).toEqual(["causa_retraso"]);
  });
});

describe("GeminiLectorCorreo", () => {
  const lector = (generateContent: ReturnType<typeof vi.fn>) =>
    new GeminiLectorCorreo(
      { models: { generateContent } },
      { modelo: "principal", modeloRespaldo: "respaldo", timeoutMs: 5000 },
    );
  const responde = (avisos: unknown[]) => ({ text: JSON.stringify({ avisos }) });

  it("descarta un aviso cuya frase no está en el correo", async () => {
    const f = vi
      .fn()
      .mockResolvedValue(responde([aviso, { ...aviso, frase: "la carga llegó averiada" }]));
    const r = await lector(f).leer(correo("a"));
    expect(r.avisos).toEqual([aviso]);
  });

  it("si el principal está saturado usa el respaldo", async () => {
    const f = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("x"), { status: 503 }))
      .mockResolvedValue(responde([]));
    expect((await lector(f).leer(correo("a"))).modelo).toBe("respaldo");
  });
});

describe("GeminiLectorCorreo: lectura ampliada", () => {
  const crear = (generateContent: ReturnType<typeof vi.fn>) =>
    new GeminiLectorCorreo(
      { models: { generateContent } },
      { modelo: "principal", modeloRevision: "fuerte", timeoutMs: 5000 },
    );
  const responde = (avisos: unknown[]) => ({ text: JSON.stringify({ avisos }) });

  it("acepta la frase aunque cambien tildes o puntuación", async () => {
    const f = vi
      .fn()
      .mockResolvedValue(responde([{ ...aviso, frase: "Buen dia: ya se obtuvo el levante" }]));
    expect((await crear(f).leer(correo("a"))).avisos).toHaveLength(1);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("descarta los datos sueltos que no están en el correo", async () => {
    const f = vi
      .fn()
      .mockResolvedValue(responde([{ ...aviso, referencia: "FALS1234567", valor: null }]));
    expect((await crear(f).leer(correo("a"))).avisos).toEqual([aviso]);
  });

  it("envía a la IA los datos de la orden", async () => {
    const f = vi.fn().mockResolvedValue(responde([aviso]));
    await crear(f).leer({ ...correo("a"), contexto: { contenedores: ["DEMU1234567"] } });
    expect(f.mock.calls[0][0].contents[0].parts[0].text).toContain("contenedor DEMU1234567");
  });

  it("relee con el modelo fuerte si no salió nada de un correo con novedades", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(responde([]))
      .mockResolvedValue(responde([aviso]));
    const r = await crear(f).leer(correo("a"));
    expect(r).toEqual({ avisos: [aviso], modelo: "fuerte" });
  });

  it("no relee un correo sin señales de novedad", async () => {
    const f = vi.fn().mockResolvedValue(responde([]));
    await crear(f).leer({ ...correo("a"), texto: "Hola, muchas gracias, feliz tarde." });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("si la segunda lectura falla conserva la primera", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(responde([aviso, { ...aviso, frase: "frase que no existe" }]))
      .mockRejectedValue(Object.assign(new Error("x"), { status: 429 }));
    expect(await crear(f).leer(correo("a"))).toEqual({ avisos: [aviso], modelo: "principal" });
  });
});

describe("correo releído", () => {
  it("muestra solo la lectura de la versión más nueva", async () => {
    const f = "2026-12-09T00:00:00.000Z";
    m.find.mockResolvedValue([
      fila("a", f, [aviso], 2),
      fila("a", f, [{ ...aviso, tipo: "llegada_puerto" }], 3),
    ]);
    const r = await listarAvisosCorreo("t-1", "o-1", AHORA);
    expect(r.map((a) => a.tipo)).toEqual(["llegada_puerto"]);
  });
});
