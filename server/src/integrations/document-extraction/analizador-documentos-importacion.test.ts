import { describe, expect, it } from "vitest";
import {
  analizarDocumentoImportacion,
  fechaIso,
  normalizarPuerto,
  textoEsLegible,
} from "./analizador-documentos-importacion";

// Textos sintéticos con la misma estructura de los documentos reales (sin datos de la empresa).
const CERTIFICADO = `
EMPRESA DE FLETES S.A.S certifica a solicitud del cliente que los consignatarios en el BL ABC123456,
pagaron flete por la motonave MAR UNO con el viaje 12E, con fecha estimada de arribo 07 de December de 2026 , y fecha real de arribo 06 de December de 2026 arribando a puerto de BUENAVENTURA a bordo
del buque. El valor del flete fue VND 1.000.000, USD 14475.00 por contenedor de carga general.
`;

const NOTA_COBRO = `
NOTA DE COBRO No. 9000000001 LINEA NAVIERA
MAR UNO- E031 2026/12/01 2026/12/05 SHEKOU BUENAVENTURA EJEMPLO SHIPPING LINE ABC123456 CÓDIGO DE SERVICIO
Cntr: ABCU1234567 Cntr: ABCU7654321 Cntr: ABCU1234567
SUBTOTAL 1,234,567.00
`;

const FACTURA_ELECTRONICA = `
Factura Electr ó nica de Venta: N ° LB000001 CUFE 1a2b3c
Naves S.A.S NIT 900000000-1
NOMBRE DEL BUQUE: ... NIT 900-1 MAR UNO E031 04/12/2026 04/12/2026 CÓDIGO CLIENTE 55
123456 WHL - *CERTIFICACION DE FLETES 188.358 00 x
TOTAL 188.358 Son: ciento ochenta
Total a pagar 53,55
`;

describe("fechaIso / normalizarPuerto", () => {
  it("convierte los formatos de fecha de los documentos", () => {
    expect(fechaIso("07 de December de 2026")).toBe("2026-12-07");
    expect(fechaIso("OCT 28 2026")).toBe("2026-10-28");
    expect(fechaIso("2026 - 12 - 06")).toBe("2026-12-06");
    expect(fechaIso("2026/11/27")).toBe("2026-11-27");
    expect(fechaIso("sin fecha")).toBeNull();
  });
  it("normaliza el puerto quitando el país y las mayúsculas", () => {
    expect(normalizarPuerto("Haiphong, Vietnam")).toBe("Haiphong");
    expect(normalizarPuerto("BUENAVENTURA")).toBe("Buenaventura");
  });
});

describe("analizarDocumentoImportacion", () => {
  it("marca como ilegible un texto sin palabras reconocibles", () => {
    expect(textoEsLegible("�".repeat(200))).toBe(false);
    const r = analizarDocumentoImportacion("�◊∆".repeat(100));
    expect(r.clasificacion).toBe("Documento ilegible (OCR)");
    expect(r.legible).toBe(false);
    expect(r.hallazgos).toEqual([]);
  });

  it("un texto legible sin patrón conocido queda como documento de correo, sin inventar datos", () => {
    const r = analizarDocumentoImportacion(
      "Buenos días, adjunto la información solicitada sobre el embarque para que la revisen cuando puedan, gracias.",
    );
    expect(r.clasificacion).toBe("Documento de correo");
    expect(r.datos).toEqual({});
    expect(r.hallazgos).toEqual([]);
  });

  it("lee el certificado de fletes (BL, arribo estimado, puerto)", () => {
    const r = analizarDocumentoImportacion(CERTIFICADO);
    expect(r.clasificacion).toBe("Certificado de fletes");
    expect(r.datos["BL"]).toBe("ABC123456");
    expect(r.datos["Arribo estimado"]).toBe("2026-12-07");
    expect(r.datos["Arribo real"]).toBe("2026-12-06");
    expect(r.datos["Puerto de arribo"]).toBe("BUENAVENTURA");
    expect(r.hallazgos).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ campo: "bl", valor: "ABC123456" }),
        expect.objectContaining({ campo: "puertoDestino", valor: "Buenaventura" }),
        expect.objectContaining({ campo: "eta", valor: "2026-12-07" }),
      ]),
    );
  });

  it("lee la nota de cobro: BL, contenedores sin repetir; el puerto de cargue no es origen", () => {
    const r = analizarDocumentoImportacion(NOTA_COBRO);
    expect(r.clasificacion).toBe("Nota de cobro naviera");
    expect(r.datos["Nota de cobro No."]).toBe("9000000001");
    expect(r.datos["BL"]).toBe("ABC123456");
    expect(r.datos["Contenedores"]).toBe("ABCU1234567, ABCU7654321");
    const contenedores = r.hallazgos.filter((h) => h.campo === "contenedor").map((h) => h.valor);
    expect(contenedores).toEqual(["ABCU1234567", "ABCU7654321"]);
    expect(r.hallazgos.some((h) => h.campo === "puertoOrigen")).toBe(false);
    expect(r.hallazgos).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ campo: "puertoDestino", valor: "Buenaventura" }),
      ]),
    );
  });

  it("reconoce la factura electrónica aunque el PDF separe las tildes", () => {
    const r = analizarDocumentoImportacion(FACTURA_ELECTRONICA);
    expect(r.clasificacion).toBe("Factura electrónica de venta");
    expect(r.datos["Factura No."]).toBe("LB000001");
    expect(r.datos["Fecha de factura"]).toBe("2026-12-04");
    expect(r.datos["Total a pagar (USD)"]).toBe("53,55");
  });
});

describe("comprobantes de pago", () => {
  const BANCO = `Número del registro 2 Fecha de aplicación 04 Dic 2026 Nombre del destinatario Agencia Ejemplo Ag Identificación destinatario 800000000 Producto destino 30000000000 Tipo de producto Corriente Banco Ejemplo Valor COP $ 48.400.000 ,00 Estado del pago Exitoso Código OKA Descripción Pago exitoso y abonado en cuenta. Referencia -- Sucursal Virtual Negocios`;
  const PSE = `Comercio Referencia 1 Naves S.A. 10.0.0.1 Fecha Referencia 2 7 Dic 2026 09:12 TPNI Número de factura Referencia 3 17450859503 8050069065 Descripción del pago Valor del Pago Pago facturas $191.341 Número de comprobante Costo de la transacción TR261207091219x6Jc4h $ 0 Producto origen Pago PSE 7 Dic 2026 09:12 NIT 901068928 Pago exitoso CUS 896874675`;

  it("lee valor, fecha y destinatario de una transferencia bancaria", () => {
    const r = analizarDocumentoImportacion(BANCO);
    expect(r.clasificacion).toBe("Comprobante de pago");
    expect(r.pago).toEqual({
      valor: 48400000,
      moneda: "COP",
      fecha: "2026-12-04",
      destinatario: "Agencia Ejemplo Ag",
      referencia: null,
    });
  });

  it("lee un pago PSE (valor con $, fecha día-mes-año, comprobante)", () => {
    const r = analizarDocumentoImportacion(PSE);
    expect(r.pago).toMatchObject({
      valor: 191341,
      fecha: "2026-12-07",
      destinatario: "Naves S.A.",
      referencia: "TR261207091219x6Jc4h",
    });
  });

  it("sin valor legible no inventa un pago", () => {
    const r = analizarDocumentoImportacion(
      "Comprobante de operación bancaria: pago exitoso registrado en la sucursal virtual de la entidad para el cliente titular de la cuenta.",
    );
    expect(r.pago).toBeUndefined();
  });

  it("fechaIso entiende día + mes abreviado + año", () => {
    expect(fechaIso("7 Dic 2026")).toBe("2026-12-07");
  });
});

// BL sintético: estructura de encabezado típica (no es un documento real).
const BL_SINTETICO = `
BILL OF LADING
B/L No. 100GX21391
Shipper: PROVEEDOR EJEMPLO CO., LTD
Consignee: CLIENTE EJEMPLO S.A.S
Port of Loading: HAIPHONG, VIETNAM
Port of Discharge: BUENAVENTURA, COLOMBIA
Container No. FYCU7123098
`;

describe("documento de transporte (BL / AWB)", () => {
  it("clasifica un BL con título y número, y lee el número como BL", () => {
    const a = analizarDocumentoImportacion(BL_SINTETICO);
    expect(a.clasificacion).toBe("B/L o AWB");
    expect(a.datos.BL).toBe("100GX21391");
    expect(a.hallazgos.some((h) => h.campo === "bl" && h.valor === "100GX21391")).toBe(true);
  });

  it("no clasifica como BL un texto con el título pero sin número válido", () => {
    const a = analizarDocumentoImportacion(
      "BILL OF LADING\nEste documento no tiene número todavía.",
    );
    expect(a.clasificacion).not.toBe("B/L o AWB");
  });

  it("una factura comercial con BL dentro no se confunde con el BL", () => {
    const factura = `COMMERCIAL INVOICE\nShipper: PROVEEDOR EJEMPLO\nB/L No. 100GX21391\nTotal FOB: 1,000.00 USD`;
    expect(analizarDocumentoImportacion(factura).clasificacion).toBe("Factura comercial");
  });
});

describe("factura electrónica de la naviera", () => {
  it("lee el N° BL declarado y no la convierte en BL", () => {
    const factura = `Naves S.A.S NIT 860532426-7
CUFE 867bc9c7986c40f70cf8ba0124997bf859c980f9e8799ff7693faa16ab17db89758e622f012e54e1d3f5045ac21d6345
Factura Electrónica de Venta: N° LB677802
NOMBRE DEL BUQUE: FECHA DE FACTURA: VENCIMIENTO:
WAN HAI 372 E031 04/12/2026 04/12/2026
N° BL:
100GX21391
Concepto de cobro: WHL - *CERTIFICACION DE FLETES 45.00
Total a pagar 53,55`;
    const a = analizarDocumentoImportacion(factura);
    expect(a.clasificacion).toBe("Factura electrónica de venta");
    expect(a.datos.BL).toBe("100GX21391");
  });
});

describe("comodato de contenedor", () => {
  const TEXTO =
    "CONTRATO COMODATO PARA ELEMENTOS DE TRANSPORTE No. 17658 CIUDAD BUENAVENTURA FECHA 07-12-2026 " +
    "USUARIO REPRESENTACIONES INDUSTRIALES DE COLOMBIA RICOL SAS CONTENEDOR No. FYCU7123098 " +
    "NAVIERA WAN HAI LINE BL No. 100GX21391 MOTONAVE WAN HAI 372 VIAJE E031";
  it("lo clasifica y lee BL, contenedor y la fecha dd-mm-aaaa como YYYY-MM-DD", () => {
    const r = analizarDocumentoImportacion(TEXTO);
    expect(r.clasificacion).toBe("Comodato de contenedor");
    expect(r.datos).toMatchObject({
      BL: "100GX21391",
      Contenedor: "FYCU7123098",
      "Fecha del comodato": "2026-12-07",
    });
    expect(r.hallazgos.map((h) => h.campo)).toEqual(["bl", "contenedor"]);
  });
  it("sin fecha legible no inventa una", () => {
    const r = analizarDocumentoImportacion(TEXTO.replace("FECHA 07-12-2026", ""));
    expect(r.clasificacion).toBe("Comodato de contenedor");
    expect(r.datos["Fecha del comodato"]).toBeUndefined();
  });
  it("un texto cualquiera que menciona comodato no se clasifica como comodato de contenedor", () => {
    expect(
      analizarDocumentoImportacion(
        "Acuerdo de comodato de un vehículo entre dos personas, texto largo de prueba.",
      ).clasificacion,
    ).toBe("Documento de correo");
  });
});

describe("levante dentro de la DIM", () => {
  const DIM =
    "REPÚBLICA DE COLOMBIA Declaración de Importación 132 . No. Aceptación declaración 352026000893345 133 . Fecha: 2026 - 12 - 09 " +
    "La nacionalización de mercancías para la declaración de importación con número de aceptación 352026000893345 SE AUTORIZA " +
    "Datos del levante otorgado Automático Número : 352026000000001 Fecha : 2026-12-09 11:05:53 Autoadhesivo : 91000000000001 " +
    "44 . Documento de transporte No. 100GX21391 Aceptación declaración";
  it("lee número y fecha del levante otorgado", () => {
    const r = analizarDocumentoImportacion(DIM);
    expect(r.clasificacion).toBe("Declaración de importación");
    expect(r.datos["Número de levante"]).toBe("352026000000001");
    expect(r.datos["Fecha de levante"]).toBe("2026-12-09");
  });
  it("sin constancia de levante no inventa la fecha", () => {
    const r = analizarDocumentoImportacion(
      DIM.replace(/Datos del levante otorgado.*?Autoadhesivo : \d+ /, ""),
    );
    expect(r.datos["Fecha de levante"]).toBeUndefined();
  });
});

describe("BL con número solo de dígitos (formato Maersk)", () => {
  const bl = [
    "MAEU SCAC B/L No.",
    "BILL OF LADING FOR OCEAN TRANSPORT",
    "280785177",
    "Shipper (As principal) DEMO SUPPLIER LLC",
    "Consignee (Negotiable only if consigned to order) DEMO IMPORTER SAS",
    "CAAU0000003 40 DRY 990 BAGS 25199.000 KGS",
    "B/L: 280785177",
  ].join("\n");

  it("lo reconoce como B/L y lee el número", () => {
    expect(analizarDocumentoImportacion(bl)).toMatchObject({
      clasificacion: "B/L o AWB",
      datos: { BL: "280785177" },
    });
  });

  it("un documento que solo menciona un número de BL, sin ser el formulario, no es un B/L", () => {
    const certificado = [
      "INSURANCE CERTIFICATE for the goods shipped under bill of lading",
      "B/L: 280785177",
      "Insured: DEMO IMPORTER SAS, shipment details and conditions of coverage apply",
    ].join("\n");
    expect(analizarDocumentoImportacion(certificado).clasificacion).not.toBe("B/L o AWB");
  });
});

describe("soportes del proveedor extranjero (texto con palabras partidas)", () => {
  it("reconoce un certificado de análisis y lee lote, producto y fecha", () => {
    const r = analizarDocumentoImportacion(
      "DEMO CHEMICALS LLC CERTIFICA TE OF ANALYSIS TO WHOM IT MA Y CONCERN DATE : 05 OCT OBER 2026 COMMODITY : HDPE X100 DEMO'S REFERENCE : 1-9.000 LOT NO. : 25000000000001 WE HEREBY CERTIFY THAT THE ABOVE GOODS ARE TESTED",
    );
    expect(r.clasificacion).toBe("Certificado de análisis (COA)");
    expect(r.datos).toEqual({
      Producto: "HDPE X100",
      "Lote del fabricante": "25000000000001",
      Fecha: "2026-10-05",
    });
  });

  it("reconoce la factura de venta del proveedor y unifica el formato de los montos", () => {
    const r = analizarDocumentoImportacion(
      "INVOICE Demo Chemicals LLC Bill To: Empresa Demo Colombia Invoice Number: 575000 Invoice Date: 21 November 2026 DUE DATE: 19 February 2027 Payment Terms: 90 days from B/L date CIF Buenaventura Invoice Amount: $ 29,700.00 FOB VALUE: 25.358,73 USD FREIGHT VALUE: 4.332,00 USD INSURANCE VALUE: 9,27 USD",
    );
    expect(r.clasificacion).toBe("Factura comercial");
    expect(r.datos).toMatchObject({
      "Factura No.": "575000",
      Fecha: "2026-11-21",
      Vence: "2027-02-19",
      "Total (USD)": "29,700.00",
      "FOB (USD)": "25,358.73",
      "Flete (USD)": "4,332.00",
      "Seguro (USD)": "9.27",
    });
  });

  it("no toma una proforma como factura comercial", () => {
    const r = analizarDocumentoImportacion(
      "PROFORMA INVOICE Demo Chemicals LLC Bill To: Empresa Demo Colombia Invoice Number: 1 CIF Buenaventura Invoice Amount: $ 10.00",
    );
    expect(r.clasificacion).toBe("Documento de correo");
  });

  it("reconoce lista de empaque y certificado de seguro", () => {
    const lista = analizarDocumentoImportacion(
      "TO WHOM IT MAY CONCERN CARRIER : DEMO LINE Container ID Seal Lot Bags ABCU1234567 3099 25000000000001 660 PACKING LIST DESCRIPTION OF GOODS WEIGHT NET WEIGHT GROSS WEIGHT",
    );
    expect(lista.clasificacion).toBe("Lista de empaque");
    expect(lista.datos["Contenedores"]).toBe("ABCU1234567");
    const seguro = analizarDocumentoImportacion(
      "INSURANCE CERTIFICATE Certificate of Insurance Reference No B100000000XX26 Loss or damage recoverable under this insurance is payable on surrender of the original certificate",
    );
    expect(seguro.clasificacion).toBe("Certificado de seguro");
    expect(seguro.datos["Certificado No."]).toBe("B100000000XX26");
  });

  it("lee BL, factura y arribo de la certificación de precios", () => {
    const r = analizarDocumentoImportacion(
      "Sres. Direccion de Impuestos y Aduanas Nacionales DIAN CERTIFICACION Con la presente hacemos constar que, se cerró negociación, para la importación. Este material fue despachado con el B L 280000001 , Factura No. 575000 fecha 21 de noviembre de 202 6 , fecha de arribo a Buenaventura el 17 de diciem bre de 202 6 , en el momento",
    );
    expect(r.clasificacion).toBe("Certificación de precios");
    expect(r.datos).toEqual({
      BL: "280000001",
      "Factura No.": "575000",
      "Arribo estimado": "2026-12-17",
    });
  });
});
