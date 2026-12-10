import { describe, expect, it } from "vitest";
import {
  ESQUEMA_JSON_EXTRACCION_IA,
  ExtraccionIaSchema,
  ExtractorIaError,
  forzarRevisionAtribucion,
  type ExtraccionIa,
} from "./extractor-ia-schema";

const base = (): ExtraccionIa => ({
  clasificacion: "documento",
  referencia_operacion: { orden_o_po: null, bl: "MAEU123456", contenedor: null },
  datos_extraidos: {
    bl: "MAEU123456",
    contenedores: ["TEMU7654321"],
    naviera: "Maersk",
    fletes: "14475.00",
    dim: null,
    pagos: null,
    ubicacion_o_etapa: null,
    fecha_hito_real: null,
    tipo_documento_transporte: null,
    tipo_documento_soporte: null,
    fecha_documento: null,
    fecha_comprometida: null,
    quien_tenia_el_turno: null,
    insumo_nuestro_a_tiempo: null,
    fecha_entrega_insumo_interno: null,
    pendientes: null,
    costos: null,
  },
  evidencia_y_confianza: { confianza: 0.9, requiere_revision_humana: false, motivo_revision: null },
});

describe("ExtraccionIaSchema", () => {
  it("acepta una extracción válida", () => {
    expect(ExtraccionIaSchema.safeParse(base()).success).toBe(true);
  });

  it("rechaza campos extra (estricto)", () => {
    const x = { ...base(), campo_inventado: "x" };
    expect(ExtraccionIaSchema.safeParse(x).success).toBe(false);
  });

  it("rechaza confianza fuera de 0..1", () => {
    const x = base();
    x.evidencia_y_confianza.confianza = 1.5;
    expect(ExtraccionIaSchema.safeParse(x).success).toBe(false);
  });

  it("rechaza clasificación desconocida", () => {
    const x = { ...base(), clasificacion: "factura_rara" };
    expect(ExtraccionIaSchema.safeParse(x).success).toBe(false);
  });
});

describe("forzarRevisionAtribucion", () => {
  it("no cambia una extracción sin datos de atribución", () => {
    const e = base();
    expect(forzarRevisionAtribucion(e)).toEqual(e);
  });

  it("fuerza revisión humana si hay señales de atribución", () => {
    const e = base();
    e.datos_extraidos.quien_tenia_el_turno = "Proveedor";
    const r = forzarRevisionAtribucion(e);
    expect(r.evidencia_y_confianza.requiere_revision_humana).toBe(true);
    expect(r.evidencia_y_confianza.motivo_revision).toContain("quien_tenia_el_turno");
  });

  it("considera también insumo_nuestro_a_tiempo=false como señal", () => {
    const e = base();
    e.datos_extraidos.insumo_nuestro_a_tiempo = false;
    expect(forzarRevisionAtribucion(e).evidencia_y_confianza.requiere_revision_humana).toBe(true);
  });
});

describe("ESQUEMA_JSON_EXTRACCION_IA", () => {
  it("tiene las mismas claves de primer nivel que el esquema Zod", () => {
    const zodKeys = Object.keys(ExtraccionIaSchema.shape).sort();
    expect(Object.keys(ESQUEMA_JSON_EXTRACCION_IA.properties).sort()).toEqual(zodKeys);
  });

  it("todos los objetos son estrictos (additionalProperties false) y exigen todas sus claves", () => {
    const visitar = (nodo: unknown): void => {
      if (!nodo || typeof nodo !== "object") return;
      const n = nodo as Record<string, unknown>;
      if (n.type === "object") {
        expect(n.additionalProperties).toBe(false);
        const props = n.properties as Record<string, unknown>;
        expect(n.required).toEqual(Object.keys(props));
        Object.values(props).forEach(visitar);
      }
      if (Array.isArray(n.anyOf)) n.anyOf.forEach(visitar);
      if (n.items) visitar(n.items);
    };
    visitar(ESQUEMA_JSON_EXTRACCION_IA);
  });
});

describe("ExtractorIaError", () => {
  it("usa mensajes genéricos sin contenido ni clave", () => {
    const e = new ExtractorIaError("api");
    expect(e.codigo).toBe("api");
    expect(e.message).not.toMatch(/clave|key|token/i);
  });
});
