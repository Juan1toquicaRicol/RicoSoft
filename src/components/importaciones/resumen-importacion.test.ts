import { describe, expect, it } from "vitest";
import type { OrdenCompraIntl } from "@/hooks/use-importaciones";
import {
  costoTotalImportacion,
  datosEmbarque,
  facturaDelPago,
  indicadoresImportacion,
  numeroDeDocumento,
  puntosDeRevision,
} from "./resumen-importacion";

const hito = (tipo: string, fecha: string) => ({
  tipo,
  etiqueta: tipo,
  fecha,
  origen: "Manual",
  fuente: null,
  registradoPor: null,
  nota: null,
});
const orden = (lote: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  ({
    fechaOrden: "2026-11-01",
    fechaRequeridaLlegada: null,
    items: [{ pesoKg: 100 }, { pesoKg: 50 }],
    documentos: [{ origen: "correo" }, { origen: null }],
    pagos: [
      { estado: "Pagado", valor: 1000, moneda: "COP" },
      { estado: "Pendiente", valor: 500, moneda: "COP" },
      { estado: "Anulado", valor: 9, moneda: "COP" },
    ],
    lotes: [
      {
        blAwb: "B",
        contenedores: [{ numero: "A" }, { numero: "B" }],
        contenedor: null,
        fechaEmbarque: null,
        hitos: [hito("EMBARQUE_REAL", "2026-11-10")],
        documentos: [{ tipo: "x" }],
        expediente: { documentos: { dim: { nombre: "d" }, facturaComercial: null } },
        ...lote,
      },
    ],
    ...extra,
  }) as unknown as OrdenCompraIntl;
const ahora = new Date("2026-12-09T12:00:00Z");
const pick = (r: ReturnType<typeof indicadoresImportacion>, e: string) =>
  r.find((x) => x.etiqueta === e);

describe("indicadoresImportacion", () => {
  it("calcula días, tránsito, embarques, documentos, pagos y mercancía", () => {
    const r = indicadoresImportacion(orden(), ahora);
    expect(pick(r, "Días desde la orden")?.valor).toBe("38");
    expect(pick(r, "Días en tránsito")?.valor).toBe("29");
    expect(pick(r, "Embarques")).toMatchObject({ valor: "1", detalle: "2 contenedores" });
    expect(pick(r, "Documentos")).toMatchObject({
      valor: "4",
      detalle: "1 recibido(s) por correo",
    });
    expect(pick(r, "Pagos")?.valor).toBe("1/2");
    expect(pick(r, "Mercancía")).toMatchObject({ valor: "2 ítems" });
  });
  it("con llegada registrada muestra la duración del tránsito", () => {
    const r = indicadoresImportacion(
      orden({ hitos: [hito("EMBARQUE_REAL", "2026-11-10"), hito("LLEGADA_PUERTO", "2026-12-08")] }),
      ahora,
    );
    expect(pick(r, "Duración del tránsito")?.valor).toBe("28");
    expect(pick(r, "Días en tránsito")).toBeUndefined();
  });
  it("sin embarque no inventa el tránsito", () => {
    expect(
      pick(indicadoresImportacion(orden({ hitos: [] }), ahora), "Días en tránsito"),
    ).toBeUndefined();
  });
});

describe("numeroDeDocumento", () => {
  it("interpreta los formatos impresos en los documentos", () => {
    expect(numeroDeDocumento("27.831.36")).toBe(27831.36);
    expect(numeroDeDocumento("43,147.50")).toBe(43147.5);
    expect(numeroDeDocumento("48.400.000")).toBe(48400000);
    expect(numeroDeDocumento("53,55")).toBe(53.55);
    expect(numeroDeDocumento("14475.00")).toBe(14475);
    expect(numeroDeDocumento("")).toBeNull();
    expect(numeroDeDocumento(undefined)).toBeNull();
  });
});

describe("puntosDeRevision", () => {
  const doc = (clasificacion: string, datos: Record<string, string>) => ({
    datosExtraidos: { clasificacion, legible: true, datos },
  });
  const base = {
    formaPago: "Crédito 60 días",
    trmPactada: 3450,
    valorEstimadoTotal: 93_926_250,
    items: [{ cantidad: 82500, valorUnitarioFob: 0.33 }],
    documentos: [
      doc("Factura comercial", {
        "Condición de pago": "TT 100% against scanned of original BL",
        "Flete (USD)": "15,300.0",
        "FOB (USD)": "27,831.36",
      }),
      doc("Declaración de importación", {
        "Tasa de cambio": "3.517.43",
        "Valor aduana (USD)": "43.655.00",
      }),
      doc("Certificado de fletes", { "Flete total (USD)": "14475.00" }),
    ],
  };
  it("detecta las diferencias de IMP-2026-018", () => {
    const p = puntosDeRevision(base as unknown as OrdenCompraIntl);
    expect(p).toHaveLength(5);
    expect(p[0]).toMatch(/contra BL/);
    expect(p[1]).toMatch(/3\.517,43.*\+2,0%/);
    expect(p[2]).toMatch(/Flete/);
    expect(p[3]).toMatch(/FOB/);
    expect(p[4]).toMatch(/aduana/);
  });
  it("muestra discrepancias y revisiones pedidas por la IA como puntos de revisión", () => {
    const conIa = {
      ...base,
      documentos: [
        {
          nombreOriginal: "bl.pdf",
          datosExtraidos: {
            clasificacion: "Certificado de fletes",
            legible: true,
            datos: {},
            extraccion_ia: {
              estado: "ok",
              discrepancias: [{ campo: "bl", reglas: "MAEU123456", ia: "MSCU999999" }],
              resultado: {
                evidencia_y_confianza: { requiere_revision_humana: true, motivo_revision: null },
              },
            },
          },
        },
        {
          nombreOriginal: "dim.pdf",
          datosExtraidos: {
            clasificacion: "Otros",
            legible: true,
            datos: {},
            extraccion_ia: {
              estado: "ok",
              discrepancias: [],
              resultado: {
                evidencia_y_confianza: {
                  requiere_revision_humana: true,
                  motivo_revision: "Señales de atribución sin confirmar (fecha_comprometida).",
                },
              },
            },
          },
        },
        {
          nombreOriginal: "fallo.pdf",
          datosExtraidos: {
            clasificacion: "Otros",
            legible: true,
            datos: {},
            extraccion_ia: { estado: "error", intentos: 1, codigo: "api" },
          },
        },
      ],
    };
    const p = puntosDeRevision(conIa as unknown as OrdenCompraIntl);
    expect(p.some((x) => x.startsWith("bl.pdf: la IA y las reglas no coinciden en bl"))).toBe(true);
    expect(
      p.some((x) => x.startsWith("dim.pdf: la IA pide revisión humana: Señales de atribución")),
    ).toBe(true);
    expect(p.some((x) => x.includes("fallo.pdf"))).toBe(false);
  });
  it("no marca nada si todo concuerda o no hay documentos leídos", () => {
    expect(puntosDeRevision({ ...base, documentos: [] } as unknown as OrdenCompraIntl)).toEqual([]);
    const igual = {
      ...base,
      formaPago: "Contado",
      trmPactada: 3517.43,
      valorEstimadoTotal: 153_000_000,
      items: [{ cantidad: 1, valorUnitarioFob: 27831.36 }],
      documentos: [
        doc("Factura comercial", { "Flete (USD)": "14,475.00", "FOB (USD)": "27,831.36" }),
        doc("Declaración de importación", {
          "Tasa de cambio": "3.517.43",
          "Valor aduana (USD)": "43.655.00",
        }),
        doc("Certificado de fletes", { "Flete total (USD)": "14475.00" }),
      ],
    };
    expect(puntosDeRevision(igual as unknown as OrdenCompraIntl)).toEqual([]);
  });
});

describe("costoTotalImportacion", () => {
  const doc = (clasificacion: string, datos: Record<string, string>) => ({
    datosExtraidos: { clasificacion, legible: true, datos },
  });
  const o = {
    moneda: "USD",
    trmPactada: 3450,
    items: [{ cantidad: 82500, valorUnitarioFob: 0.33 }],
    pagos: [
      { estado: "Pagado", moneda: "COP", concepto: "Pago a Agencia Aduanas Ag", valor: 48_400_000 },
    ],
    documentos: [
      doc("Declaración de importación", {
        "Tasa de cambio": "3.517.43",
        "Valor aduana (USD)": "43.655.00",
        "Arancel a pagar (COP)": "7.678.000",
        "IVA a pagar (COP)": "30.634.000",
      }),
      doc("Nota de cobro naviera", { "Total a pagar (COP)": "3,600,000.00" }),
    ],
  };
  it("suma lo documentado y avisa del pago de agencia que no se cuenta", () => {
    const c = costoTotalImportacion(o as unknown as OrdenCompraIntl)!;
    expect(c.lineas.map((l) => l.concepto)).toEqual([
      "Mercancía, flete y seguro",
      "Arancel",
      "IVA",
      "Nota de cobro naviera",
    ]);
    expect(Math.round(c.total)).toBe(
      Math.round(43655 * 3517.43) + 7_678_000 + 30_634_000 + 3_600_000,
    );
    expect(c.notas[0]).toMatch(/agencia/);
  });
  it("sin DIM estima la mercancía con FOB × TRM pactada y lo advierte", () => {
    const c = costoTotalImportacion({
      ...o,
      documentos: [],
      pagos: [],
    } as unknown as OrdenCompraIntl)!;
    expect(c.total).toBeCloseTo(82500 * 0.33 * 3450, 0);
    expect(c.notas[0]).toMatch(/Aún sin DIM/);
  });
  it("sin datos devuelve null", () => {
    expect(
      costoTotalImportacion({
        ...o,
        documentos: [],
        items: [],
        pagos: [],
      } as unknown as OrdenCompraIntl),
    ).toBeNull();
  });
});

describe("datosEmbarque", () => {
  it("con recepción en planta muestra la llegada real a Ricol y no la estimada", () => {
    const o = orden({
      hitos: [hito("LLEGADA_PUERTO", "2026-12-06"), hito("RECEPCION_PLANTA", "2026-12-10")],
    });
    const filas = Object.fromEntries(
      datosEmbarque(o.lotes[0], o, ahora).flatMap((g) =>
        g.filas.map((f) => [f.etiqueta, f] as const),
      ),
    );
    expect(filas["Llegada a Ricol"].valor).toBe("10 dic 2026");
    expect(filas["Llegada a Ricol estimada"]).toBeUndefined();
  });

  it("reúne fechas, tránsito, contenedores y datos de la DIM del embarque", () => {
    const o = orden(
      {
        blAwb: "100GX21391",
        fechaLlegadaEstimada: "2026-12-07",
        booking: null,
        forwarder: null,
        hitos: [hito("EMBARQUE_REAL", "2026-10-28"), hito("LLEGADA_PUERTO", "2026-12-06")],
        contenedores: [{ numero: "FYCU7123098", ultimoEvento: null }],
      },
      {
        documentos: [
          {
            nombreOriginal: "dim.pdf",
            datosExtraidos: {
              clasificacion: "Declaración de importación",
              legible: true,
              datos: {
                "Documento de transporte (BL)": "100GX21391",
                "Número de aceptación": "352026000893345",
                "Fecha de aceptación": "2026-12-09",
                "Peso bruto (kg)": "84.150.00",
                "Peso neto (kg)": "82.500.00",
                "Agencia de aduanas": "AGEM ADUANA",
                "DO de la agencia": "950126-1115",
              },
            },
          },
        ],
      },
    );
    const filas = Object.fromEntries(
      datosEmbarque(o.lotes[0], o, ahora).flatMap((g) =>
        g.filas.map((f) => [f.etiqueta, f] as const),
      ),
    );
    expect(filas["Llegada a Ricol estimada"]).toMatchObject({
      valor: "11 dic 2026",
      detalle: "Llegada a puerto + 5 días",
    });
    expect(filas["Tránsito"].valor).toBe("39 días");
    expect(filas["Llegada a puerto"].detalle).toBe("1 día antes de lo estimado");
    expect(filas["En puerto hace"].valor).toBe("3 días");
    expect(filas["Contenedores"]).toMatchObject({ valor: "1", lista: ["FYCU7123098"] });
    expect(filas["Peso bruto"].valor).toBe("84.150 kg");
    expect(filas["Peso neto"].valor).toBe("82.500 kg");
    expect(filas["DIM"]).toMatchObject({
      valor: "352026000893345",
      detalle: "Aceptada el 09 dic 2026",
    });
    expect(filas["Agencia de aduanas"]).toMatchObject({
      valor: "AGEM ADUANA",
      detalle: "DO 950126-1115",
    });
  });
});

describe("facturaDelPago", () => {
  const factura = (emisor: string, clasificacion = "Factura electrónica de venta") => ({
    nombreOriginal: "fv.pdf",
    origen: "correo",
    origenFecha: "2026-12-06T10:00:00.000Z",
    datosExtraidos: { clasificacion, legible: true, datos: { Emisor: emisor } },
  });
  it("relaciona el pago a la factura de Naves por nombre y usa la fecha del correo", () => {
    const docs = [factura("Naves S.A.S")] as unknown as OrdenCompraIntl["documentos"];
    expect(facturaDelPago("Pago a Naves S.A.", docs)).toEqual({
      nombre: "fv.pdf",
      fechaRecepcion: "2026-12-06T10:00:00.000Z",
    });
  });
  it("no adivina: sin coincidencia clara, sin correo o sin ser factura, devuelve null", () => {
    const docs = [factura("Naves S.A.S")] as unknown as OrdenCompraIntl["documentos"];
    expect(facturaDelPago("Pago a Agencia Aduanas Ag", docs)).toBeNull();
    const manual = [
      { ...factura("Naves S.A.S"), origen: null },
    ] as unknown as OrdenCompraIntl["documentos"];
    expect(facturaDelPago("Pago a Naves S.A.", manual)).toBeNull();
    const noFactura = [
      factura("Naves S.A.S", "Certificado de fletes"),
    ] as unknown as OrdenCompraIntl["documentos"];
    expect(facturaDelPago("Pago a Naves S.A.", noFactura)).toBeNull();
  });
});

describe("BL del embarque frente a Siesa", () => {
  const orden = (blAwb: string) =>
    ({
      observaciones: "IMPTA 1632 BL MAEU 200000046 CONT MRSU0000001",
      lotes: [{ blAwb }],
      documentos: [],
      items: [],
      pagos: [],
    }) as never;

  it("avisa si el embarque tiene otro BL y calla si es el mismo", () => {
    expect(puntosDeRevision(orden("280785177")).join(" ")).toContain("no coincide");
    expect(puntosDeRevision(orden("200000046")).join(" ")).not.toContain("no coincide");
    expect(puntosDeRevision(orden("MAEU200000046")).join(" ")).not.toContain("no coincide");
  });
});
