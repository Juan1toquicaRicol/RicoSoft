import { describe, expect, it, vi } from "vitest";
import type { EmailMessage } from "../../integrations/email/email-provider";
import { buscarHallazgosEnGmail } from "./importaciones-documentacion-gmail";

const orden = {
  codigo: "IMP-2026-041",
  numeroOrden: "IMP-2026-041",
  fechaOrden: new Date("2026-11-10T00:00:00Z"),
  proveedorExtranjero: "Shanghai Plastics Co",
};
const lotes = [{ blAwb: "MAEU123456", contenedor: null, booking: null }];

const PDF = (extra = "") => Buffer.from(`%PDF-1.4 ${extra}`);
const adj = (filename: string, mimeType: string, size = 2000, id = filename) => ({
  providerAttachmentId: id,
  filename,
  mimeType,
  size,
});

function mensaje(extra: Partial<EmailMessage> = {}): EmailMessage {
  return {
    messageId: "m1",
    providerMessageId: "g1",
    from: "ventas@shanghai.test",
    to: ["resp@ricol.com.co"],
    subject: "Shipping documents",
    date: new Date("2026-12-01T10:00:00Z"),
    bodyText: null,
    bodyHtml: null,
    attachments: [],
    ...extra,
  };
}

// Extractor que no encuentra campos: la concordancia sale del asunto/nombre/texto.
const extractor = {
  nombre: "fake",
  puedeProcesar: (m: string) => m === "text/plain" || m === "application/pdf",
  extraer: vi.fn(async () => ({ motorUsado: "fake", campos: [] })),
};

const CERTIFICADO = `EMPRESA S.A.S certifica a solicitud del cliente que los consignatarios en el BL MAEU123456,
pagaron flete por la motonave MAR UNO con el viaje 12E, con fecha estimada de arribo 07 de December de 2026 , y fecha real de arribo 06 de December de 2026 arribando a puerto de BUENAVENTURA a bordo
del buque. VND 1.000.000, USD 14475.00 flete total.`;

function proveedorCon(mensajes: EmailMessage[], contenidos: Record<string, Buffer>) {
  return {
    buscarMensajes: vi.fn().mockResolvedValue(mensajes),
    getAttachmentContent: vi.fn(async (_m: string, id: string) => contenidos[id] ?? PDF(id)),
  };
}

describe("buscarHallazgosEnGmail · adjuntos de la importación", () => {
  it("devuelve como candidato el PDF de un correo que menciona la importación, con su análisis", async () => {
    const proveedor = proveedorCon(
      [
        mensaje({
          subject: "BL MAEU123456 documentos",
          attachments: [adj("certificado.pdf", "application/pdf")],
        }),
      ],
      { "certificado.pdf": PDF("cert") },
    );
    const r = await buscarHallazgosEnGmail("resp@ricol.com.co", orden, lotes, {
      crearProveedor: () => proveedor,
      extractor,
      leerTextoPdf: async () => CERTIFICADO,
    });
    expect(r!.adjuntos).toHaveLength(1);
    const a = r!.adjuntos[0];
    expect(a.nombre).toBe("certificado.pdf");
    expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(a.analisis?.clasificacion).toBe("Certificado de fletes");
    expect(a.analisis?.datos["Arribo estimado"]).toBe("2026-12-07");
    // Los datos leídos del PDF también alimentan los hallazgos (ETA, puerto).
    const hallazgos = r!.grupos.flatMap((g) => g.hallazgos.map((h) => `${h.campo}:${h.valor}`));
    expect(hallazgos).toContain("eta:2026-12-07");
    expect(hallazgos).toContain("puertoDestino:Buenaventura");
  });

  it("un PDF de un correo que no menciona la importación no se adjunta si su propio texto tampoco", async () => {
    const proveedor = proveedorCon(
      [
        mensaje({
          subject: "Catálogo general",
          bodyText: "Shanghai Plastics Co envía catálogo",
          attachments: [adj("otro.pdf", "application/pdf")],
        }),
      ],
      {},
    );
    const r = await buscarHallazgosEnGmail("resp@ricol.com.co", orden, lotes, {
      crearProveedor: () => proveedor,
      extractor,
      leerTextoPdf: async () =>
        "Catálogo de productos de la empresa para todos los clientes del mundo entero",
    });
    expect(r!.adjuntos).toHaveLength(0);
    expect(r!.omitidos.map((o) => o.nombre)).toEqual(["otro.pdf"]);
    expect(r!.omitidos[0].motivo).toMatch(/No menciona esta importación/);
  });

  it("un PDF cuyo contenido trae el BL se adjunta aunque el correo no lo diga", async () => {
    const proveedor = proveedorCon(
      [mensaje({ subject: "Adjunto", attachments: [adj("doc.pdf", "application/pdf")] })],
      {},
    );
    const r = await buscarHallazgosEnGmail("resp@ricol.com.co", orden, lotes, {
      crearProveedor: () => proveedor,
      extractor,
      leerTextoPdf: async () => CERTIFICADO,
    });
    expect(r!.adjuntos).toHaveLength(1);
  });

  it("acepta Excel/Word sin análisis, omite tipos no permitidos (zip) y no lista firmas de correo", async () => {
    const proveedor = proveedorCon(
      [
        mensaje({
          subject: "BL MAEU123456",
          attachments: [
            adj("plan.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
            adj("comprimido.zip", "application/zip"),
            adj("image001.png", "image/png", 5_000),
            adj("foto-contenedor.jpg", "image/jpeg", 300_000),
            adj("enorme.pdf", "application/pdf", 11 * 1024 * 1024),
          ],
        }),
      ],
      {
        "foto-contenedor.jpg": Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]),
        "plan.xlsx": Buffer.from("PK[Content_Types].xmlxl/workbook.xml", "latin1"),
      },
    );
    const r = await buscarHallazgosEnGmail("resp@ricol.com.co", orden, lotes, {
      crearProveedor: () => proveedor,
      extractor,
      leerTextoPdf: async () => "",
    });
    expect(r!.adjuntos.map((a) => a.nombre)).toEqual(["plan.xlsx", "foto-contenedor.jpg"]);
    expect(r!.adjuntos[0].analisis).toBeNull();
    expect(r!.adjuntos[0].mime).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    const motivos = Object.fromEntries(r!.omitidos.map((o) => [o.nombre, o.motivo]));
    expect(motivos["comprimido.zip"]).toMatch(/no permitido/i);
    expect(motivos["enorme.pdf"]).toMatch(/10 MB/);
    expect(motivos["image001.png"]).toBeUndefined();
    expect(proveedor.getAttachmentContent).toHaveBeenCalledTimes(2);
  });

  it("no repite el mismo archivo reenviado en varios correos (mismo SHA-256)", async () => {
    const mismo = PDF("igual");
    const proveedor = proveedorCon(
      [
        mensaje({
          messageId: "m1",
          providerMessageId: "g1",
          subject: "BL MAEU123456",
          attachments: [adj("a.pdf", "application/pdf", 2000, "x1")],
        }),
        mensaje({
          messageId: "m2",
          providerMessageId: "g2",
          subject: "RE: BL MAEU123456",
          attachments: [adj("a-copia.pdf", "application/pdf", 2000, "x2")],
        }),
      ],
      { x1: mismo, x2: mismo },
    );
    const r = await buscarHallazgosEnGmail("resp@ricol.com.co", orden, lotes, {
      crearProveedor: () => proveedor,
      extractor,
      leerTextoPdf: async () => CERTIFICADO,
    });
    expect(r!.adjuntos).toHaveLength(1);
    expect(r!.adjuntos[0].mensajeId).toBe("m1");
  });

  it("un archivo que dice ser PDF pero no lo es no se adjunta", async () => {
    const proveedor = proveedorCon(
      [mensaje({ subject: "BL MAEU123456", attachments: [adj("falso.pdf", "application/pdf")] })],
      { "falso.pdf": Buffer.from("MZ ejecutable disfrazado") },
    );
    const r = await buscarHallazgosEnGmail("resp@ricol.com.co", orden, lotes, {
      crearProveedor: () => proveedor,
      extractor,
      leerTextoPdf: async () => "",
    });
    expect(r!.adjuntos).toHaveLength(0);
    expect(r!.omitidos[0].motivo).toMatch(/no es un PDF válido/);
  });
});

describe("buscarHallazgosEnGmail · hilos largos de un proveedor con varios pedidos", () => {
  const conPedido = {
    ...orden,
    referencias: {
      pedidos: ["1632"],
      bls: ["MAEU123456"],
      contenedores: [],
      contenedoresInvalidos: [],
      facturas: [],
      referenciasImp: ["IMP P1632"],
    },
  };

  it("no toma los adjuntos de otro pedido aunque el correo cite una tabla con este", async () => {
    const proveedor = proveedorCon(
      [
        mensaje({
          subject: "Aviso de arribo contrato 20000000-3",
          bodyText:
            "Adjunto documentos del IMP 1635.\n\nDe: proveedor@x.test\nItinerario: IMP 1632 BL MAEU123456",
          attachments: [adj("coa.pdf", "application/pdf")],
        }),
      ],
      {},
    );
    const r = await buscarHallazgosEnGmail("resp@ricol.com.co", conPedido, lotes, {
      crearProveedor: () => proveedor,
      extractor,
      leerTextoPdf: async () => "Certificate of analysis",
    });
    expect(r!.adjuntos).toHaveLength(0);
  });

  it("descarga una sola vez el archivo que se repite en las respuestas del hilo", async () => {
    const proveedor = proveedorCon(
      ["g1", "g2", "g3"].map((id) =>
        mensaje({
          messageId: id,
          providerMessageId: id,
          subject: "RE: IMP 1632",
          attachments: [adj("bl.pdf", "application/pdf", 2000, `${id}-bl`)],
        }),
      ),
      { "g1-bl": PDF("bl") },
    );
    const r = await buscarHallazgosEnGmail("resp@ricol.com.co", conPedido, lotes, {
      crearProveedor: () => proveedor,
      extractor,
      leerTextoPdf: async () => "",
    });
    expect(r!.adjuntos).toHaveLength(1);
    expect(proveedor.getAttachmentContent).toHaveBeenCalledTimes(1);
  });
});
