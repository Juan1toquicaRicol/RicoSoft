import { describe, expect, it } from "vitest";
import type { LoteImportacion, PagoImportacion } from "@/hooks/use-importaciones";
import {
  derivarSituacionEmbarque,
  contenedoresDelEmbarque,
  costosLeidosEmbarque,
  documentosDelEmbarque,
  resumenPagos,
  derivarAlertasEmbarque,
  ultimoCorreoDelEmbarque,
  entregaDetectadaPorIa,
  derivarChecklistEmbarque,
  derivarPendientesOrden,
  loteLlegoAPuerto,
} from "./seguimiento-derivado";

const AHORA = new Date("2026-12-09T15:00:00Z");

function lote(extra: Partial<LoteImportacion> = {}): LoteImportacion {
  return {
    id: "l1",
    ordenCompraId: "o1",
    blAwb: "BL123456",
    contenedor: "ABCU1234567",
    precinto: null,
    puertoOrigen: "Haiphong",
    puertoDestino: "Buenaventura",
    naviera: null,
    forwarder: null,
    booking: null,
    fechaEmbarque: null,
    fechaLlegadaEstimada: "2026-12-20T00:00:00.000Z",
    fechaLlegadaReal: null,
    estado: "En tránsito",
    buque: null,
    tracking: { variacionEtaDias: null } as LoteImportacion["tracking"],
    contenedores: [],
    expediente: null,
    costeos: [],
    ...extra,
  } as LoteImportacion;
}
const hito = (tipo: string, fecha = "2026-12-06T00:00:00.000Z") => ({
  tipo,
  etiqueta: tipo,
  fecha,
  origen: "Documento de correo",
  fuente: null,
  registradoPor: null,
  nota: null,
});
const expediente = (extra = {}) =>
  ({
    id: "e1",
    numeroDIM: null,
    fechaDIM: null,
    certificadoOrigenTlc: null,
    fechaLevante: null,
    estado: "En trámite",
    documentos: { dim: null, facturaComercial: null, certificadoOrigen: null },
    vistosBuenos: [],
    ...extra,
  }) as unknown as LoteImportacion["expediente"];

describe("loteLlegoAPuerto", () => {
  it("llegó por estado del lote o por el hito real (aunque el estado siga En tránsito)", () => {
    expect(loteLlegoAPuerto(lote())).toBe(false);
    expect(loteLlegoAPuerto(lote({ estado: "En puerto" }))).toBe(true);
    expect(loteLlegoAPuerto(lote({ hitos: [hito("LLEGADA_PUERTO")] as never }))).toBe(true);
  });
});

describe("derivarAlertasEmbarque", () => {
  it("en tránsito con ETA futura y contenedor no genera alertas", () => {
    expect(derivarAlertasEmbarque(lote(), AHORA)).toEqual([]);
  });

  it("ETA oficial vencida ≥3 días es alta; 1-2 días es media", () => {
    const alta = derivarAlertasEmbarque(
      lote({ fechaLlegadaEstimada: "2026-12-05T00:00:00.000Z" }),
      AHORA,
    );
    expect(alta[0]).toMatchObject({ nivel: "alta" });
    expect(alta[0].texto).toMatch(/hace 4 día/);
    const media = derivarAlertasEmbarque(
      lote({ fechaLlegadaEstimada: "2026-12-08T00:00:00.000Z" }),
      AHORA,
    );
    expect(media[0]).toMatchObject({ nivel: "media" });
  });

  it("sin ETA oficial avisa; con llegada registrada ya no exige ETA", () => {
    expect(derivarAlertasEmbarque(lote({ fechaLlegadaEstimada: null }), AHORA)[0].texto).toMatch(
      /Sin ETA oficial/,
    );
    const llego = lote({
      fechaLlegadaEstimada: null,
      hitos: [hito("LLEGADA_PUERTO")] as never,
      expediente: expediente(),
    });
    expect(derivarAlertasEmbarque(llego, AHORA).some((a) => /ETA/.test(a.texto))).toBe(false);
  });

  it("una ETA vencida deja de alertar cuando ya hay llegada real", () => {
    const l = lote({
      fechaLlegadaEstimada: "2026-12-01T00:00:00.000Z",
      hitos: [hito("LLEGADA_PUERTO")] as never,
      expediente: expediente(),
    });
    expect(derivarAlertasEmbarque(l, AHORA).some((a) => /ETA oficial/.test(a.texto))).toBe(false);
  });

  it("avisa el desvío del tracking ≥3 días (retraso media, adelanto info)", () => {
    const retraso = derivarAlertasEmbarque(
      lote({ tracking: { variacionEtaDias: 5 } as never }),
      AHORA,
    );
    expect(retraso[0]).toMatchObject({ nivel: "media" });
    const adelanto = derivarAlertasEmbarque(
      lote({ tracking: { variacionEtaDias: -4 } as never }),
      AHORA,
    );
    expect(adelanto[0]).toMatchObject({ nivel: "info" });
    expect(
      derivarAlertasEmbarque(lote({ tracking: { variacionEtaDias: 2 } as never }), AHORA),
    ).toEqual([]);
  });

  it("llegó a puerto sin DIM ni factura comercial: dos alertas; con DIM sin levante: informativa", () => {
    const sin = derivarAlertasEmbarque(lote({ estado: "En puerto", expediente: null }), AHORA);
    expect(sin.map((a) => a.texto).join(" ")).toMatch(/DIM/);
    expect(sin.map((a) => a.texto).join(" ")).toMatch(/factura comercial/);
    const conDim = derivarAlertasEmbarque(
      lote({
        estado: "En puerto",
        expediente: expediente({
          numeroDIM: "123",
          documentos: {
            dim: { nombre: "d.pdf" },
            facturaComercial: { nombre: "f.pdf" },
            certificadoOrigen: null,
          },
        }),
      }),
      AHORA,
    );
    expect(conDim).toEqual([
      { nivel: "info", texto: "DIM registrada: pendiente el levante aduanero." },
    ]);
  });

  it("con el expediente levantado no queda ninguna alerta de aduana", () => {
    const l = lote({
      estado: "Liberado pre-compra",
      expediente: expediente({
        estado: "Levantado",
        fechaLevante: "2026-12-08T00:00:00.000Z",
        numeroDIM: "1",
        documentos: {
          dim: { nombre: "d" },
          facturaComercial: { nombre: "f" },
          certificadoOrigen: null,
        },
      }),
    });
    expect(derivarAlertasEmbarque(l, AHORA)).toEqual([]);
  });
});

describe("derivarChecklistEmbarque", () => {
  it("marca presente solo lo que existe", () => {
    const l = lote({
      documentos: [{ tipo: "Certificado de fletes" }] as never,
      expediente: expediente({
        documentos: { dim: { nombre: "d" }, facturaComercial: null, certificadoOrigen: null },
      }),
    });
    const c = Object.fromEntries(derivarChecklistEmbarque(l).map((i) => [i.etiqueta, i.presente]));
    expect(c).toEqual({
      "BL/AWB": false,
      "Factura comercial": false,
      "Certificado de fletes": true,
      "Nota de cobro": false,
      DIM: true,
    });
  });
});

describe("derivarPendientesOrden", () => {
  const pago = (extra: Partial<PagoImportacion> = {}) =>
    ({
      id: "p1",
      concepto: "Agencia",
      estado: "Pendiente",
      fechaVencimiento: "2026-12-01T00:00:00.000Z",
      ...extra,
    }) as PagoImportacion;

  it("junta alertas de embarques (sin las informativas) y pagos pendientes vencidos, urgentes primero", () => {
    const r = derivarPendientesOrden(
      [lote({ fechaLlegadaEstimada: "2026-12-05T00:00:00.000Z" })],
      [
        pago(),
        pago({ id: "p2", estado: "Pagado" }),
        pago({ id: "p3", fechaVencimiento: "2026-12-20T00:00:00.000Z" }),
      ],
      AHORA,
    );
    expect(r).toHaveLength(2);
    expect(r.every((x) => x.nivel === "alta")).toBe(true);
    expect(r.map((x) => x.texto).join(" ")).toMatch(/BL BL123456/);
    expect(r.map((x) => x.texto).join(" ")).toMatch(/Pago vencido hace 8 día\(s\): Agencia/);
  });

  it("sin nada vencido no hay pendientes", () => {
    expect(derivarPendientesOrden([lote()], [pago({ estado: "Pagado" })], AHORA)).toEqual([]);
  });
});

describe("costos y contenedores del embarque", () => {
  const docs: Parameters<typeof documentosDelEmbarque>[1] = [
    {
      nombreOriginal: "cert.pdf",
      datosExtraidos: {
        clasificacion: "Certificado de fletes",
        datos: { BL: "bl 123456", "Flete total (USD)": "14475.00" },
      },
    },
    {
      nombreOriginal: "nota.pdf",
      datosExtraidos: {
        clasificacion: "Nota de cobro naviera",
        datos: {
          BL: "BL123456",
          "Total a pagar (COP)": "3,600,000.00",
          Contenedores: "ABCU1234567, WHSU2896274",
        },
      },
    },
    {
      nombreOriginal: "dim.pdf",
      datosExtraidos: {
        clasificacion: "Declaración de importación",
        datos: { "IVA a pagar (COP)": "9.000" },
        destinos: ["Expediente aduanero (BL BL123456) · DIM"],
      },
    },
    {
      nombreOriginal: "otra.pdf",
      datosExtraidos: {
        clasificacion: "Certificado de fletes",
        datos: { BL: "OTRO999", "Flete total (USD)": "1" },
      },
    },
    { nombreOriginal: "sin.pdf", datosExtraidos: null },
  ];

  it("separa los documentos del embarque por BL o por destino de archivo", () => {
    expect(documentosDelEmbarque(lote(), docs).map((d) => d.nombreOriginal)).toEqual([
      "cert.pdf",
      "nota.pdf",
      "dim.pdf",
    ]);
  });

  it("lista los costos leídos con su documento, sin operar con los valores", () => {
    const c = costosLeidosEmbarque(documentosDelEmbarque(lote(), docs));
    expect(c).toEqual([
      { concepto: "Flete", valor: "14475.00", moneda: "USD", documento: "cert.pdf" },
      {
        concepto: "Nota de cobro de la naviera",
        valor: "3,600,000.00",
        moneda: "COP",
        documento: "nota.pdf",
      },
      { concepto: "IVA (DIM)", valor: "9.000", moneda: "COP", documento: "dim.pdf" },
    ]);
  });

  it("une contenedores registrados y leídos de documentos, sin duplicar", () => {
    const l = lote({
      contenedor: "ABCU1234567",
      contenedores: [
        {
          id: "c",
          numero: "ABCU1234567",
          ultimoEvento: "LOADED",
          ultimoEventoFecha: null,
          eventos: [],
        },
      ],
    });
    const r = contenedoresDelEmbarque(l, documentosDelEmbarque(l, docs));
    expect(r).toEqual([
      { numero: "ABCU1234567", registrado: true, ultimoEvento: "LOADED" },
      { numero: "WHSU2896274", registrado: false, ultimoEvento: null },
    ]);
  });

  it("resume pagos por moneda ignorando anulados", () => {
    const p = (estado: string, valor: number, moneda = "COP") =>
      ({ estado, valor, moneda }) as PagoImportacion;
    expect(
      resumenPagos([
        p("Pagado", 100),
        p("Pendiente", 50),
        p("Anulado", 999),
        p("Pagado", 5, "USD"),
      ]),
    ).toEqual([
      { moneda: "COP", pagado: 100, pendiente: 50 },
      { moneda: "USD", pagado: 5, pendiente: 0 },
    ]);
  });
});

describe("derivarSituacionEmbarque", () => {
  const base = (extra: Partial<LoteImportacion> = {}): LoteImportacion =>
    ({
      id: "l",
      ordenCompraId: "o",
      blAwb: "BL1",
      contenedor: null,
      precinto: null,
      puertoOrigen: "Kaohsiung",
      puertoDestino: "Buenaventura",
      naviera: null,
      forwarder: null,
      booking: null,
      fechaEmbarque: null,
      fechaLlegadaEstimada: null,
      fechaLlegadaReal: null,
      estado: "En tránsito",
      buque: { nombre: "WAN HAI 372", imo: null, mmsi: null },
      tracking: {
        estado: "PENDIENTE",
        proveedor: null,
        ultimoError: null,
        ultimaSincronizacion: null,
        etaActual: null,
        variacionEtaDias: null,
        posicion: null,
      },
      contenedores: [],
      hitos: [],
      expediente: null,
      costeos: [],
      ...extra,
    }) as unknown as LoteImportacion;
  const hito = (tipo: string, fecha: string) =>
    ({
      tipo,
      etiqueta: tipo,
      fecha,
      origen: "Documento de correo",
      fuente: null,
      registradoPor: null,
      nota: null,
    }) as never;
  const ahora = new Date("2026-12-09T12:00:00Z");

  it("sin embarque: pendiente en origen", () => {
    expect(derivarSituacionEmbarque(base(), ahora).estado).toBe("Pendiente de embarque");
  });
  it("embarcado: en el mar con buque, días y ETA, sin inventar posición", () => {
    const s = derivarSituacionEmbarque(
      base({ hitos: [hito("EMBARQUE_REAL", "2026-11-20")], fechaLlegadaEstimada: "2026-12-15" }),
      ahora,
    );
    expect(s.estado).toBe("En tránsito marítimo");
    expect(s.ubicacion).toContain("Kaohsiung → Buenaventura");
    expect(s.detalle.join(" ")).toMatch(/WAN HAI 372.*Zarpó hace 19.*en 6 día/);
    expect(s.detalle.join(" ")).toContain("Sin posición en vivo");
  });
  it("posición simulada nunca se muestra", () => {
    const s = derivarSituacionEmbarque(
      base({
        hitos: [hito("EMBARQUE_REAL", "2026-11-20")],
        tracking: {
          estado: "ACTIVO",
          proveedor: "mock",
          posicion: { lat: 1, lon: 2, fecha: null, velocidadNudos: null, rumboGrados: null },
        } as never,
      }),
      ahora,
    );
    expect(s.detalle.join(" ")).not.toContain("Última posición");
  });
  it("llegó, inspección, levante y recepción", () => {
    expect(
      derivarSituacionEmbarque(base({ hitos: [hito("LLEGADA_PUERTO", "2026-12-08")] }), ahora),
    ).toMatchObject({ estado: "En puerto", ubicacion: "Buenaventura" });
    expect(
      derivarSituacionEmbarque(
        base({
          hitos: [hito("LLEGADA_PUERTO", "2026-12-08"), hito("INSPECCION_ADUANERA", "2026-12-09")],
        }),
        ahora,
      ).estado,
    ).toBe("En inspección aduanera");
    expect(
      derivarSituacionEmbarque(
        base({
          hitos: [hito("LLEGADA_PUERTO", "2026-12-08")],
          expediente: { estado: "Levantado", fechaLevante: "2026-12-09" } as never,
        }),
        ahora,
      ).estado,
    ).toContain("levante");
    expect(
      derivarSituacionEmbarque(base({ hitos: [hito("RECEPCION_PLANTA", "2026-12-12")] }), ahora)
        .ubicacion,
    ).toBe("En planta");
  });

  it("con el hito En tránsito hacia Ricol: estado, ubicación y fuente (documento y correo) visibles", () => {
    const nota =
      "Leído por IA de «COMODATO.pdf» · correo «Comodato 17658» de transportes@x.test 2026-12-09 · confianza 0.95";
    const h = {
      ...(hito("TRANSITO_HACIA_PLANTA", "2026-12-07") as object),
      origen: "Lectura IA",
      nota,
    };
    const s = derivarSituacionEmbarque(
      base({
        hitos: [hito("LLEGADA_PUERTO", "2026-12-06"), h as never],
        expediente: { estado: "Levantado", fechaLevante: "2026-12-09" } as never,
      }),
      ahora,
    );
    expect(s.estado).toBe("En tránsito hacia Ricol");
    expect(s.ubicacion).toContain("planta de Ricol");
    expect(s.detalle.join(" ")).toContain("Levante autorizado");
    expect(s.respaldo).toMatchObject({ fecha: "2026-12-07", origen: "Lectura IA", fuente: nota });
  });

  it("En tránsito hacia Ricol: informa los días en ruta y NO inventa un plazo ni un retraso", () => {
    const lote = base({ hitos: [hito("TRANSITO_HACIA_PLANTA", "2026-12-07")] });
    const s = derivarSituacionEmbarque(lote, new Date("2026-12-11T15:00:00Z"));
    expect(s.detalle.join(" ")).toContain("lleva 4 día(s) en ruta");
    expect(s.detalle.join(" ")).not.toMatch(/atraso|retraso|plazo|debe llegar/i);
    expect(
      derivarAlertasEmbarque(lote, new Date("2026-12-20T00:00:00Z")).some((a) =>
        /hacia planta|plazo/.test(a.texto),
      ),
    ).toBe(false);
  });

  it("la recepción en planta tiene prioridad sobre En tránsito hacia Ricol", () => {
    expect(
      derivarSituacionEmbarque(
        base({
          hitos: [
            hito("TRANSITO_HACIA_PLANTA", "2026-12-07"),
            hito("RECEPCION_PLANTA", "2026-12-12"),
          ],
        }),
        ahora,
      ).estado,
    ).toBe("Recibido en planta");
  });
});

describe("ultimoCorreoDelEmbarque", () => {
  const doc = (origenFecha: string | null, clasificacion: string) => ({
    nombreOriginal: "x.pdf",
    origenFecha,
    datosExtraidos: { clasificacion, datos: {} },
  });
  it("devuelve el correo más reciente e ignora documentos sin fecha de correo", () => {
    expect(
      ultimoCorreoDelEmbarque([
        doc("2026-12-07T10:00:00Z", "DIM"),
        doc("2026-12-09T13:00:00Z", "Comodato de contenedor"),
        doc(null, "Otro"),
      ]),
    ).toEqual({ fecha: "2026-12-09T13:00:00Z", clasificacion: "Comodato de contenedor" });
    expect(ultimoCorreoDelEmbarque([])).toBeNull();
  });
});

describe("entregaDetectadaPorIa", () => {
  const loteTransito = () =>
    lote({ hitos: [hito("TRANSITO_HACIA_PLANTA", "2026-12-07") as never] });
  const doc = (over: Record<string, unknown> = {}, datos: Record<string, unknown> = {}) => ({
    nombreOriginal: "POD.pdf",
    origenFecha: "2026-12-10T10:00:00Z",
    datosExtraidos: {
      clasificacion: "Otro",
      datos: {},
      extraccion_ia: {
        estado: "ok" as const,
        discrepancias: [],
        resultado: {
          datos_extraidos: {
            tipo_documento_transporte: "prueba_entrega",
            fecha_documento: "2026-12-10",
            bl: "BL123456",
            ...datos,
          },
          evidencia_y_confianza: {
            confianza: 0.95,
            requiere_revision_humana: false,
            motivo_revision: null,
          },
        },
        ...over,
      },
    },
  });

  it("detecta la entrega cuando se cumplen todas las condiciones", () => {
    expect(entregaDetectadaPorIa(loteTransito(), [doc() as never])).toMatchObject({
      fecha: "2026-12-10",
      documento: "POD.pdf",
      confianza: 0.95,
    });
  });

  it("no detecta si falta una condición: baja confianza, revisión, discrepancias, otro BL, fecha anterior o tipo distinto", () => {
    const malos = [doc({}, {})];
    expect(malos).toHaveLength(1);
    const casos = [
      doc({ estado: "error" }),
      doc({ discrepancias: [{ campo: "BL", reglas: "a", ia: "b" }] }),
      doc({}, { bl: "OTRO123456" }),
      doc({}, { fecha_documento: "2026-12-06" }),
      doc({}, { fecha_documento: "10/12/2026" }),
      doc({}, { tipo_documento_transporte: "comodato_contenedor" }),
    ];
    for (const c of casos) expect(entregaDetectadaPorIa(loteTransito(), [c as never])).toBeNull();
    const baja = doc() as never as {
      datosExtraidos: {
        extraccion_ia: { resultado: { evidencia_y_confianza: { confianza: number } } };
      };
    };
    baja.datosExtraidos.extraccion_ia.resultado.evidencia_y_confianza.confianza = 0.8;
    expect(entregaDetectadaPorIa(loteTransito(), [baja as never])).toBeNull();
  });

  it("no detecta sin tránsito hacia planta ni si ya hay recepción", () => {
    expect(entregaDetectadaPorIa(lote({}), [doc() as never])).toBeNull();
    const recibido = lote({
      hitos: [
        hito("TRANSITO_HACIA_PLANTA", "2026-12-07") as never,
        hito("RECEPCION_PLANTA", "2026-12-10") as never,
      ],
    });
    expect(entregaDetectadaPorIa(recibido, [doc() as never])).toBeNull();
  });
});
