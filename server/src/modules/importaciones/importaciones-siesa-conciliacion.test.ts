import { describe, expect, it } from "vitest";
import type { DocumentoImportacionSiesa } from "../integraciones-siesa/siesa-importaciones.service";
import { compararLoteConSiesa, puntajeCandidato } from "./importaciones-siesa-conciliacion";

const doc = (over: Partial<DocumentoImportacionSiesa> = {}): DocumentoImportacionSiesa => ({
  rowId: 1,
  numero: "IMP-413",
  referenciaImportacion: "1629",
  fecha: "2026-11-30",
  fechaEmbarque: "2026-11-01",
  fechaArribo: "2026-11-28",
  estado: "COSTOS_PROCESADOS",
  lineas: [
    {
      movtoRowId: 1,
      itemRowId: 10,
      referencia: "OL100SA",
      descripcion: "OLEFINA",
      cantidadImportada: 1000,
      cantidadFacturada: 0,
      cantidadNacionalizada: 0,
      cantidadEntrada: 0,
      ordenCompra: "CIR-1629",
    },
  ],
  ...over,
});
const items = [{ id: "i1", descripcion: "OLEFINA", itemRowId: 10, cantidad: 1000 }];

describe("compararLoteConSiesa", () => {
  it("sin entrada en Siesa y arribo vencido -> alerta, sin sugerencia", () => {
    const r = compararLoteConSiesa(
      items,
      [
        {
          itemId: "i1",
          cantidad: 1000,
          recibida: 0,
          conciliada: 0,
          documentoSiesa: null,
          actualizadoEn: "t",
        },
      ],
      doc(),
      "2026-12-07",
    );
    expect(r.lineas[0].sugerencia).toBeNull();
    expect(r.lineas[0].diferencias).toEqual([]);
    expect(r.alertas[0]).toContain("Debió llegar el 2026-11-28");
  });

  it("Siesa con entrada mayor a lo conciliado -> sugiere recibida, conciliada y documento", () => {
    const d = doc({ estado: "CUMPLIDO" });
    d.lineas[0].cantidadEntrada = 1000;
    d.lineas[0].cantidadNacionalizada = 1000;
    const r = compararLoteConSiesa(
      items,
      [
        {
          itemId: "i1",
          cantidad: 1000,
          recibida: 400,
          conciliada: 0,
          documentoSiesa: null,
          actualizadoEn: "t",
        },
      ],
      d,
      "2026-12-07",
    );
    expect(r.lineas[0].sugerencia).toEqual({
      cantidad: 1000,
      recibida: 1000,
      conciliada: 1000,
      documentoSiesa: "IMP-413",
    });
    expect(r.alertas).toEqual([]);
  });

  it("sin asignación previa sugiere la cantidad importada, sin superar lo ordenado", () => {
    const d = doc({ estado: "CUMPLIDO" });
    d.lineas[0].cantidadEntrada = 1000;
    const r = compararLoteConSiesa(items, [], d, "2026-12-07");
    expect(r.lineas[0].sugerencia?.cantidad).toBe(1000);
    const grande = doc();
    grande.lineas[0].cantidadImportada = 5000;
    grande.lineas[0].cantidadEntrada = 5000;
    const r2 = compararLoteConSiesa(items, [], grande, "2026-12-07");
    expect(r2.lineas[0].sugerencia).toBeNull();
    expect(r2.lineas[0].diferencias.join(" ")).toContain("supera");
  });

  it("RicoSoft concilia más de lo que Siesa registró -> diferencia, sin sugerencia", () => {
    const r = compararLoteConSiesa(
      items,
      [
        {
          itemId: "i1",
          cantidad: 1000,
          recibida: 1000,
          conciliada: 1000,
          documentoSiesa: "X",
          actualizadoEn: "t",
        },
      ],
      doc(),
      "2026-12-07",
    );
    expect(r.lineas[0].sugerencia).toBeNull();
    expect(r.lineas[0].diferencias.join(" ")).toContain("solo registra entrada de 0");
  });

  it("ítem de Siesa sin vincular en la orden y asignación que Siesa no trae", () => {
    const r = compararLoteConSiesa(
      [{ id: "i2", descripcion: "OTRO", itemRowId: 99, cantidad: 10 }],
      [
        {
          itemId: "i2",
          cantidad: 10,
          recibida: 0,
          conciliada: 0,
          documentoSiesa: null,
          actualizadoEn: "t",
        },
      ],
      doc(),
      "2026-12-07",
    );
    const sinVincular = r.lineas.find((l) => l.itemRowId === 10)!;
    expect(sinVincular.itemId).toBeNull();
    expect(sinVincular.diferencias[0]).toContain("no está vinculado");
    const faltante = r.lineas.find((l) => l.itemRowId === 99)!;
    expect(faltante.diferencias[0]).toContain("no incluye este ítem");
  });

  it("documento anulado genera alerta", () => {
    expect(
      compararLoteConSiesa(items, [], doc({ estado: "ANULADO" }), "2026-12-07").alertas,
    ).toContain("El documento está anulado en Siesa.");
  });
});

describe("puntajeCandidato", () => {
  it("cuenta ítems en común y cantidades compatibles", () => {
    const p = puntajeCandidato([10], new Map([[10, 1000]]), doc());
    expect(p).toEqual({ enComun: 1, cantidadesCoinciden: 1 });
    expect(puntajeCandidato([77], new Map(), doc())).toEqual({
      enComun: 0,
      cantidadesCoinciden: 0,
    });
  });
});
