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
