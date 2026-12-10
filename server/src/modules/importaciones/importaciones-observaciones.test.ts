import { describe, expect, it } from "vitest";
import { extraerReferenciasObservaciones, pedidosMencionados } from "./importaciones-observaciones";
import { construirConsultaGmail, documentoConcuerda } from "./importaciones-documentacion-gmail";
import { completarPropuestaConNotas, proponerEmbarque } from "./importaciones-documentacion-correo";

const NOTA =
  "Creada desde el documento IMP-423 de Siesa (ref. 452).\nIMPTA 452 FACT 2261021 43147.5*3450\r\nIMPTA 452  BL 100GX21391 CONT FYCU7123098-WHSU0367625-WHSU289674\r\nIMPTA 452 *\r\nIMPTA 452 *";

describe("extraerReferenciasObservaciones", () => {
  it("lee BL, factura, contenedores y referencia IMP de la nota real de Siesa", () => {
    const r = extraerReferenciasObservaciones(NOTA);
    expect(r.bls).toEqual(["100GX21391"]);
    expect(r.facturas).toEqual(["2261021"]);
    expect(r.contenedores).toEqual(["FYCU7123098", "WHSU0367625"]);
    expect(r.contenedoresInvalidos).toEqual(["WHSU289674"]); // 6 dígitos: error de digitación
    expect(r.referenciasImp).toEqual(["IMP P452"]);
  });
  it("sin notas o sin referencias devuelve todo vacío", () => {
    expect(extraerReferenciasObservaciones(null).bls).toEqual([]);
    expect(extraerReferenciasObservaciones("Pedido urgente, llamar al proveedor").bls).toEqual([]);
    expect(extraerReferenciasObservaciones("BL pendiente").bls).toEqual([]); // sin dígitos no es un BL
  });
});

describe("uso de las notas en la búsqueda y la concordancia", () => {
  const refs = extraerReferenciasObservaciones(NOTA);
  const orden = {
    codigo: "IMP-2026-017",
    numeroOrden: "IMP-2026-017",
    fechaOrden: new Date("2026-12-01T00:00:00Z"),
    proveedorExtranjero: "MEGA PLAST JOINT STOCK COMPANY",
    referencias: refs,
  };
  it("la consulta de Gmail incluye BL, factura, contenedores y referencia IMP", () => {
    const q = construirConsultaGmail(orden, [])!;
    for (const t of ["100GX21391", "2261021", "FYCU7123098", "WHSU0367625", "IMP P452"])
      expect(q).toContain(`"${t}"`);
    expect(q).not.toContain("WHSU289674");
  });
  it("un correo con el BL de las notas concuerda aunque la orden no tenga embarques", () => {
    expect(documentoConcuerda([], "Facturación del BL 100GX21391", orden, [])).toBe(true);
    expect(documentoConcuerda([{ campo: "bl", valor: "100GX21391" }], "", orden, [])).toBe(true);
  });
  it("concuerda por 'IMP P452' y por la factura como token exacto", () => {
    expect(documentoConcuerda([], "INICIO TRAMITE // IMP P452 // RICOL", orden, [])).toBe(true);
    expect(documentoConcuerda([], "FM 2261021 adjunto", orden, [])).toBe(true);
    expect(documentoConcuerda([], "Pedido 12261021 de otro cliente", orden, [])).toBe(false);
  });
  it("un correo ajeno no concuerda", () => {
    expect(documentoConcuerda([], "Cotización de otro proveedor, BL ABCD1234567", orden, [])).toBe(
      false,
    );
  });
});

describe("completarPropuestaConNotas", () => {
  const refs = extraerReferenciasObservaciones(NOTA);
  it("con la propuesta del mismo BL completa el contenedor sin pisar lo de los correos", () => {
    const base = proponerEmbarque([
      { campo: "bl", valor: "100GX21391", evidencia: "asunto" },
      { campo: "naviera", valor: "WAN HAI", evidencia: null },
    ]);
    const p = completarPropuestaConNotas(base, refs);
    expect(p.datos.blAwb).toBe("100GX21391");
    expect(p.datos.naviera).toBe("WAN HAI");
    expect(p.datos.contenedor).toBe("FYCU7123098");
    expect(p.evidencias.contenedor).toContain("Observaciones de la orden (Siesa)");
    expect(p.faltantes).toEqual(["puertoOrigen", "puertoDestino"]);
  });
  it("no pisa un contenedor ya encontrado en los correos", () => {
    const base = proponerEmbarque([
      { campo: "bl", valor: "100GX21391", evidencia: null },
      { campo: "contenedor", valor: "TGHU1234567", evidencia: null },
    ]);
    expect(completarPropuestaConNotas(base, refs).datos.contenedor).toBe("TGHU1234567");
  });
  it("sin correos, las notas con un único BL permiten proponer BL y contenedor", () => {
    const p = completarPropuestaConNotas(proponerEmbarque([]), refs);
    expect(p.datos).toMatchObject({ blAwb: "100GX21391", contenedor: "FYCU7123098" });
  });
  it("si el BL de los correos es otro, no mezcla contenedores de las notas", () => {
    const base = proponerEmbarque([{ campo: "bl", valor: "OTRO9999999", evidencia: null }]);
    expect(completarPropuestaConNotas(base, refs).datos.contenedor).toBeNull();
  });
  it("con varios BL en las notas no inventa uno", () => {
    const dos = extraerReferenciasObservaciones("BL AAAA1111111 / BL BBBB2222222");
    expect(completarPropuestaConNotas(proponerEmbarque([]), dos).datos.blAwb).toBeNull();
  });
});

describe("el correo debe ser de ESTE pedido (caso real: dos pedidos del mismo proveedor)", () => {
  const referencias = extraerReferenciasObservaciones(
    "IMPTA 1632 FACT 561649 80190*3500\r\nIMPTA 1632 BL MAEU 200000046 CONT MRSU0000001-TGHU0000002",
  );
  const orden = {
    codigo: "IMP-2026-020",
    numeroOrden: "IMP-2026-020",
    proveedorExtranjero: "TRICON DRY CHEMICALS LLC",
    referencias,
  };
  const concuerda = (texto: string, lotes: { blAwb: string }[] = []) =>
    documentoConcuerda(
      [],
      texto,
      orden,
      lotes.map((l) => ({ ...l, contenedor: null, booking: null })),
      { aceptarProveedor: lotes.length === 0, codigosItems: ["HDB5502"] },
    );

  it("lee el BL aunque Siesa lo escriba con el código de la naviera", () => {
    expect(referencias.bls).toEqual(["200000046"]);
    expect(extraerReferenciasObservaciones("BL MAEU200000246").bls).toEqual(["200000246"]);
    expect(extraerReferenciasObservaciones("BL MEDUAIY94190").bls).toEqual(["MEDUAIY94190"]);
    expect(referencias.pedidos).toEqual(["1632"]);
  });

  it("reconoce 'IMP 1632' y lo incluye en la búsqueda", () => {
    expect(concuerda("INICIO TRAMITE // IMP 1632 // RICOL - TRICON")).toBe(true);
    expect(construirConsultaGmail({ ...orden, fechaOrden: new Date() }, [])).toContain(
      '"IMP 1632"',
    );
  });

  it("rechaza el correo de otro pedido, aun con el embarque mal registrado", () => {
    const ajeno = "INICIO TRAMITE // IMP 1642 -2 // TRICON // BL 280785177 // HDB5502";
    expect(concuerda(ajeno)).toBe(false);
    expect(concuerda(ajeno, [{ blAwb: "280785177" }])).toBe(false);
  });

  it("busca solo por identificadores, no por proveedor ni producto", () => {
    const q = construirConsultaGmail({ ...orden, fechaOrden: new Date() }, [])!;
    expect(q).toContain('"561649"');
    expect(q).not.toContain("TRICON");
  });

  it("mismo proveedor y producto no bastan", () => {
    expect(concuerda("TRICON DRY CHEMICALS aviso de arribo HDB5502")).toBe(false);
  });

  it("no confunde los consecutivos de Siesa o RicoSoft con el número de pedido", () => {
    expect(pedidosMencionados("IMP-422 de Siesa, IMP-2026-020, IMP 1632, IMPTA 1633")).toEqual([
      "1632",
      "1633",
    ]);
  });
});
