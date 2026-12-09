import { describe, expect, it } from "vitest";
import {
  construirContextoConsultaIa,
  fechaHoyColombia,
  type DatosConsultaIa,
} from "./importaciones-consulta-ia-contexto";

const f = (s: string) => new Date(s);

function datos(over: Partial<DatosConsultaIa> = {}): DatosConsultaIa {
  return {
    orden: {
      numeroOrden: "IMP-2026-018",
      codigo: "IMP-2026-018",
      estado: "Confirmada",
      fechaOrden: f("2026-10-01"),
      incoterm: "FOB",
      lugarPactado: "Haiphong",
      proveedor: "MEGA PLAST",
      paisOrigen: "Vietnam",
      moneda: "USD",
      formaPago: "Transferencia",
      condicionPago: null,
      valorEstimadoTotal: 27831.36,
      fechaRequeridaLlegada: null,
      fechaEstimadaCierre: null,
      fechaCierre: null,
      responsable: "Ana",
      observaciones: null,
    },
    items: [
      {
        descripcion: "Resina",
        referencia: "R1",
        unidadMedida: "KG",
        cantidad: 82500,
        valorUnitarioFob: 0.34,
      },
    ],
    lotes: [
      {
        blAwb: "100GX21391",
        estado: "En puerto",
        naviera: "WAN HAI LINE",
        forwarder: null,
        booking: null,
        buque: "WAN HAI 372",
        puertoOrigen: "Haiphong",
        puertoDestino: "Buenaventura",
        fechaEmbarque: f("2026-10-28"),
        fechaLlegadaEstimada: f("2026-12-07"),
        fechaLlegadaReal: null,
        etaTrackingActual: null,
        estadoTracking: "PENDIENTE",
        contenedores: [{ numero: "FYCU7123098", ultimoEvento: null, ultimoEventoFecha: null }],
        hitos: [
          {
            tipo: "LLEGADA_PUERTO",
            fecha: f("2026-12-06"),
            origen: "Documento de correo",
            nota: null,
          },
        ],
        documentos: [
          {
            tipo: "Certificado de fletes",
            nombreOriginal: "100GX21391.pdf",
            createdAt: f("2026-12-09"),
          },
        ],
      },
    ],
    actividades: [],
    novedades: [],
    pagos: [
      {
        concepto: "Pago a Naves",
        valor: 53.55,
        moneda: "USD",
        estado: "Pagado",
        fechaVencimiento: null,
        fechaPago: f("2026-12-04"),
        observaciones: null,
      },
    ],
    documentos: [
      {
        nombreOriginal: "COMODATO.pdf",
        tipo: "Otros",
        origen: "correo",
        fecha: f("2026-12-09"),
        clasificacion: "Documento ilegible (OCR)",
        datos: {},
        destinos: [],
        ia: {
          estado: "ok",
          bl: "100GX21391",
          confianza: 0.95,
          requiereRevision: false,
          motivoRevision: null,
          discrepancias: [],
        },
      },
    ],
    historial: [
      {
        fecha: f("2026-12-06T15:00:00Z"),
        actor: "Sistema",
        accion: "Hito registrado",
        detalle: "Llegada a puerto",
        etapa: "Tránsito",
        origen: "Sistema",
        responsable: null,
      },
    ],
    auditoria: [
      {
        fecha: f("2026-12-09T19:00:00Z"),
        accion: "IMPORTACION_DOCUMENTO_ASOCIADO_IA",
        detalle: "Documento asociado",
      },
    ],
    ...over,
  };
}

const ahora = f("2026-12-10T03:00:00Z"); // 2026-12-09 22:00 en Colombia

describe("construirContextoConsultaIa", () => {
  it("incluye lo que la IA necesita para responder: orden, embarque, hitos, pagos, documentos e historial", () => {
    const t = construirContextoConsultaIa(datos(), ahora);
    for (const esperado of [
      "IMP-2026-018",
      "100GX21391",
      "WAN HAI LINE",
      "LLEGADA_PUERTO 2026-12-06",
      "Pago a Naves",
      "Pagado",
      "COMODATO.pdf",
      "IA propone BL 100GX21391 (confianza 95%)",
      "2026-12-06 15:00 · Sistema · Tránsito · Hito registrado — Llegada a puerto",
      "IMPORTACION_DOCUMENTO_ASOCIADO_IA",
    ]) {
      expect(t).toContain(esperado);
    }
  });

  it("usa la fecha de hoy de Colombia, no la UTC", () => {
    expect(fechaHoyColombia(ahora)).toBe("2026-12-09");
    expect(construirContextoConsultaIa(datos(), ahora)).toContain("Fecha de hoy: 2026-12-09");
  });

  it("deja claro cuando no hay datos en vez de omitir la sección", () => {
    const t = construirContextoConsultaIa(
      datos({ pagos: [], novedades: [], actividades: [] }),
      ahora,
    );
    expect(t).toContain("Sin pagos registrados.");
    expect(t).toContain("Sin novedades.");
  });

  it("marca las discrepancias y la revisión pendiente de la IA", () => {
    const t = construirContextoConsultaIa(
      datos({
        documentos: [
          {
            nombreOriginal: "a.pdf",
            tipo: "Otros",
            origen: "correo",
            fecha: f("2026-12-09"),
            clasificacion: "Certificado de fletes",
            datos: { BL: "X" },
            destinos: ["Embarque"],
            ia: {
              estado: "ok",
              bl: "X",
              confianza: 0.9,
              requiereRevision: true,
              motivoRevision: "Revisar fletes",
              discrepancias: [
                { campo: "fletes", reglas: "14475.00", ia: "VND 13175000.00, USD 14475.00" },
              ],
            },
          },
        ],
      }),
      ahora,
    );
    expect(t).toContain("pide revisión humana: Revisar fletes");
    expect(t).toContain("discrepancias con las reglas: fletes");
    expect(t).toContain("Quedó en: Embarque");
  });

  it("recorta valores largos y colapsa saltos de línea", () => {
    const largo = `linea1\nlinea2 ${"x".repeat(1000)}`;
    const t = construirContextoConsultaIa(
      datos({
        novedades: [
          {
            tipo: "Retraso",
            descripcion: largo,
            origen: "Externo",
            prioridad: "Alta",
            estado: "Abierta",
            responsable: null,
            fechaDeteccion: f("2026-12-01"),
            fechaResolucion: null,
          },
        ],
      }),
      ahora,
    );
    expect(t).toContain("linea1 linea2");
    expect(t).not.toContain("x".repeat(400));
    expect(t).toContain("…");
  });

  it("respeta el tope de tamaño conservando los eventos MÁS RECIENTES e indicando el recorte", () => {
    const historial = Array.from({ length: 500 }, (_, i) => ({
      fecha: new Date(Date.UTC(2026, 9, 1, 0, i)),
      actor: "Sistema",
      accion: `Evento número ${i}`,
      detalle: "d".repeat(200),
      etapa: "Orden",
      origen: "Sistema",
      responsable: null,
    }));
    const t = construirContextoConsultaIa(datos({ historial }), ahora, 20_000);
    expect(t.length).toBeLessThanOrEqual(20_500);
    expect(t).toContain("Evento número 499");
    expect(t).not.toContain("Evento número 0 ");
    expect(t).toMatch(/Se muestran los \d+ más recientes de 500/);
  });

  it("nunca incluye rutas de archivos ni evidencias (la entrada ni siquiera las trae)", () => {
    const t = construirContextoConsultaIa(datos(), ahora);
    expect(t).not.toMatch(/uploads|evidencia|\.\.\//i);
  });
});
