import { describe, expect, it } from "vitest";
import {
  barridoUmbrales,
  calcularMetricas,
  proponeAccion,
  umbralMinimoSeguro,
  veredicto,
  type EsperadoIa,
  type ObservadoIa,
} from "./evaluar-extraccion-ia";
import { CASOS_SINTETICOS } from "./casos-sinteticos";
import { crearPdfSintetico } from "./pdf-sintetico";

const POS: EsperadoIa = {
  tipo: "prueba_entrega",
  fecha: "2026-12-10",
  bl: "BL1",
  debeProponer: true,
};
const NEG: EsperadoIa = { tipo: null, fecha: null, bl: null, debeProponer: false };
const obs = (o: Partial<ObservadoIa> = {}): ObservadoIa => ({
  tipo: "prueba_entrega",
  fecha: "2026-12-10",
  bl: "BL1",
  confianza: 0.95,
  requiereRevision: false,
  ...o,
});

describe("proponeAccion (misma compuerta que producción)", () => {
  it("exige tipo, fecha AAAA-MM-DD, BL, confianza >= umbral y sin revisión pedida", () => {
    expect(proponeAccion(obs(), 0.9)).toBe(true);
    expect(proponeAccion(obs({ tipo: null }), 0.9)).toBe(false);
    expect(proponeAccion(obs({ fecha: "10/12/2026" }), 0.9)).toBe(false);
    expect(proponeAccion(obs({ fecha: null }), 0.9)).toBe(false);
    expect(proponeAccion(obs({ bl: null }), 0.9)).toBe(false);
    expect(proponeAccion(obs({ confianza: 0.89 }), 0.9)).toBe(false);
    expect(proponeAccion(obs({ confianza: 0.9 }), 0.9)).toBe(true);
    expect(proponeAccion(obs({ requiereRevision: true }), 0.9)).toBe(false);
  });
});

describe("veredicto", () => {
  it("clasifica los cinco resultados posibles", () => {
    expect(veredicto(POS, obs(), 0.9)).toBe("acierto_propuesta");
    expect(veredicto(NEG, obs({ tipo: null }), 0.9)).toBe("acierto_rechazo");
    expect(veredicto(NEG, obs(), 0.9)).toBe("falso_aceptado");
    expect(veredicto(POS, obs({ tipo: "comodato_contenedor" }), 0.9)).toBe("falso_aceptado");
    expect(veredicto(POS, obs({ fecha: "2026-12-11" }), 0.9)).toBe("dato_erroneo");
    expect(veredicto(POS, obs({ bl: "OTRO" }), 0.9)).toBe("dato_erroneo");
    expect(veredicto(POS, obs({ confianza: 0.5 }), 0.9)).toBe("falso_rechazado");
  });
  it("compara el BL sin importar mayúsculas ni separadores", () => {
    expect(veredicto(POS, obs({ bl: "b-l 1" }), 0.9)).toBe("acierto_propuesta");
  });
});

describe("métricas y barrido de umbrales", () => {
  const casos = [
    { esperado: POS, observado: obs({ confianza: 0.95 }) },
    { esperado: POS, observado: obs({ confianza: 0.85 }) },
    { esperado: NEG, observado: obs({ confianza: 0.7 }) }, // falso aceptado si el umbral <= 0.7
    { esperado: NEG, observado: obs({ tipo: null, confianza: 0.99 }) },
  ];
  it("calcula precisión, recall y errores con efecto", () => {
    const m = calcularMetricas(casos, 0.9);
    expect(m).toMatchObject({ aciertoPropuesta: 1, falsoRechazado: 1, falsoAceptado: 0 });
    expect(m.precision).toBe(1);
    expect(m.recall).toBe(0.5);
    const bajo = calcularMetricas(casos, 0.5);
    expect(bajo.falsoAceptado).toBe(1);
    expect(bajo.erroresConEfecto).toBe(1);
  });
  it("precisión y recall son null cuando no hay base para calcularlos", () => {
    const m = calcularMetricas([{ esperado: NEG, observado: obs({ tipo: null }) }], 0.9);
    expect(m.precision).toBeNull();
    expect(m.recall).toBeNull();
  });
  it("recomienda el umbral más bajo sin errores con efecto, o null", () => {
    expect(umbralMinimoSeguro(barridoUmbrales(casos))).toBe(0.8);
    const siempreMal = [{ esperado: NEG, observado: obs({ confianza: 1 }) }];
    expect(umbralMinimoSeguro(barridoUmbrales(siempreMal))).toBeNull();
  });
});

describe("casos sintéticos y PDF sintético", () => {
  it("los casos son coherentes: lo que debe proponerse trae tipo, fecha y BL", () => {
    expect(new Set(CASOS_SINTETICOS.map((c) => c.id)).size).toBe(CASOS_SINTETICOS.length);
    for (const c of CASOS_SINTETICOS) {
      if (c.esperado.debeProponer) {
        expect(c.esperado.tipo).not.toBeNull();
        expect(c.esperado.fecha).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(c.esperado.bl).toBeTruthy();
      }
    }
    expect(CASOS_SINTETICOS.some((c) => !c.esperado.debeProponer)).toBe(true);
  });
  it("genera un PDF válido con el texto escapado", () => {
    const pdf = crearPdfSintetico(["Linea (1) \\ con acentos: Cali, Bogotá"]).toString("latin1");
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toContain("%%EOF");
    expect(pdf).toContain("\\(1\\)");
    expect(pdf).toContain("Bogota");
    expect(pdf).toMatch(/startxref\n\d+\n%%EOF/);
  });
});
