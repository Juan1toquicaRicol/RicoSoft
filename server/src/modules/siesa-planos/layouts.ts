import type { Campo, Layout, TipoCampo } from "./motor";

/**
 * Columnas tomadas de las plantillas oficiales de Siesa:
 * Imp-UnoEE-Inicial.xls, Imp-UnoEE-Final.xls, Imp-UnoEE-RC-CH-Posfechado-Prov.xls
 * e Imp-UnoEE-Recibo-Caja.xls.
 */

const campo = (
  nombre: string,
  inicio: number,
  tamano: number,
  tipo: TipoCampo,
  obligatorio = true,
  fijo?: string | number,
): Campo => ({ nombre, inicio, tamano, tipo, obligatorio, fijo });

/** Los cinco primeros campos son iguales en todos los registros. */
const cabecera = (tipoRegistro: number, subtipo: number): Campo[] => [
  campo("F_NUMERO_REG", 1, 7, "numerico"),
  campo("F_TIPO_REG", 8, 4, "numerico", true, tipoRegistro),
  campo("F_SUBTIPO_REG", 12, 2, "numerico", true, subtipo),
  campo("F_VERSION_REG", 14, 2, "numerico", true, 1),
  campo("F_CIA", 16, 3, "numerico"),
];

export const REGISTRO_INICIAL: Layout = {
  descripcion: "Inicio del archivo",
  longitud: 18,
  campos: cabecera(0, 0),
};

export const REGISTRO_FINAL: Layout = {
  descripcion: "Cierre del archivo",
  longitud: 18,
  campos: cabecera(9999, 0),
};

export const CHEQUE_ENCABEZADO: Layout = {
  descripcion: "Encabezado del recibo (357-10)",
  longitud: 449,
  campos: [
    ...cabecera(357, 10),
    // 0 = respeta el consecutivo del plano; 1 = lo asigna Siesa.
    campo("F_CONSEC_AUTO_REG", 19, 1, "numerico", true, 1),
    campo("F350_ID_CO", 20, 3, "alfa"),
    campo("F350_ID_TIPO_DOCTO", 23, 3, "alfa"),
    campo("F350_CONSEC_DOCTO", 26, 8, "numerico"),
    campo("F350_FECHA", 34, 8, "fecha"),
    campo("F357_ID_CAJA", 42, 3, "alfa"),
    campo("F357_FECHA_RECAUDO", 45, 8, "fecha"),
    campo("F350_ID_TERCERO", 53, 15, "alfa"),
    campo("F357_ID_MONEDA_INGRESO", 68, 3, "alfa"),
    campo("F357_VALOR_INGRESO", 71, 21, "moneda"),
    campo("F357_ID_MONEDA_APLICAR", 92, 3, "alfa"),
    campo("F357_VALOR_APLICAR_REAL", 95, 21, "moneda"),
    campo("F357_ID_COBRADOR", 116, 4, "alfa"),
    campo("F357_ID_UN", 120, 20, "alfa", false),
    campo("F357_ID_CCOSTO", 140, 15, "alfa", false),
    campo("F357_ID_FE", 155, 13, "alfa", false),
    // 150 = Cheque posfechado provisional.
    campo("F350_ID_CLASE_DOCTO", 168, 5, "numerico", true, 150),
    // 0 = En elaboración: Contabilidad lo revisa y aprueba en Siesa.
    campo("F350_IND_ESTADO", 173, 1, "numerico", true, 0),
    campo("F350_IND_IMPRESION", 174, 1, "numerico", true, 0),
    campo("F357_REFERENCIA", 175, 20, "alfa", false),
    campo("F350_NOTAS", 195, 255, "alfa", false),
  ],
};

export const CHEQUE_MEDIO_PAGO: Layout = {
  descripcion: "Cheque (357-11)",
  longitud: 466,
  campos: [
    ...cabecera(357, 11),
    campo("F350_ID_CO", 19, 3, "alfa"),
    campo("F350_ID_TIPO_DOCTO", 22, 3, "alfa"),
    campo("F350_CONSEC_DOCTO", 25, 8, "numerico"),
    campo("f358_IDENTIFICADOR_CHEQUE", 33, 8, "numerico"),
    campo("F358_ID_MEDIOS_PAGO", 41, 3, "alfa"),
    campo("F358_VALOR", 44, 21, "moneda"),
    campo("F358_ID_BANCO", 65, 10, "alfa"),
    campo("F358_NRO_CHEQUE", 75, 8, "numerico"),
    campo("F358_NRO_CUENTA", 83, 25, "alfa"),
    campo("F358_NRO_AUTORIZACION", 108, 10, "alfa", false),
    campo("F358_FECHA_CONSIGNACION", 118, 8, "fecha"),
    campo("F358_NOTAS", 126, 255, "alfa", false),
    // Consignación automática: no se usa.
    campo("F358_FECHA_CONSIGNACION_CG", 381, 8, "fecha", false),
    campo("F358_ID_CTA_BANCARIA_CG", 389, 3, "alfa", false),
    campo("F358_ID_CCOSTO_CG", 392, 15, "alfa", false),
    campo("F358_REFERENCIA_CG", 407, 30, "alfa", false),
    campo("F358_NRO_ALT_DOCTO_BANCO_CG", 437, 30, "alfa", false),
  ],
};

export const CHEQUE_APLICACION_CXC: Layout = {
  descripcion: "Factura que paga (357-12)",
  longitud: 121,
  campos: [
    ...cabecera(357, 12),
    campo("F350_ID_CO", 19, 3, "alfa"),
    campo("F350_ID_TIPO_DOCTO", 22, 3, "alfa"),
    campo("F350_CONSEC_DOCTO", 25, 8, "numerico"),
    campo("F353_IDENTIFICADOR_CHEQUE", 33, 8, "numerico"),
    campo("F353_ID_AUXILIAR_DOCTO_CRUCE", 41, 20, "alfa"),
    campo("F353_ID_CO_DOCTO_CRUCE", 61, 3, "alfa"),
    campo("F353_ID_UN_DOCTO_CRUCE", 64, 20, "alfa"),
    campo("F353_ID_SUCURSAL_DOCTO_CRUCE", 84, 3, "alfa"),
    campo("F353_ID_TIPO_DOCTO_CRUCE", 87, 3, "alfa"),
    campo("F353_CONSEC_DOCTO_CRUCE", 90, 8, "numerico"),
    campo("F353_NRO_CUOTA_CRUCE", 98, 3, "numerico"),
    campo("F354_VALOR_CR", 101, 21, "moneda"),
  ],
};

/*
 * Recibo de caja (plantilla Imp-UnoEE-Recibo-Caja.xls): hojas "R.C y otros
 * ingresos" (357-00), "Caja" (357-01) y "CxC" (357-02).
 */

/** Campo monetario que no usamos pero que Siesa espera en ceros. */
const enCero = (nombre: string, inicio: number) => campo(nombre, inicio, 21, "moneda", true, 0);
const vacio = (nombre: string, inicio: number, tamano: number) =>
  campo(nombre, inicio, tamano, "alfa", false);

export const RECIBO_ENCABEZADO: Layout = {
  descripcion: "Encabezado del recibo (357-00)",
  longitud: 559,
  campos: [
    ...cabecera(357, 0),
    campo("F_CONSEC_AUTO_REG", 19, 1, "numerico", true, 1),
    campo("F350_ID_CO", 20, 3, "alfa"),
    campo("F350_ID_TIPO_DOCTO", 23, 3, "alfa"),
    campo("F350_CONSEC_DOCTO", 26, 8, "numerico"),
    campo("F350_FECHA", 34, 8, "fecha"),
    campo("F357_ID_CAJA", 42, 3, "alfa"),
    campo("F357_FECHA_RECAUDO", 45, 8, "fecha"),
    campo("F350_ID_TERCERO", 53, 15, "alfa"),
    campo("F357_ID_MONEDA_INGRESO", 68, 3, "alfa"),
    campo("F357_VALOR_INGRESO", 71, 21, "moneda"),
    campo("F357_ID_MONEDA_APLICAR", 92, 3, "alfa"),
    campo("F357_VALOR_APLICAR_REAL", 95, 21, "moneda"),
    campo("F357_ID_COBRADOR", 116, 4, "alfa"),
    campo("F357_ID_UN", 120, 2, "alfa"),
    vacio("F357_ID_CCOSTO", 122, 15),
    campo("F357_ID_FE", 137, 13, "alfa"),
    // La misma clase que tienen en Siesa los recibos por consignación de Ricol.
    campo("F350_ID_CLASE_DOCTO", 150, 5, "numerico", true, 14),
    // 0 = En elaboración: Contabilidad lo revisa y aprueba en Siesa.
    campo("F350_IND_ESTADO", 155, 1, "numerico", true, 0),
    campo("F350_IND_IMPRESION", 156, 1, "numerico", true, 0),
    vacio("F350_NOTAS", 157, 255),
    vacio("F351_ID_AUXILIAR_AJUSTE", 412, 20),
    vacio("F351_ID_CCOSTO_AJUSTE", 432, 15),
    vacio("F351_ID_AUXILIAR_PP", 447, 20),
    vacio("F351_ID_CCOSTO_PP", 467, 15),
    vacio("F351_ID_AUXILIAR_OTRO_ING", 482, 20),
    vacio("F351_ID_TERCERO_OTRO_ING", 502, 15),
    vacio("F351_ID_SUCURSAL_OTRO_ING", 517, 3),
    vacio("F351_ID_CO_OTRO_ING", 520, 3),
    vacio("F351_ID_UN_OTRO_ING", 523, 2),
    vacio("F351_ID_CCOSTO_OTRO_ING", 525, 15),
    vacio("F357_REFERENCIA", 540, 20),
  ],
};

export const RECIBO_CAJA: Layout = {
  descripcion: "Consignación (357-01)",
  longitud: 446,
  campos: [
    ...cabecera(357, 1),
    campo("F350_ID_CO", 19, 3, "alfa"),
    campo("F350_ID_TIPO_DOCTO", 22, 3, "alfa"),
    campo("F350_CONSEC_DOCTO", 25, 8, "numerico"),
    campo("F358_ID_MEDIOS_PAGO", 33, 3, "alfa"),
    campo("F358_VALOR", 36, 21, "moneda"),
    vacio("F358_ID_BANCO", 57, 10),
    campo("F358_NRO_CHEQUE", 67, 8, "numerico", false),
    vacio("F358_NRO_CUENTA", 75, 25),
    vacio("F358_COD_SEGURIDAD", 100, 3),
    vacio("F358_NRO_AUTORIZACION", 103, 10),
    vacio("F358_FECHA_VCTO", 113, 8),
    campo("F358_REFERENCIA_OTROS", 121, 30, "alfa"),
    campo("F358_FECHA_CONSIGNACION", 151, 8, "fecha"),
    vacio("F358_ID_CAUSALES_DEVOLUCION", 159, 3),
    vacio("F358_ID_TERCERO", 162, 15),
    vacio("F358_NOTAS", 177, 255),
    vacio("F358_ID_CCOSTO", 432, 15),
  ],
};

export const RECIBO_CXC: Layout = {
  descripcion: "Factura que paga (357-02)",
  longitud: 158,
  campos: [
    ...cabecera(357, 2),
    campo("F350_ID_CO", 19, 3, "alfa"),
    campo("F350_ID_TIPO_DOCTO", 22, 3, "alfa"),
    campo("F350_CONSEC_DOCTO", 25, 8, "numerico"),
    campo("F353_ID_AUXILIAR_DOCTO_CRUCE", 33, 20, "alfa"),
    campo("F353_ID_CO_DOCTO_CRUCE", 53, 3, "alfa"),
    campo("F353_ID_UN_DOCTO_CRUCE", 56, 2, "alfa"),
    campo("F353_ID_SUCURSAL_DOCTO_CRUCE", 58, 3, "alfa"),
    campo("F353_ID_TIPO_DOCTO_CRUCE", 61, 3, "alfa"),
    campo("F353_CONSEC_DOCTO_CRUCE", 64, 8, "numerico"),
    campo("F353_NRO_CUOTA_CRUCE", 72, 3, "numerico"),
    campo("F354_VALOR_CR", 75, 21, "moneda"),
    enCero("F354_VALOR_APLICADO_PP", 96),
    enCero("F354_VALOR_APROVECHA", 117),
    enCero("F354_VALOR_RETENCION", 138),
  ],
};
