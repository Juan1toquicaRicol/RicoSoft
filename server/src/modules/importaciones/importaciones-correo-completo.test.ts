import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  docFind: vi.fn(),
  audCreate: vi.fn(async (a: unknown) => a),
  cargarOrden: vi.fn(),
  buscarBuzon: vi.fn(),
  buscarMensajes: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
  prisma: {
    ordenCompraIntlDocumento: { findFirst: m.docFind },
    auditoria: { create: m.audCreate },
  },
}));
vi.mock("./importaciones-adjuntos-correo", () => ({ ORIGEN_CORREO: "correo" }));
vi.mock("./importaciones-documentacion-correo", () => ({
  cargarOrdenYResponsable: m.cargarOrden,
  correoEfectivo: (o: { correoSeguimiento?: string }) => o.correoSeguimiento ?? null,
  buscarBuzonAprobado: m.buscarBuzon,
}));

import {
  htmlATexto,
  obtenerCorreoDeDocumento,
  ACCION_CORREO_CONSULTADO,
  MAX_CARACTERES_CUERPO,
} from "./importaciones-correo-completo";
import { EmailProviderError } from "../../integrations/email/email-provider";

const T = "t-1";
const O = "o-1";
const D = "d-1";
const ID_MENSAJE = "CAB123=abc@mail.gmail.com";

const mensaje = (over: Record<string, unknown> = {}) => ({
  messageId: `<${ID_MENSAJE}>`,
  providerMessageId: "g1",
  from: "Transportes <transportes@x.test>",
  to: ["compras@ricol.test"],
  subject: "Comodato 17658",
  date: new Date("2026-12-09T14:00:00Z"),
  bodyText: "Adjunto el comodato.\nSaludos",
  bodyHtml: null,
  attachments: [
    {
      providerAttachmentId: "a1",
      filename: "COMODATO.pdf",
      mimeType: "application/pdf",
      size: 100,
    },
  ],
  ...over,
});
const correr = () =>
  obtenerCorreoDeDocumento(T, O, D, {
    usuarioId: "u-1",
    crearProveedor: () => ({ buscarMensajes: m.buscarMensajes }),
  });

beforeEach(() => {
  for (const k of Object.keys(m) as (keyof typeof m)[]) m[k].mockReset();
  m.audCreate.mockImplementation(async (a: unknown) => a);
  m.docFind.mockResolvedValue({ origenMensajeId: `<${ID_MENSAJE}>` });
  m.cargarOrden.mockResolvedValue({ id: O, correoSeguimiento: "compras@ricol.test" });
  m.buscarBuzon.mockResolvedValue({ direccion: "compras@ricol.test" });
  m.buscarMensajes.mockResolvedValue([mensaje()]);
});

describe("htmlATexto", () => {
  it("quita etiquetas, scripts y estilos, conserva saltos de línea y decodifica entidades", () => {
    const t = htmlATexto(
      "<style>p{color:red}</style><div>Hola&nbsp;Ricol<br>L&iacute;nea &amp; <b>negrita</b></div><script>alert(1)</script><p>Fin &#233; &lt;ok&gt;</p>",
    );
    expect(t).not.toMatch(/alert|color:red|<\/?(div|b|p|br|script|style)/i);
    expect(t).toContain("Hola Ricol\nLínea & negrita");
    expect(t).toContain("Fin é <ok>");
  });
});

describe("obtenerCorreoDeDocumento", () => {
  it("devuelve el correo en texto, busca por Message-ID sin corchetes y audita sin contenido", async () => {
    const r = await correr();
    expect(r.estado).toBe("ok");
    if (r.estado !== "ok") return;
    expect(r.correo).toMatchObject({
      asunto: "Comodato 17658",
      de: "Transportes <transportes@x.test>",
      para: ["compras@ricol.test"],
      truncado: false,
      adjuntos: [{ nombre: "COMODATO.pdf", mime: "application/pdf", tamano: 100 }],
    });
    expect(r.correo.texto).toContain("Adjunto el comodato.");
    expect(m.buscarMensajes.mock.calls[0][0]).toBe(`rfc822msgid:${ID_MENSAJE}`);
    const aud = (m.audCreate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(aud).toMatchObject({
      tenantId: T,
      usuarioId: "u-1",
      accion: ACCION_CORREO_CONSULTADO,
      entidadId: O,
    });
    expect(JSON.stringify(aud)).not.toContain("Adjunto el comodato");
    expect(JSON.stringify(aud)).not.toContain("transportes@x.test");
  });

  it("el documento se busca por tenant, orden y origen correo (aislamiento)", async () => {
    await correr();
    expect(m.docFind.mock.calls[0][0].where).toEqual({
      id: D,
      tenantId: T,
      ordenCompraId: O,
      origen: "correo",
    });
    expect(m.cargarOrden).toHaveBeenCalledWith(T, O);
    expect(m.buscarBuzon).toHaveBeenCalledWith(T, "compras@ricol.test");
  });

  it("si el correo solo trae HTML lo convierte a texto y nunca devuelve HTML", async () => {
    m.buscarMensajes.mockResolvedValue([
      mensaje({ bodyText: null, bodyHtml: "<p>Hola <b>mundo</b></p><script>x()</script>" }),
    ]);
    const r = await correr();
    if (r.estado !== "ok") throw new Error("esperaba ok");
    expect(r.correo.texto).toBe("Hola mundo");
    expect(r.correo.texto).not.toContain("<");
  });

  it("trunca cuerpos enormes", async () => {
    m.buscarMensajes.mockResolvedValue([
      mensaje({ bodyText: "x".repeat(MAX_CARACTERES_CUERPO + 500) }),
    ]);
    const r = await correr();
    if (r.estado !== "ok") throw new Error("esperaba ok");
    expect(r.correo.truncado).toBe(true);
    expect(r.correo.texto).toHaveLength(MAX_CARACTERES_CUERPO);
  });

  it("documento inexistente o de otro tenant/orden → documento_no_encontrado, sin tocar Gmail", async () => {
    m.docFind.mockResolvedValue(null);
    expect(await correr()).toEqual({ estado: "documento_no_encontrado" });
    expect(m.buscarMensajes).not.toHaveBeenCalled();
    expect(m.audCreate).not.toHaveBeenCalled();
  });

  it.each([null, "", "dos palabras@x", 'a"b@x.com', "(x)@y.com", "ab"])(
    "un Message-ID no válido (%j) no llega a Gmail",
    async (valor) => {
      m.docFind.mockResolvedValue({ origenMensajeId: valor });
      expect(await correr()).toEqual({ estado: "sin_correo_origen" });
      expect(m.buscarMensajes).not.toHaveBeenCalled();
    },
  );

  it("sin buzón aprobado (o sin correo en la orden) no consulta Gmail", async () => {
    m.buscarBuzon.mockResolvedValue(null);
    expect(await correr()).toEqual({ estado: "buzon_no_aprobado" });
    m.cargarOrden.mockResolvedValue({ id: O, correoSeguimiento: null });
    expect(await correr()).toEqual({ estado: "buzon_no_aprobado" });
    expect(m.buscarMensajes).not.toHaveBeenCalled();
  });

  it("si Gmail devuelve otro mensaje distinto al pedido no lo muestra", async () => {
    m.buscarMensajes.mockResolvedValue([mensaje({ messageId: "<otro@mail.gmail.com>" })]);
    expect(await correr()).toEqual({ estado: "no_disponible" });
    expect(m.audCreate).not.toHaveBeenCalled();
  });

  it("si Gmail no lo encuentra → no_disponible", async () => {
    m.buscarMensajes.mockResolvedValue([]);
    expect(await correr()).toEqual({ estado: "no_disponible" });
  });

  it("un fallo del proveedor de correo → error_proveedor, sin auditoría", async () => {
    m.buscarMensajes.mockRejectedValue(new EmailProviderError("fallo"));
    expect(await correr()).toEqual({ estado: "error_proveedor" });
    expect(m.audCreate).not.toHaveBeenCalled();
  });
});
