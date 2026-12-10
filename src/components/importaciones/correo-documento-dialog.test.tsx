import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CorreoContenido } from "./correo-documento-dialog";
import type { CorreoDocumento } from "./correo-documento";

const base: CorreoDocumento = {
  asunto: "Comodato 17658",
  de: "Transportes <t@x.test>",
  para: ["a@ricol.test", "b@ricol.test"],
  fecha: "2026-12-09T19:48:24.000Z",
  texto: "Adjunto el comodato.\nSaludos",
  truncado: false,
  adjuntos: [{ nombre: "COMODATO.pdf", mime: "application/pdf", tamano: 17040 }],
};

describe("CorreoContenido", () => {
  it("muestra asunto, remitente, destinatarios, adjuntos y mensaje", () => {
    const html = renderToStaticMarkup(<CorreoContenido correo={base} />);
    expect(html).toContain("Comodato 17658");
    expect(html).toContain("a@ricol.test, b@ricol.test");
    expect(html).toContain("COMODATO.pdf");
    expect(html).toContain("Adjunto el comodato.");
  });

  it("un cuerpo con HTML o scripts se muestra como texto escapado, nunca como HTML", () => {
    const html = renderToStaticMarkup(
      <CorreoContenido
        correo={{ ...base, texto: '<img src=x onerror="alert(1)"><script>alert(2)</script>' }}
      />,
    );
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");
  });

  it("avisa cuando el mensaje fue truncado y cuando no trae texto", () => {
    expect(
      renderToStaticMarkup(<CorreoContenido correo={{ ...base, truncado: true }} />),
    ).toContain("solo el comienzo");
    expect(renderToStaticMarkup(<CorreoContenido correo={{ ...base, texto: "" }} />)).toContain(
      "no trae texto",
    );
  });
});
