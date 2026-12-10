import { describe, expect, it } from "vitest";
import {
  agruparDocumentosCorreo,
  resumenDocumentosCorreo,
  vistaDocumentoCorreo,
  type DocumentoCorreoEntrada,
  soporteSugeridoPorIa,
} from "./documentos-correo";

const doc = (
  id: string,
  clasificacion: string,
  extra: Partial<DocumentoCorreoEntrada> & {
    destinos?: string[];
    legible?: boolean;
    datos?: Record<string, string>;
  } = {},
): DocumentoCorreoEntrada => ({
  id,
  nombreOriginal: `${id}.pdf`,
  mime: "application/pdf",
  tamano: 1000,
  createdAt: "2026-12-09T10:00:00.000Z",
  origenFecha: extra.origenFecha ?? "2026-12-05T10:00:00.000Z",
  datosExtraidos: {
    clasificacion,
    legible: extra.legible ?? true,
    datos: extra.datos ?? {},
    destinos: extra.destinos,
  },
});

describe("vistaDocumentoCorreo", () => {
  it("agrupa por clasificación", () => {
    expect(vistaDocumentoCorreo(doc("a", "Certificado de fletes")).grupo).toBe("embarque");
    expect(vistaDocumentoCorreo(doc("a", "Declaración de importación")).grupo).toBe("aduana");
    expect(vistaDocumentoCorreo(doc("a", "Comprobante de pago")).grupo).toBe("pagos");
    expect(vistaDocumentoCorreo(doc("a", "Documento ilegible (OCR)")).grupo).toBe("por_revisar");
    expect(vistaDocumentoCorreo(doc("a", "Tipo nuevo desconocido")).grupo).toBe("por_revisar");
  });

  it("un documento sin datos extraídos se muestra como «Documento de correo» por revisar", () => {
    const v = vistaDocumentoCorreo({ ...doc("a", "x"), datosExtraidos: null });
    expect(v.clasificacion).toBe("Documento de correo");
    expect(v.grupo).toBe("por_revisar");
    expect(v.archivado).toBe(false);
    expect(v.escaneado).toBe(false);
    expect(v.datos).toEqual([]);
  });

  it("«Estados: N actualización(es)» no cuenta como archivado: es una novedad", () => {
    const v = vistaDocumentoCorreo(
      doc("a", "Certificado de fletes", { destinos: ["Estados: 1 actualización(es)"] }),
    );
    expect(v.archivado).toBe(false);
    expect(v.novedades).toEqual(["Estados: 1 actualización(es)"]);
  });

  it("con un destino real queda archivado y separa las novedades", () => {
    const v = vistaDocumentoCorreo(
      doc("a", "Certificado de fletes", {
        destinos: [
          "Documentos del embarque (BL X) · Certificado de fletes",
          "Estados: 2 actualización(es)",
        ],
      }),
    );
    expect(v.archivado).toBe(true);
    expect(v.archivadoEn).toEqual(["Documentos del embarque (BL X) · Certificado de fletes"]);
    expect(v.novedades).toHaveLength(1);
  });

  it("marca como escaneado solo un PDF sin texto legible", () => {
    expect(
      vistaDocumentoCorreo(doc("a", "Documento ilegible (OCR)", { legible: false })).escaneado,
    ).toBe(true);
    expect(
      vistaDocumentoCorreo({ ...doc("a", "x", { legible: false }), mime: "image/png" }).escaneado,
    ).toBe(false);
  });

  it("usa la fecha del correo y, si falta, la de carga; convierte los datos en pares", () => {
    expect(vistaDocumentoCorreo(doc("a", "x")).fecha).toBe("2026-12-05T10:00:00.000Z");
    expect(vistaDocumentoCorreo({ ...doc("a", "x"), origenFecha: null }).fecha).toBe(
      "2026-12-09T10:00:00.000Z",
    );
    expect(vistaDocumentoCorreo(doc("a", "x", { datos: { BL: "100GX21391" } })).datos).toEqual([
      { campo: "BL", valor: "100GX21391" },
    ]);
  });
});

describe("agruparDocumentosCorreo", () => {
  it("devuelve los grupos en orden fijo, omite los vacíos y ordena por fecha descendente", () => {
    const grupos = agruparDocumentosCorreo([
      doc("pago", "Comprobante de pago"),
      doc("viejo", "Certificado de fletes", { origenFecha: "2026-12-01T00:00:00.000Z" }),
      doc("nuevo", "Nota de cobro naviera", { origenFecha: "2026-12-08T00:00:00.000Z" }),
    ]);
    expect(grupos.map((g) => g.id)).toEqual(["embarque", "pagos"]);
    expect(grupos[0].documentos.map((d) => d.id)).toEqual(["nuevo", "viejo"]);
  });

  it("sin documentos no hay grupos", () => {
    expect(agruparDocumentosCorreo([])).toEqual([]);
  });
});

describe("resumenDocumentosCorreo", () => {
  it("cuenta archivados y sin archivar", () => {
    const r = resumenDocumentosCorreo([
      doc("a", "Certificado de fletes", { destinos: ["Embarque"] }),
      doc("b", "Documento de correo"),
      doc("c", "Comprobante de pago", { destinos: ["Pagos"] }),
    ]);
    expect(r).toEqual({ total: 3, archivados: 2, sinArchivar: 1 });
  });
});

describe("soporteSugeridoPorIa", () => {
  const base = {
    archivado: false,
    clasificacion: "Documento ilegible (OCR)",
    extraccionIa: {
      estado: "ok" as const,
      resultado: {
        datos_extraidos: { tipo_documento_soporte: "certificado_origen" },
        evidencia_y_confianza: { requiere_revision_humana: false, motivo_revision: null },
      },
    },
  };

  it("propone el tipo solo para documentos sin reconocer y sin archivar", () => {
    expect(soporteSugeridoPorIa(base)).toBe("Certificado de origen");
    expect(soporteSugeridoPorIa({ ...base, archivado: true })).toBeNull();
    expect(soporteSugeridoPorIa({ ...base, clasificacion: "B/L o AWB" })).toBeNull();
    expect(soporteSugeridoPorIa({ ...base, extraccionIa: undefined })).toBeNull();
  });
});

describe("lo que ya no cae en «Por revisar»", () => {
  it("los formatos reconocidos y las imágenes van a su grupo", () => {
    const grupo = (c: string) => vistaDocumentoCorreo(doc("a", c)).grupo;
    expect(grupo("Factura de naviera")).toBe("embarque");
    expect(grupo("Comodato de contenedor")).toBe("embarque");
    expect(grupo("Borrador de declaración")).toBe("aduana");
    expect(grupo("Soporte de pago a terceros")).toBe("pagos");
    expect(grupo("Imagen de correo")).toBe("imagenes");
  });

  it("un comodato escaneado que leyó la IA va a Embarque y lo dice", () => {
    const d = doc("a", "Documento ilegible (OCR)", { legible: false });
    d.datosExtraidos!.extraccion_ia = {
      estado: "ok",
      resultado: { datos_extraidos: { tipo_documento_transporte: "comodato_contenedor" } },
    } as never;
    const v = vistaDocumentoCorreo(d);
    expect(v.grupo).toBe("embarque");
    expect(v.etiqueta).toBe("Comodato de contenedor · según la IA");
    expect(v.archivado).toBe(false);
  });
});
