import { describe, expect, it } from "vitest";
import {
  condicionBusquedaCorreos,
  consultaListaCorreosSchema,
  escaparComodinesLike,
  ESTADOS_PROCESAMIENTO_CORREO,
  ordenamientoCorreos,
} from "./importaciones-bandeja-consulta";

const parsear = (query: Record<string, unknown>) => consultaListaCorreosSchema.safeParse(query);

describe("consultaListaCorreosSchema", () => {
  it("sin parámetros usa los valores por defecto (página 1, 25, fecha descendente)", () => {
    const r = parsear({});
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data).toMatchObject({ page: 1, pageSize: 25, sort: "fecha", order: "desc" });
      expect(r.data.q).toBeUndefined();
    }
  });

  it("acepta cada estado que el backend asigna", () => {
    for (const estado of ESTADOS_PROCESAMIENTO_CORREO) {
      expect(parsear({ estado }).success).toBe(true);
    }
  });

  it("rechaza MATCHEADO (ya no se asigna) y cualquier estado desconocido con un mensaje accionable", () => {
    for (const estado of ["MATCHEADO", "pendiente", "", "X"]) {
      const r = parsear({ estado });
      expect(r.success).toBe(false);
      if (!r.success) {
        expect(r.error.issues[0].message).toContain("Estado no reconocido");
        expect(r.error.issues[0].message).toContain("REQUIERE_REVISION");
      }
    }
  });

  it("q: recorta espacios y exige al menos 2 caracteres", () => {
    expect(parsear({ q: "  ab  " })).toMatchObject({ success: true, data: { q: "ab" } });
    expect(parsear({ q: "a" }).success).toBe(false);
    expect(parsear({ q: "   a   " }).success).toBe(false);
    expect(parsear({ q: "x".repeat(101) }).success).toBe(false);
    expect(parsear({ q: "x".repeat(100) }).success).toBe(true);
  });

  it("pageSize solo admite 25, 50 o 100", () => {
    for (const ok of ["25", "50", "100", 25]) expect(parsear({ pageSize: ok }).success).toBe(true);
    for (const mal of ["10", "0", "-25", "abc", "1000"])
      expect(parsear({ pageSize: mal }).success).toBe(false);
  });

  it("page debe ser un entero >= 1", () => {
    expect(parsear({ page: "3" })).toMatchObject({ success: true, data: { page: 3 } });
    for (const mal of ["0", "-1", "1.5", "abc", "100001"])
      expect(parsear({ page: mal }).success).toBe(false);
  });

  it("sort y order solo admiten valores conocidos", () => {
    for (const sort of ["fecha", "remitente", "estado", "responsable"])
      expect(parsear({ sort }).success).toBe(true);
    expect(parsear({ sort: "tenantId" }).success).toBe(false);
    expect(parsear({ order: "ASC" }).success).toBe(false);
    expect(parsear({ order: "asc" }).success).toBe(true);
  });

  it("leido solo admite true o false", () => {
    expect(parsear({ leido: "true" }).success).toBe(true);
    expect(parsear({ leido: "false" }).success).toBe(true);
    expect(parsear({ leido: "1" }).success).toBe(false);
  });

  it("un parámetro repetido (arreglo) se rechaza en vez de interpretarse", () => {
    expect(parsear({ q: ["ab", "cd"] }).success).toBe(false);
    expect(parsear({ estado: ["ERROR", "RESUELTO"] }).success).toBe(false);
  });

  it("un tenantId enviado por el cliente se ignora: no forma parte del resultado", () => {
    const r = parsear({ tenantId: "otra-empresa", q: "ab" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data).not.toHaveProperty("tenantId");
  });
});

describe("condicionBusquedaCorreos", () => {
  it("busca de forma parcial en los seis campos acordados y no incluye el cuerpo del correo", () => {
    const { OR } = condicionBusquedaCorreos("IMP-2026");
    expect(OR).toHaveLength(6);
    const texto = JSON.stringify(OR);
    for (const campo of ["asunto", "remitente", "nombre", "nit", "numeroOrden", "nombreOriginal"]) {
      expect(texto).toContain(`"${campo}"`);
    }
    expect(texto).not.toContain("cuerpoTexto");
    expect(texto.match(/"contains":"IMP-2026"/g)).toHaveLength(7);
  });

  it("no contiene ningún tenantId: el aislamiento lo aplica el controlador desde la sesión", () => {
    expect(JSON.stringify(condicionBusquedaCorreos("ab"))).not.toContain("tenantId");
  });
});

describe("escaparComodinesLike", () => {
  it("vuelve literales los comodines de LIKE de SQL Server (%, _ y [)", () => {
    expect(escaparComodinesLike("10%")).toBe("10[%]");
    expect(escaparComodinesLike("a_b")).toBe("a[_]b");
    expect(escaparComodinesLike("[x]")).toBe("[[]x]");
    expect(escaparComodinesLike("100%_[")).toBe("100[%][_][[]");
  });

  it("`]` no necesita escape: fuera de un conjunto es literal, y `[BL]` queda como texto literal", () => {
    expect(escaparComodinesLike("]")).toBe("]");
    expect(escaparComodinesLike("[BL]")).toBe("[[]BL]");
    expect(escaparComodinesLike("Factura [BL] 123")).toBe("Factura [[]BL] 123");
  });

  it("no altera el texto normal", () => {
    expect(escaparComodinesLike("IMP-2026 packing list")).toBe("IMP-2026 packing list");
  });

  it("la condición de búsqueda usa el texto escapado en los siete puntos de coincidencia", () => {
    const texto = JSON.stringify(condicionBusquedaCorreos("50%_"));
    expect(texto.match(/"contains":"50\[%\]\[_\]"/g)).toHaveLength(7);
    expect(texto).not.toContain('"contains":"50%_"');
  });
});

describe("ordenamientoCorreos", () => {
  it("el orden por defecto (fecha) desempata por id", () => {
    expect(ordenamientoCorreos("fecha", "desc")).toEqual([
      { fechaRecibido: "desc" },
      { id: "desc" },
    ]);
  });

  it("cualquier otro orden termina en un desempate estable por id", () => {
    for (const sort of ["remitente", "estado", "responsable"] as const) {
      const o = ordenamientoCorreos(sort, "asc");
      expect(o[o.length - 1]).toEqual({ id: "asc" });
    }
  });
});
