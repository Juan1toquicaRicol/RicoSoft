import { describe, expect, it } from "vitest";
import { lineasActualizacion } from "./resumen-actualizacion";

const base = {
  ia: { estado: "ok", procesados: 3, ok: 2, errores: 1 },
  tracking: { estado: "ok", sincronizados: 2, errores: 0, cambiosEta: 1 },
};

describe("lineasActualizacion", () => {
  it("sin datos no muestra nada", () => {
    expect(lineasActualizacion(null)).toEqual([]);
    expect(lineasActualizacion(undefined)).toEqual([]);
  });

  it("resume IA y tracking con conteos", () => {
    expect(lineasActualizacion(base)).toEqual([
      "IA: 2 documentos leídos, 1 con error.",
      "Tracking marítimo: 2 embarques sincronizados, 1 con nueva fecha de llegada.",
    ]);
  });

  it("explica por qué no se actualizó cada parte", () => {
    const l = lineasActualizacion({
      ia: { estado: "apagada", procesados: 0, ok: 0, errores: 0 },
      tracking: { estado: "sin_embarques", sincronizados: 0, errores: 0, cambiosEta: 0 },
    });
    expect(l[0]).toBe("IA: apagada.");
    expect(l[1]).toContain("no hay embarques en camino");
    expect(
      lineasActualizacion({ ...base, ia: { ...base.ia, estado: "ok", procesados: 0 } })[0],
    ).toBe("IA: no hay documentos pendientes de leer.");
    expect(
      lineasActualizacion({ ...base, tracking: { ...base.tracking, estado: "bloqueada" } })[1],
    ).toContain("simulado");
    expect(
      lineasActualizacion({
        ia: { ...base.ia, estado: "sin_permiso" },
        tracking: { ...base.tracking, estado: "sin_permiso" },
      }),
    ).toEqual([
      "IA: tu rol no puede leer documentos con IA.",
      "Tracking marítimo: tu rol no puede sincronizarlo.",
    ]);
  });

  it("singular cuando es uno", () => {
    const l = lineasActualizacion({
      ia: { estado: "ok", procesados: 1, ok: 1, errores: 0 },
      tracking: { estado: "ok", sincronizados: 1, errores: 0, cambiosEta: 0 },
    });
    expect(l).toEqual(["IA: 1 documento leído.", "Tracking marítimo: 1 embarque sincronizado."]);
  });
});
