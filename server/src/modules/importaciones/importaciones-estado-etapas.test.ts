import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  loteFindFirst: vi.fn(),
  loteFindMany: vi.fn(),
  ordenFindFirst: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
  prisma: {
    loteImportacion: { findFirst: m.loteFindFirst, findMany: m.loteFindMany },
    ordenCompraIntl: { findFirst: m.ordenFindFirst },
  },
}));

import { consultarEstadoEtapasLote, construirUrlFuente } from "./importaciones-estado-etapas";
import type { ConfigEstadoImportacion } from "../../integrations/estado-importacion/config";
import { FuenteNoDisponibleError } from "../../integrations/estado-importacion/fuente-html";
import { extraerFilasTabla, fechaEnTexto } from "../../integrations/estado-importacion/html-filas";

const HTML_TRACKING = `
<html><head><script>var x = "<tr><td>no</td></tr>";</script></head><body>
<table>
  <tr><th>Evento</th><th>Fecha</th></tr>
  <tr><td>Zarpe&nbsp;del&nbsp;puerto</td><td>05/11/2026</td></tr>
  <tr><td>Llegada &amp; atraque</td><td>2026-12-01</td></tr>
</table></body></html>`;

function config(
  plantillaTracking: string | null,
  plantillaDocumentos: string | null,
): ConfigEstadoImportacion {
  return {
    fuentes: [
      { clave: "tracking", nombre: "Tracking", plantillaUrl: plantillaTracking },
      { clave: "documentos", nombre: "Documentos", plantillaUrl: plantillaDocumentos },
    ],
    hostsPermitidos: ["tracking.ejemplo.test"],
    timeoutMs: 1000,
    maxBytes: 100_000,
  };
}

describe("html-filas", () => {
  it("extrae celdas de cada fila, ignora scripts y decodifica entidades", () => {
    const filas = extraerFilasTabla(HTML_TRACKING);
    expect(filas).toEqual([
      ["Zarpe del puerto", "05/11/2026"],
      ["Llegada & atraque", "2026-12-01"],
    ]);
  });

  it("reconoce fechas dd/mm/yyyy e ISO y rechaza fechas inválidas", () => {
    expect(fechaEnTexto("Zarpe | 05/11/2026")).toBe("2026-11-05");
    expect(fechaEnTexto("2026-12-01")).toBe("2026-12-01");
    expect(fechaEnTexto("13/13/2026")).toBeNull();
    expect(fechaEnTexto("sin fecha")).toBeNull();
  });
});

describe("construirUrlFuente", () => {
  it("codifica el BL y el contenedor dentro de la plantilla", () => {
    expect(
      construirUrlFuente("https://tracking.ejemplo.test/q?bl={bl}&c={contenedor}", {
        bl: "MAEU 123/4",
        contenedor: "ABCU1",
      }),
    ).toBe("https://tracking.ejemplo.test/q?bl=MAEU%20123%2F4&c=ABCU1");
  });
});

describe("consultarEstadoEtapasLote", () => {
  beforeEach(() => {
    m.loteFindFirst.mockReset();
  });

  it("consulta solo dentro del tenant y devuelve eventos de la página", async () => {
    m.loteFindFirst.mockResolvedValue({ blAwb: "BL-1", contenedor: null });
    const leer = vi.fn().mockResolvedValue(HTML_TRACKING);

    const r = await consultarEstadoEtapasLote("tenant-a", "lote-1", {
      config: config("https://tracking.ejemplo.test/{bl}", null),
      leer,
    });

    expect(m.loteFindFirst).toHaveBeenCalledWith({
      where: { id: "lote-1", tenantId: "tenant-a" },
      select: { blAwb: true, contenedor: true },
    });
    expect(leer).toHaveBeenCalledWith("https://tracking.ejemplo.test/BL-1", expect.any(Object));
    const tracking = r!.fuentes[0];
    expect(tracking.estado).toBe("OK");
    expect(tracking.eventos[0]).toEqual({
      fecha: "2026-11-05",
      texto: "Zarpe del puerto | 05/11/2026",
    });
    expect(r!.fuentes[1]).toMatchObject({
      clave: "documentos",
      estado: "NO_CONFIGURADA",
      eventos: [],
    });
  });

  it("devuelve null (no encontrado) cuando el lote no pertenece al tenant", async () => {
    m.loteFindFirst.mockResolvedValue(null);
    const leer = vi.fn();
    const r = await consultarEstadoEtapasLote("tenant-b", "lote-1", {
      config: config(null, null),
      leer,
    });
    expect(r).toBeNull();
    expect(leer).not.toHaveBeenCalled();
  });

  it("no consulta una fuente con host no permitido y no expone el detalle", async () => {
    m.loteFindFirst.mockResolvedValue({ blAwb: "BL-1", contenedor: null });
    const leer = vi.fn();
    const r = await consultarEstadoEtapasLote("tenant-a", "lote-1", {
      config: config("http://otro-host.test/{bl}", null),
      leer: async (url, o) => {
        leer(url);
        const { validarUrlFuente } =
          await import("../../integrations/estado-importacion/fuente-html");
        validarUrlFuente(url, o.hostsPermitidos);
        return "";
      },
    });
    expect(r!.fuentes[0].estado).toBe("ERROR");
    expect(r!.fuentes[0].motivo).toBe(
      "La fuente no está permitida por la configuración del servidor.",
    );
  });

  it("marca ERROR con el mensaje controlado cuando la fuente no responde", async () => {
    m.loteFindFirst.mockResolvedValue({ blAwb: "BL-1", contenedor: null });
    const r = await consultarEstadoEtapasLote("tenant-a", "lote-1", {
      config: config("https://tracking.ejemplo.test/{bl}", null),
      leer: async () => {
        throw new FuenteNoDisponibleError("No fue posible conectar con la fuente.");
      },
    });
    expect(r!.fuentes[0]).toMatchObject({
      estado: "ERROR",
      motivo: "No fue posible conectar con la fuente.",
    });
  });

  it("no consulta cuando el embarque no tiene BL", async () => {
    m.loteFindFirst.mockResolvedValue({ blAwb: "  ", contenedor: null });
    const leer = vi.fn();
    const r = await consultarEstadoEtapasLote("tenant-a", "lote-1", {
      config: config("https://tracking.ejemplo.test/{bl}", null),
      leer,
    });
    expect(leer).not.toHaveBeenCalled();
    expect(r!.fuentes[0]).toMatchObject({ estado: "NO_CONFIGURADA" });
  });
});

describe("html-filas: tablas anidadas y cierres omitidos", () => {
  it("descarta la fila contenedora y conserva las filas de la tabla interna", () => {
    const html = `<table><tr><td>Aviso general
      <table><tr><td>Zarpe</td><td>05/11/2026</td></tr><tr><td>Arribo</td><td>2026-12-01</td></tr></table>
    </td></tr><tr><td>Total</td><td>2</td></tr></table>`;
    expect(extraerFilasTabla(html)).toEqual([
      ["Zarpe", "05/11/2026"],
      ["Arribo", "2026-12-01"],
      ["Total", "2"],
    ]);
  });

  it("tolera </td> y </tr> omitidos", () => {
    const html = "<table><tr><td>Zarpe<td>05/11/2026<tr><td>Arribo<td>2026-12-01</table>";
    expect(extraerFilasTabla(html)).toEqual([
      ["Zarpe", "05/11/2026"],
      ["Arribo", "2026-12-01"],
    ]);
  });
});

describe("consultarEstadoEtapasOrden", () => {
  beforeEach(() => {
    m.loteFindMany.mockReset();
    m.ordenFindFirst.mockReset();
  });

  it("consulta todos los embarques de la orden dentro del tenant", async () => {
    const { consultarEstadoEtapasOrden } = await import("./importaciones-estado-etapas");
    m.ordenFindFirst.mockResolvedValue({
      id: "orden-1",
      proveedorExtranjero: "Tricon Dry Chemicals LLC",
    });
    m.loteFindMany.mockResolvedValue([
      { id: "l1", blAwb: "BL-0001", contenedor: null },
      { id: "l2", blAwb: "BL-0002", contenedor: "C1" },
    ]);
    const leer = vi.fn().mockResolvedValue(HTML_TRACKING);
    const r = await consultarEstadoEtapasOrden("tenant-a", "orden-1", {
      config: config("https://tracking.ejemplo.test/{bl}", null),
      leer,
      cargarAgecoldex: async () => [
        {
          etapa: "1. Sin LLegar",
          aduana: "BUENAVENTURA",
          doret: "1",
          blAwb: "BL-0002",
          pedido: "IMP 1",
          proveedor: "Tricon Dry Chemicals, LLC",
          eta: "2026-12-08",
          etd: null,
          actividades: [],
          observaciones: "",
        },
        {
          etapa: "1. Sin LLegar",
          aduana: "BUENAVENTURA",
          doret: "2",
          blAwb: "BL-0009",
          pedido: "IMP 2",
          proveedor: "Tricon Dry Chemicals, LLC",
          eta: null,
          etd: null,
          actividades: [],
          observaciones: "",
        },
      ],
    });
    expect(m.ordenFindFirst).toHaveBeenCalledWith({
      where: { id: "orden-1", tenantId: "tenant-a" },
      select: { id: true, proveedorExtranjero: true },
    });
    expect(m.loteFindMany.mock.calls[0][0].where).toEqual({
      ordenCompraId: "orden-1",
      tenantId: "tenant-a",
    });
    expect(r!.lotes.map((l) => l.blAwb)).toEqual(["BL-0001", "BL-0002"]);
    expect(leer).toHaveBeenCalledTimes(2);
    const ag = (i: number) => r!.lotes[i].fuentes.find((f) => f.clave === "agecoldex")!;
    expect(ag(0).eventos).toEqual([]); // BL-0001 no está en el reporte
    expect(ag(1).eventos[0].texto).toContain("Etapa Agecoldex");
    // BL-0009 es del mismo proveedor pero sin BL coincidente: solo candidata, no se aplica.
    expect(r!.agecoldexCandidatas.map((c) => c.blAwb)).toEqual(["BL-0009"]);
  });

  it("un fallo al leer el reporte no impide las demás fuentes", async () => {
    const { consultarEstadoEtapasOrden } = await import("./importaciones-estado-etapas");
    m.ordenFindFirst.mockResolvedValue({ id: "orden-1", proveedorExtranjero: "X" });
    m.loteFindMany.mockResolvedValue([{ id: "l1", blAwb: "BL-1", contenedor: null }]);
    const r = await consultarEstadoEtapasOrden("tenant-a", "orden-1", {
      config: config("https://tracking.ejemplo.test/{bl}", null),
      leer: vi.fn().mockResolvedValue(HTML_TRACKING),
      cargarAgecoldex: async () => {
        throw new Error("gmail caído");
      },
    });
    const f = r!.lotes[0].fuentes;
    expect(f.find((x) => x.clave === "tracking")!.estado).toBe("OK");
    expect(f.find((x) => x.clave === "agecoldex")!.estado).toBe("NO_CONFIGURADA");
    expect(r!.agecoldexCandidatas).toEqual([]);
  });

  it("devuelve null si la orden no es del tenant", async () => {
    const { consultarEstadoEtapasOrden } = await import("./importaciones-estado-etapas");
    m.ordenFindFirst.mockResolvedValue(null);
    expect(
      await consultarEstadoEtapasOrden("tenant-b", "orden-1", { config: config(null, null) }),
    ).toBeNull();
    expect(m.loteFindMany).not.toHaveBeenCalled();
  });
});
