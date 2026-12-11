import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  orden: [] as string[],
  ia: vi.fn(),
  avisos: vi.fn(),
  reconocer: vi.fn(),
  conciliar: vi.fn(),
  hito: vi.fn(),
  gmail: vi.fn(),
}));

vi.mock("./importaciones-ia-enriquecimiento", () => ({ enriquecerDocumentosConIa: m.ia }));
vi.mock("./importaciones-avisos-correo", () => ({ leerAvisosDeCorreos: m.avisos }));
vi.mock("./importaciones-reconocer-guardados", () => ({
  reconocerDocumentosGuardados: m.reconocer,
}));
vi.mock("./importaciones-conciliacion-aduana", () => ({ conciliarAduana: m.conciliar }));
vi.mock("./importaciones-hito-transito-ia", () => ({ registrarHitoTransitoDesdeIa: m.hito }));
vi.mock("./importaciones-documentacion-gmail", () => ({ buscarHallazgosEnGmail: m.gmail }));

import { capturarCorreos, completarOrdenTrasCorreos } from "./importaciones-pasos-correo";

const ia = { extractor: {} as never, maxIntentos: 3, presupuesto: { restantes: 5 } };
const avisos = { lector: {} as never, presupuesto: { restantes: 5 }, textos: [] };

beforeEach(() => {
  vi.clearAllMocks();
  m.orden.length = 0;
  for (const [nombre, fn] of Object.entries({
    ia: m.ia,
    avisos: m.avisos,
    reconocer: m.reconocer,
    conciliar: m.conciliar,
    hito: m.hito,
  })) {
    fn.mockImplementation(async () => {
      m.orden.push(nombre);
      return { procesados: 1, ok: 1, errores: 0 };
    });
  }
});

describe("completarOrdenTrasCorreos", () => {
  it("con todo habilitado ejecuta los pasos en orden, con el tenant y la orden", async () => {
    const r = await completarOrdenTrasCorreos("t1", "o1", {
      ia,
      avisos,
      documentos: true,
      transito: true,
    });
    expect(m.orden).toEqual(["ia", "avisos", "reconocer", "conciliar", "hito"]);
    expect(r.fallidos).toEqual([]);
    expect(r.ia).toMatchObject({ procesados: 1 });
    for (const fn of [m.ia, m.avisos, m.reconocer, m.conciliar, m.hito]) {
      expect(fn.mock.calls[0].slice(0, 2)).toEqual(["t1", "o1"]);
    }
  });

  it("no ejecuta lo que no se pide", async () => {
    await completarOrdenTrasCorreos("t1", "o1", { avisos });
    expect(m.orden).toEqual(["avisos"]);
  });

  it("sin permiso de tránsito no concilia aduana", async () => {
    await completarOrdenTrasCorreos("t1", "o1", { documentos: true });
    expect(m.orden).toEqual(["reconocer", "hito"]);
  });

  it("un paso que falla no frena a los demás y queda reportado", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    m.ia.mockRejectedValue(new Error("boom"));
    const r = await completarOrdenTrasCorreos("t1", "o1", {
      ia,
      documentos: true,
      transito: true,
    });
    expect(m.orden).toEqual(["reconocer", "conciliar", "hito"]);
    expect(r).toEqual({ ia: null, fallidos: ["ia"] });
  });

  it("sin presupuesto de IA no llama a la IA", async () => {
    await completarOrdenTrasCorreos("t1", "o1", { ia: { ...ia, presupuesto: { restantes: 0 } } });
    expect(m.ia).not.toHaveBeenCalled();
  });
});

describe("capturarCorreos", () => {
  it("conserva los textos y arma el contexto de la orden sin repetir referencias", async () => {
    const textos = [{ mensajeId: "a", fecha: new Date(), asunto: "x", texto: "y" }];
    m.gmail.mockResolvedValue({ textos });
    const c = capturarCorreos();
    await c.buscarEnGmail(
      "b@x.test",
      {
        codigo: null,
        numeroOrden: "1",
        fechaOrden: new Date(),
        proveedorExtranjero: "Prov",
        referencias: {
          bls: ["BL1"],
          contenedores: [],
          contenedoresInvalidos: [],
          facturas: [],
          referenciasImp: [],
          pedidos: ["9001"],
        },
      },
      [{ blAwb: "BL1", contenedor: "DEMU1234567", booking: null }],
    );
    expect(c.leidos().textos).toEqual(textos);
    expect(c.leidos().contexto).toEqual({
      proveedor: "Prov",
      pedidos: ["9001"],
      bls: ["BL1"],
      contenedores: ["DEMU1234567"],
    });
  });

  it("si no se buscó en Gmail no hay textos", () => {
    expect(capturarCorreos().leidos()).toEqual({ textos: [], contexto: undefined });
  });
});
