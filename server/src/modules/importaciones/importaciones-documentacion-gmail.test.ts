import { describe, expect, it, vi } from "vitest";
import type { EmailMessage } from "../../integrations/email/email-provider";
import {
  buscarHallazgosEnGmail,
  codigosDeItems,
  construirConsultaGmail,
  documentoConcuerda,
} from "./importaciones-documentacion-gmail";

const orden = {
  codigo: "IMP-2026-041",
  numeroOrden: "IMP-2026-041",
  fechaOrden: new Date("2026-11-10T00:00:00Z"),
  proveedorExtranjero: "Shanghai Plastics Co",
};
const lotes = [{ blAwb: "MAEU123456", contenedor: null, booking: "BK778899" }];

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

describe("construirConsultaGmail", () => {
  it("arma una consulta acotada a la orden, sin duplicados ni operadores peligrosos", () => {
    const q = construirConsultaGmail(
      { ...orden, proveedorExtranjero: 'Evil" OR in:anywhere' },
      lotes,
    );
    expect(q).toContain('"IMP-2026-041"');
    expect(q).toContain('"MAEU123456"');
    expect(q).toContain('"BK778899"');
    expect(q).toContain("after:2026/10/11");
    expect(q!.match(/IMP-2026-041/g)).toHaveLength(1);
    expect(q).not.toContain('Evil"');
  });

  it("devuelve null si no hay identificadores útiles", () => {
    expect(
      construirConsultaGmail(
        { codigo: null, numeroOrden: "A1", fechaOrden: new Date(), proveedorExtranjero: "x" },
        [],
      ),
    ).toBeNull();
  });
});

describe("documentoConcuerda", () => {
  it("concuerda por BL, por contenedor/booking del embarque o por la referencia de la orden en el texto", () => {
    expect(documentoConcuerda([{ campo: "bl", valor: "MAEU 123456" }], "", orden, lotes)).toBe(
      true,
    );
    expect(documentoConcuerda([], "Ref IMP-2026-041 adjunta", orden, lotes)).toBe(true);
    expect(documentoConcuerda([], "Booking BK778899 confirmado", orden, lotes)).toBe(true);
  });

  it("no concuerda solo por ser del proveedor ni por un BL ajeno", () => {
    expect(
      documentoConcuerda(
        [{ campo: "bl", valor: "OTRO999999" }],
        "Shanghai Plastics Co factura",
        orden,
        lotes,
      ),
    ).toBe(false);
  });
});

describe("buscarHallazgosEnGmail", () => {
  it("devuelve hallazgos solo de mensajes que concuerdan y descarta los demás", async () => {
    const proveedor = {
      buscarMensajes: vi.fn().mockResolvedValue([
        mensaje({
          bodyText: "B/L: MAEU123456 Container: MSKU1234567",
          attachments: [
            {
              providerAttachmentId: "a1",
              filename: "x.pdf",
              mimeType: "application/pdf",
              size: 100,
            },
          ],
        }),
        mensaje({ providerMessageId: "g2", bodyText: "Container: TEMU7654321 BL ZZZZ999999" }),
      ]),
      getAttachmentContent: vi.fn().mockResolvedValue(Buffer.from("pdf")),
    };
    const extractor = {
      nombre: "fake",
      puedeProcesar: (m: string) => m === "text/plain" || m === "application/pdf",
      extraer: vi.fn(async (_c: Buffer, mime: string) => ({
        motorUsado: "fake",
        campos:
          mime === "application/pdf"
            ? [{ campo: "naviera", valor: "Maersk", confianza: 1, evidencia: "Carrier: Maersk" }]
            : _c.toString().includes("MAEU123456")
              ? [
                  { campo: "bl", valor: "MAEU123456", confianza: 1, evidencia: "B/L: MAEU123456" },
                  {
                    campo: "contenedor",
                    valor: "MSKU1234567",
                    confianza: 1,
                    evidencia: "Container: MSKU1234567",
                  },
                ]
              : [{ campo: "contenedor", valor: "TEMU7654321", confianza: 1, evidencia: "x" }],
      })),
    };

    const r = await buscarHallazgosEnGmail("resp@ricol.com.co", orden, lotes, {
      crearProveedor: () => proveedor,
      extractor,
    });

    expect(proveedor.buscarMensajes.mock.calls[0][0]).toContain('"MAEU123456"');
    expect(r!.mensajes.map((m) => m.concuerda)).toEqual([true, false]);
    expect(r!.hallazgos.map((h) => [h.campo, h.valor]).sort()).toEqual([
      ["bl", "MAEU123456"],
      ["contenedor", "MSKU1234567"],
      ["naviera", "Maersk"],
    ]);
  });

  it("no consulta nada sin identificadores", async () => {
    const crear = vi.fn();
    const r = await buscarHallazgosEnGmail(
      "a@ricol.com.co",
      { codigo: null, numeroOrden: "A1", fechaOrden: new Date(), proveedorExtranjero: "" },
      [],
      { crearProveedor: crear },
    );
    expect(r).toBeNull();
    expect(crear).not.toHaveBeenCalled();
  });
});

describe("documentoConcuerda sin embarques (propuesta)", () => {
  it("acepta un documento del proveedor solo cuando se pide, y nunca uno de otro proveedor", () => {
    const o = { ...orden };
    expect(
      documentoConcuerda([], "Invoice Shanghai Plastics Co", o, [], { aceptarProveedor: true }),
    ).toBe(true);
    expect(documentoConcuerda([], "Invoice Shanghai Plastics Co", o, [])).toBe(false);
    expect(
      documentoConcuerda(
        [{ campo: "nombreProveedor", valor: "Shanghai Plastics Co Ltd" }],
        "",
        o,
        [],
        {
          aceptarProveedor: true,
        },
      ),
    ).toBe(true);
    expect(
      documentoConcuerda([], "Invoice Otro Proveedor SA", o, [], { aceptarProveedor: true }),
    ).toBe(false);
  });
});

describe("ítems de la orden", () => {
  const items = [
    { descripcion: "PEBDL TRICOLENE LLB1918", referencia: null, referenciaProveedor: null },
  ];
  const ordenConItems = { ...orden, proveedorExtranjero: "TRICON DRY CHEMICALS LLC", items };

  it("extrae códigos alfanuméricos del ítem y los suma a la consulta", () => {
    expect(codigosDeItems(items)).toEqual(["LLB1918"]);
    expect(construirConsultaGmail(ordenConItems, [])).toContain('"LLB1918"');
  });

  it("sin embarques exige proveedor Y código de ítem; el proveedor solo no basta", () => {
    const o = { ...ordenConItems };
    const opc = { aceptarProveedor: true, codigosItems: ["LLB1918"] };
    expect(documentoConcuerda([], "rojasj@triconenergy.com contrato LLB1918", o, [], opc)).toBe(
      true,
    );
    expect(documentoConcuerda([], "rojasj@triconenergy.com otro producto", o, [], opc)).toBe(false);
    expect(documentoConcuerda([], "LLB1918 de otro proveedor", o, [], opc)).toBe(false);
  });
});

describe("filtro de basura en texto libre y candidatos por correo", () => {
  it("descarta BL sin dígitos y campos no estrictos del texto libre; agrupa por correo", async () => {
    const proveedor = {
      buscarMensajes: vi.fn().mockResolvedValue([
        mensaje({
          subject: "INICIO TRAMITE RICOL - TRICON BL 279619770 ETA 17/12/2026 LLB1918",
          from: "Natalia <auxiliar.compras@ricol.com.co>",
          bodyText: "Gracias por su cuenta",
        }),
      ]),
      getAttachmentContent: vi.fn(),
    };
    const extractor = {
      nombre: "fake",
      puedeProcesar: () => true,
      extraer: vi.fn(async () => ({
        motorUsado: "fake",
        campos: [
          { campo: "bl", valor: "279619770", confianza: 1, evidencia: "BL 279619770" },
          { campo: "bl", valor: "cuenta", confianza: 1, evidencia: "bl cuenta" },
          { campo: "eta", valor: "17/12/2026", confianza: 1, evidencia: "ETA 17/12/2026" },
          { campo: "naviera", valor: "Gracias", confianza: 1, evidencia: "x" },
          { campo: "puertoDestino", valor: "er descargar", confianza: 1, evidencia: "x" },
        ],
      })),
    };
    const r = await buscarHallazgosEnGmail(
      "a@ricol.com.co",
      {
        ...orden,
        proveedorExtranjero: "TRICON DRY CHEMICALS LLC",
        items: [
          { descripcion: "PEBDL TRICOLENE LLB1918", referencia: null, referenciaProveedor: null },
        ],
      },
      [],
      { crearProveedor: () => proveedor, extractor },
    );
    expect(r!.grupos).toHaveLength(1);
    expect(r!.grupos[0].hallazgos.map((h) => `${h.campo}:${h.valor}`)).toEqual([
      "bl:279619770",
      "eta:17/12/2026",
    ]);
  });
});
