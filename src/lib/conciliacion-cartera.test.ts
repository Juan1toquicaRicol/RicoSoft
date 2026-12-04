import { describe, it, expect } from "vitest";
import {
  ESTADOS_SIESA_COPIA,
  OPCIONES_FILTRO_ESTADO_SIESA,
  esMonedaExtranjera,
  infoEstadoSiesa,
  numeroDocumento,
  textoResumenSincronizacion,
} from "./conciliacion-cartera";

describe("estados de la copia", () => {
  it("cada estado que devuelve el backend tiene etiqueta, descripción y tono", () => {
    for (const estado of [
      "ABIERTA",
      "CANCELADA",
      "SALDO_CERO",
      "FUERA_DEL_FILTRO",
      "NO_ENCONTRADA",
    ] as const) {
      const info = ESTADOS_SIESA_COPIA[estado];
      expect(info.etiqueta.length).toBeGreaterThan(0);
      expect(info.descripcion.length).toBeGreaterThan(0);
    }
  });

  it("distingue una factura cancelada (saldada) de una que ya no existe", () => {
    expect(infoEstadoSiesa("CANCELADA").etiqueta).toBe("Cancelada en SIESA");
    expect(infoEstadoSiesa("CANCELADA").tono).toBe("neutral");
    expect(infoEstadoSiesa("NO_ENCONTRADA").tono).toBe("danger");
  });

  it("un estado desconocido se muestra tal cual y en gris (nunca se inventa)", () => {
    expect(infoEstadoSiesa("RARO")).toMatchObject({ etiqueta: "RARO", tono: "neutral" });
  });

  it("el filtro ofrece todos los estados más 'Todas', empezando por las abiertas", () => {
    expect(OPCIONES_FILTRO_ESTADO_SIESA.map((o) => o.valor)).toEqual([
      "ABIERTA",
      "CANCELADA",
      "SALDO_CERO",
      "FUERA_DEL_FILTRO",
      "NO_ENCONTRADA",
      "TODAS",
    ]);
  });
});

describe("numeroDocumento", () => {
  it("une prefijo y consecutivo", () => {
    expect(numeroDocumento("FE", 1234)).toBe("FE-1234");
  });
  it("sin prefijo muestra solo el consecutivo", () => {
    expect(numeroDocumento(null, 22694)).toBe("22694");
    expect(numeroDocumento("  ", 7)).toBe("7");
  });
  it("sin nada muestra una raya, no un número inventado", () => {
    expect(numeroDocumento(null, null)).toBe("—");
    expect(numeroDocumento(undefined, undefined)).toBe("—");
  });
  it("respeta un consecutivo 0", () => {
    expect(numeroDocumento(null, 0)).toBe("0");
  });
});

describe("esMonedaExtranjera", () => {
  it("COP (en cualquier caso o con espacios) no es extranjera", () => {
    expect(esMonedaExtranjera("COP")).toBe(false);
    expect(esMonedaExtranjera(" cop ")).toBe(false);
  });
  it("USD sí lo es", () => {
    expect(esMonedaExtranjera("USD")).toBe(true);
  });
  it("sin moneda no se marca como extranjera", () => {
    expect(esMonedaExtranjera(null)).toBe(false);
    expect(esMonedaExtranjera("")).toBe(false);
  });
});

describe("textoResumenSincronizacion", () => {
  const base = {
    filasAbiertas: 1272,
    creadas: 0,
    actualizadas: 0,
    canceladas: 0,
    saldoCero: 0,
    fueraDelFiltro: 0,
    noEncontradas: 0,
  };

  it("sin cambios lo dice", () => {
    expect(textoResumenSincronizacion(base)).toBe("1272 facturas abiertas, sin cambios.");
  });
  it("lista solo lo que cambió", () => {
    expect(
      textoResumenSincronizacion({ ...base, creadas: 3, actualizadas: 1, canceladas: 2 }),
    ).toBe("1272 facturas abiertas (3 nuevas, 1 actualizada, 2 canceladas en SIESA).");
  });
  it("singular y plural", () => {
    expect(textoResumenSincronizacion({ ...base, filasAbiertas: 1, noEncontradas: 1 })).toBe(
      "1 factura abierta (1 no encontrada).",
    );
  });
});

import {
  infoAplicacion,
  infoClasificacion,
  infoObservacion,
  requiereNotaReflejo,
  textoCruce,
  validarReparto,
  puedeAgregarOtraFactura,
  valorInicialReparto,
} from "./conciliacion-cartera";

describe("clasificación, revisión y aplicación", () => {
  it("un sin clasificar es una advertencia, no un abono", () => {
    expect(infoClasificacion("NO_CLASIFICABLE").tono).toBe("warning");
    expect(infoClasificacion("ABONO_CIERTO").etiqueta).toBe("Abono");
    expect(infoClasificacion("DEBITO").tono).toBe("neutral");
  });
  it("una clasificación desconocida se muestra como advertencia (nunca como abono)", () => {
    expect(infoClasificacion("RARA")).toMatchObject({ etiqueta: "RARA", tono: "warning" });
  });
  it("los estados de la aplicación tienen etiqueta y los desconocidos se muestran tal cual", () => {
    expect(infoAplicacion("LISTA_PARA_SIESA").etiqueta).toBe("Lista para SIESA");
    expect(infoAplicacion("MARCADA_EN_SIESA").tono).toBe("warning");
    expect(infoAplicacion("X")).toMatchObject({ etiqueta: "X", tono: "neutral" });
  });
});

describe("observación del reflejo", () => {
  it("solo COINCIDE se verifica sin nota", () => {
    expect(requiereNotaReflejo("COINCIDE")).toBe(false);
    for (const o of [
      "PARCIAL",
      "SIN_BAJA",
      "SALDO_SUBIO",
      "BAJA_MAYOR",
      "CANCELADA_EN_SIESA",
      null,
      undefined,
    ]) {
      expect(requiereNotaReflejo(o)).toBe(true);
    }
  });
  it("cada observación tiene etiqueta y los problemas no se muestran como éxito", () => {
    expect(infoObservacion("COINCIDE").tono).toBe("success");
    expect(infoObservacion("SIN_BAJA").tono).toBe("warning");
    expect(infoObservacion("SALDO_SUBIO").tono).toBe("danger");
    expect(infoObservacion("RARA").etiqueta).toBe("RARA");
  });
});

describe("textoCruce", () => {
  it("describe el resultado de la sugerencia", () => {
    expect(textoCruce({ resultado: "UNICO", candidatos: 1 })).toBe("Sugerencia única");
    expect(textoCruce({ resultado: "AMBIGUO", candidatos: 3 })).toBe("3 candidatos");
    expect(textoCruce({ resultado: "NINGUNO", candidatos: 0 })).toBe("Sin sugerencia");
    expect(textoCruce(null)).toBe("—");
  });
});

describe("validarReparto", () => {
  it("un reparto válido deja el sobrante pendiente", () => {
    const r = validarReparto(1500000, [{ valor: 1000000, saldoPorConciliar: 1500000 }]);
    expect(r).toMatchObject({ ok: true, total: 1000000, sobrante: 500000, errores: [] });
  });
  it("repartido entre varias facturas", () => {
    const r = validarReparto(1000, [
      { valor: 600, saldoPorConciliar: 600 },
      { valor: 400, saldoPorConciliar: 900 },
    ]);
    expect(r).toMatchObject({ ok: true, total: 1000, sobrante: 0 });
  });
  it("sin facturas no es válido", () => {
    expect(validarReparto(1000, []).ok).toBe(false);
  });
  it("rechaza valores en cero, negativos o no numéricos", () => {
    for (const valor of [0, -5, Number.NaN]) {
      expect(validarReparto(1000, [{ valor, saldoPorConciliar: 1000 }]).ok).toBe(false);
    }
  });
  it("rechaza más de 2 decimales", () => {
    expect(validarReparto(1000, [{ valor: 10.005, saldoPorConciliar: 1000 }]).ok).toBe(false);
  });
  it("no deja aplicar más que el saldo por conciliar de la factura", () => {
    const r = validarReparto(5000, [{ valor: 600, saldoPorConciliar: 500 }]);
    expect(r.ok).toBe(false);
    expect(r.errores.join(" ")).toMatch(/saldo por conciliar/);
  });
  it("no deja repartir más que el pendiente del abono", () => {
    const r = validarReparto(1000, [
      { valor: 700, saldoPorConciliar: 700 },
      { valor: 400, saldoPorConciliar: 400 },
    ]);
    expect(r.ok).toBe(false);
    expect(r.errores.join(" ")).toMatch(/pendiente del abono/);
    expect(r.sobrante).toBe(-100);
  });
  it("compara en centavos", () => {
    const r = validarReparto(0.3, [
      { valor: 0.1, saldoPorConciliar: 0.1 },
      { valor: 0.2, saldoPorConciliar: 0.2 },
    ]);
    expect(r.ok).toBe(true);
    expect(r.sobrante).toBe(0);
  });
});

describe("puedeAgregarOtraFactura", () => {
  it("la primera factura siempre se puede relacionar", () => {
    expect(puedeAgregarOtraFactura(1000, [])).toBe(true);
    expect(puedeAgregarOtraFactura(0, [])).toBe(true);
  });

  it("otra factura solo si el pago es mayor que lo ya relacionado", () => {
    expect(puedeAgregarOtraFactura(1500, [1000])).toBe(true);
    expect(puedeAgregarOtraFactura(1000, [1000])).toBe(false); // igual: no sobra nada
    expect(puedeAgregarOtraFactura(800, [1000])).toBe(false); // menor
  });

  it("suma todas las facturas relacionadas y compara en centavos", () => {
    expect(puedeAgregarOtraFactura(1500, [600, 400])).toBe(true);
    expect(puedeAgregarOtraFactura(1000, [600, 400])).toBe(false);
    expect(puedeAgregarOtraFactura(0.3, [0.1, 0.2])).toBe(false);
  });
});

describe("valorInicialReparto", () => {
  it("lo que quede del abono sin pasar del saldo por conciliar", () => {
    expect(valorInicialReparto(1500, 1000)).toBe(1000);
    expect(valorInicialReparto(400, 1000)).toBe(400);
    expect(valorInicialReparto(0, 1000)).toBe(0);
    expect(valorInicialReparto(500, 0)).toBe(0);
  });
});
