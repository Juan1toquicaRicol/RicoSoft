import {
  CHEQUE_APLICACION_CXC,
  CHEQUE_ENCABEZADO,
  CHEQUE_MEDIO_PAGO,
  REGISTRO_FINAL,
  REGISTRO_INICIAL,
} from "./layouts";
import { ErrorPlano, generarTxt, type Registro } from "./motor";

/** Códigos que usa Ricol en Siesa (verificados en su base, 2026-12-10). */
export const VALORES_SIESA = {
  tipoDocto: "RC",
  medioPago: "CHP",
  moneda: "COP",
  unidadNegocio: "99",
  /** Concepto de flujo de efectivo "Recaudo de cartera". */
  flujoEfectivo: "100101",
} as const;

/** Con consecutivo automático Siesa lo reemplaza; el campo igual debe venir. */
const CONSECUTIVO_PROVISIONAL = 1;

export interface Cheque {
  banco: string;
  numero: string;
  cuenta: string;
  valor: number;
  fechaConsignacion: string;
}

export interface FacturaAPagar {
  auxiliar: string;
  co: string;
  un: string;
  sucursal: string;
  tipoDocto: string;
  consecutivo: number;
  cuota: number;
  valor: number;
}

export interface DatosCheque {
  cia: number;
  co: string;
  caja: string;
  fecha: string;
  tercero: string;
  cobrador: string;
  referencia?: string;
  notas?: string;
  cheques: Cheque[];
  /** En el orden en que se deben ir pagando (la más antigua primero). */
  facturas: FacturaAPagar[];
}

export interface Aplicacion {
  /** Identificador del cheque dentro del recibo (1, 2, ...). */
  cheque: number;
  factura: FacturaAPagar;
  valor: number;
}

const centavos = (v: number) => Math.round(v * 100);

/**
 * Reparte los cheques (por fecha de consignación) entre las facturas (en el orden
 * recibido). Un cheque puede cubrir varias facturas y una factura varios cheques.
 */
export function repartirCheques(cheques: Cheque[], facturas: FacturaAPagar[]): Aplicacion[] {
  const totalCheques = cheques.reduce((s, c) => s + centavos(c.valor), 0);
  const totalFacturas = facturas.reduce((s, f) => s + centavos(f.valor), 0);
  if (totalCheques !== totalFacturas) {
    throw new ErrorPlano(
      `Los cheques suman ${(totalCheques / 100).toLocaleString("es-CO")} y lo aplicado a facturas suma ${(totalFacturas / 100).toLocaleString("es-CO")}. Deben ser iguales.`,
    );
  }
  const aplicaciones: Aplicacion[] = [];
  let indice = 0;
  let pendiente = facturas.length ? centavos(facturas[0].valor) : 0;
  cheques.forEach((cheque, i) => {
    let disponible = centavos(cheque.valor);
    while (disponible > 0 && indice < facturas.length) {
      const valor = Math.min(disponible, pendiente);
      aplicaciones.push({ cheque: i + 1, factura: facturas[indice], valor: valor / 100 });
      disponible -= valor;
      pendiente -= valor;
      if (pendiente === 0) {
        indice += 1;
        pendiente = indice < facturas.length ? centavos(facturas[indice].valor) : 0;
      }
    }
  });
  return aplicaciones;
}

export function generarChequePosfechado(datos: DatosCheque) {
  if (datos.cheques.length === 0) throw new ErrorPlano("Agrega al menos un cheque.");
  if (datos.facturas.length === 0) throw new ErrorPlano("Marca al menos una factura.");
  if ([...datos.cheques, ...datos.facturas].some((x) => !(centavos(x.valor) > 0))) {
    throw new ErrorPlano("Todos los valores deben ser mayores que cero.");
  }
  const antesDeLaFecha = datos.cheques.find((c) => c.fechaConsignacion < datos.fecha);
  if (antesDeLaFecha) {
    throw new ErrorPlano(
      `El cheque ${antesDeLaFecha.numero} tiene fecha de consignación anterior a la fecha del recibo.`,
    );
  }

  const cheques = [...datos.cheques].sort((a, b) =>
    a.fechaConsignacion.localeCompare(b.fechaConsignacion),
  );
  const aplicaciones = repartirCheques(cheques, datos.facturas);
  const total = cheques.reduce((s, c) => s + centavos(c.valor), 0) / 100;

  const comun = { F_CIA: datos.cia };
  const documento = {
    ...comun,
    F350_ID_CO: datos.co,
    F350_ID_TIPO_DOCTO: VALORES_SIESA.tipoDocto,
    F350_CONSEC_DOCTO: CONSECUTIVO_PROVISIONAL,
  };
  const registros: Registro[] = [
    { layout: REGISTRO_INICIAL, valores: comun },
    {
      layout: CHEQUE_ENCABEZADO,
      valores: {
        ...documento,
        F350_FECHA: datos.fecha,
        F357_ID_CAJA: datos.caja,
        F357_FECHA_RECAUDO: datos.fecha,
        F350_ID_TERCERO: datos.tercero,
        F357_ID_MONEDA_INGRESO: VALORES_SIESA.moneda,
        F357_VALOR_INGRESO: total,
        F357_ID_MONEDA_APLICAR: VALORES_SIESA.moneda,
        F357_VALOR_APLICAR_REAL: total,
        F357_ID_COBRADOR: datos.cobrador,
        F357_ID_UN: VALORES_SIESA.unidadNegocio,
        F357_ID_FE: VALORES_SIESA.flujoEfectivo,
        F357_REFERENCIA: datos.referencia,
        F350_NOTAS: datos.notas,
      },
    },
    ...cheques.map((cheque, i) => ({
      layout: CHEQUE_MEDIO_PAGO,
      valores: {
        ...documento,
        f358_IDENTIFICADOR_CHEQUE: i + 1,
        F358_ID_MEDIOS_PAGO: VALORES_SIESA.medioPago,
        F358_VALOR: cheque.valor,
        F358_ID_BANCO: cheque.banco,
        F358_NRO_CHEQUE: cheque.numero,
        F358_NRO_CUENTA: cheque.cuenta,
        F358_FECHA_CONSIGNACION: cheque.fechaConsignacion,
      },
    })),
    ...aplicaciones.map((a) => ({
      layout: CHEQUE_APLICACION_CXC,
      valores: {
        ...documento,
        F353_IDENTIFICADOR_CHEQUE: a.cheque,
        F353_ID_AUXILIAR_DOCTO_CRUCE: a.factura.auxiliar,
        F353_ID_CO_DOCTO_CRUCE: a.factura.co,
        F353_ID_UN_DOCTO_CRUCE: a.factura.un,
        F353_ID_SUCURSAL_DOCTO_CRUCE: a.factura.sucursal,
        F353_ID_TIPO_DOCTO_CRUCE: a.factura.tipoDocto,
        F353_CONSEC_DOCTO_CRUCE: a.factura.consecutivo,
        F353_NRO_CUOTA_CRUCE: a.factura.cuota,
        F354_VALOR_CR: a.valor,
      },
    })),
    { layout: REGISTRO_FINAL, valores: comun },
  ];

  return { ...generarTxt(registros), total, aplicaciones };
}
