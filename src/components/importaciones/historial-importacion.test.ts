import { describe, expect, it } from "vitest";
import type { OrdenCompraIntl } from "@/hooks/use-importaciones";
import { construirHistorialImportacion, resumirHistorial } from "./historial-importacion";

const hito = (tipo: string, fecha: string) => ({
  tipo,
  etiqueta: tipo,
  fecha,
  origen: "Manual",
  fuente: null,
  registradoPor: null,
  nota: null,
});
const orden = (
  extra: Record<string, unknown> = {},
  lote: Record<string, unknown> = {},
): OrdenCompraIntl =>
  ({
    numeroOrden: "IMP-2026-018",
    fechaOrden: "2026-10-01",
    proveedorExtranjero: "ACME",
    fechaRequeridaLlegada: null,
    documentos: [],
    pagos: [],
    novedades: [],
    lotes: [
      {
        blAwb: "BL1",
        naviera: "WAN HAI",
        puertoDestino: "Buenaventura",
        buque: null,
        fechaLlegadaEstimada: "2026-12-01",
        hitos: [hito("EMBARQUE_REAL", "2026-11-05"), hito("LLEGADA_PUERTO", "2026-12-08")],
        documentos: [],
        expediente: null,
        ...lote,
      },
    ],
    ...extra,
  }) as unknown as OrdenCompraIntl;
const ahora = new Date("2026-12-09T12:00:00Z");
const buscar = (h: ReturnType<typeof construirHistorialImportacion>, t: RegExp) =>
  h.find((x) => t.test(x.titulo));

describe("construirHistorialImportacion", () => {
  it("retraso de llegada frente a la ETA: tercero (naviera), con su criterio", () => {
    const r = buscar(construirHistorialImportacion(orden(), ahora), /de retraso frente a la ETA/);
    expect(r).toMatchObject({
      categoria: "Retraso",
      nivel: "problema",
      responsable: "Tercero",
      quien: "WAN HAI",
    });
    expect(r?.titulo).toContain("7 días");
    expect(r?.base).toMatch(/naviera/i);
  });
  it("llegada a tiempo no cuenta como problema", () => {
    const h = construirHistorialImportacion(
      orden({}, { fechaLlegadaEstimada: "2026-12-09" }),
      ahora,
    );
    expect(buscar(h, /a tiempo/)?.nivel).toBe("ok");
  });
  it("sin DIM tras la llegada y sin BL/factura: documento faltante con su emisor", () => {
    const h = construirHistorialImportacion(orden(), ahora);
    expect(buscar(h, /Sin DIM/)).toMatchObject({
      categoria: "Documento",
      responsable: "Por determinar",
    });
    expect(buscar(h, /Falta el BL/)).toMatchObject({ responsable: "Tercero", quien: "WAN HAI" });
    expect(buscar(h, /Falta la factura comercial/)).toMatchObject({
      responsable: "Tercero",
      quien: "ACME",
    });
  });
  it("pagos: vencido y pagado tarde son de Ricol; pagado a tiempo es ok", () => {
    const pago = (o: Record<string, unknown>) => ({
      concepto: "Flete",
      valor: 1000,
      moneda: "COP",
      responsable: null,
      createdAt: "2026-11-01",
      ...o,
    });
    const h = construirHistorialImportacion(
      orden({
        pagos: [
          pago({ estado: "Pendiente", fechaVencimiento: "2026-12-01", fechaPago: null }),
          pago({ estado: "Pagado", fechaVencimiento: "2026-11-10", fechaPago: "2026-11-15" }),
          pago({ estado: "Pagado", fechaVencimiento: "2026-11-10", fechaPago: "2026-11-09" }),
          pago({ estado: "Anulado", fechaVencimiento: "2026-11-10", fechaPago: null }),
        ],
      }),
      ahora,
    );
    expect(buscar(h, /Pago vencido hace 8 días/)).toMatchObject({
      responsable: "Ricol",
      nivel: "problema",
    });
    expect(buscar(h, /Pagado con 5 días de retraso/)?.responsable).toBe("Ricol");
    expect(h.filter((x) => x.categoria === "Pago")).toHaveLength(3);
  });
  it("novedades: el origen registrado decide el responsable", () => {
    const n = (origen: string, estado = "Abierta") => ({
      tipo: "Retraso",
      descripcion: "x",
      origen,
      responsable: null,
      prioridad: "Alta",
      estado,
      fechaDeteccion: "2026-11-20",
      fechaResolucion: null,
    });
    const h = construirHistorialImportacion(
      orden({ novedades: [n("Interno"), n("Externo"), n("PorDeterminar", "Resuelta")] }),
      ahora,
    );
    expect(h.filter((x) => x.categoria === "Novedad").map((x) => x.responsable)).toEqual([
      "Ricol",
      "Tercero",
      "Por determinar",
    ]);
  });
  it("va en orden cronológico y el resumen cuenta solo problemas y alertas", () => {
    const h = construirHistorialImportacion(orden(), ahora);
    const fechas = h.map((x) => (x.fecha as string).slice(0, 10));
    expect([...fechas].sort()).toEqual(fechas);
    const r = resumirHistorial(h);
    expect(r.retrasos).toBe(1);
    expect(r.porResponsable.Tercero).toBeGreaterThan(0);
  });
});
