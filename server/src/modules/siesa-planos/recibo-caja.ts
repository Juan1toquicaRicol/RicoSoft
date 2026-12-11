import {
  RECIBO_CAJA,
  RECIBO_CXC,
  RECIBO_ENCABEZADO,
  REGISTRO_FINAL,
  REGISTRO_INICIAL,
} from "./layouts";
import { ErrorPlano, generarTxt, type Registro } from "./motor";

/**
 * Recibos de caja por consignación (transferencias recibidas). Funciones puras.
 * Un recibo por cada transferencia del extracto; todos van en un solo archivo.
 */

/**
 * Cómo registra Ricol en Siesa una consignación a su cuenta Bancolombia
 * (verificado en sus recibos reales, 2026-12-11). Las demás compañías y bancos
 * no están verificados y no se generan.
 */
export const RECIBO_RICOL = {
  cia: 1,
  co: "001",
  caja: "005",
  tipoDocto: "RC",
  medioPago: "CGS",
  moneda: "COP",
  unidadNegocio: "99",
  /** Concepto de flujo de efectivo "Recaudo de cartera". */
  flujoEfectivo: "100101",
  banco: /bancolombia/i,
} as const;

/** Una aplicación confirmada y lista para Siesa. */
export interface AplicacionDeTransferencia {
  facturaRowId: number;
  valor: number;
}

export interface Transferencia {
  movimientoId: string;
  /** AAAA-MM-DD en que entró la plata. */
  fecha: string;
  descripcion: string;
  banco: string;
  valor: number;
  /** Aplicaciones listas para Siesa. */
  aplicaciones: AplicacionDeTransferencia[];
}

/** La factura tal como está hoy en Siesa. */
export interface FacturaSiesa {
  rowid: number;
  tercero: string;
  terceroNombre: string;
  auxiliar: string;
  co: string;
  un: string;
  sucursal: string;
  tipoDocto: string;
  consecutivo: number;
  cuota: number;
  saldo: number;
  vendedor: string | null;
}

export interface Recibo {
  movimientoId: string;
  fecha: string;
  descripcion: string;
  valor: number;
  tercero: string;
  cliente: string;
  cobrador: string;
  facturas: (FacturaSiesa & { valor: number })[];
}

export interface Omitida {
  movimientoId: string;
  fecha: string;
  descripcion: string;
  valor: number;
  motivo: string;
}

const centavos = (v: number) => Math.round(v * 100);
const pesos = (c: number) => (c / 100).toLocaleString("es-CO");

/**
 * Decide qué transferencias pueden ir en el archivo. Ante cualquier duda la deja
 * fuera con el motivo: es preferible registrarla a mano que registrarla mal.
 */
export function planificarRecibos(
  transferencias: Transferencia[],
  facturas: FacturaSiesa[],
): { recibos: Recibo[]; omitidas: Omitida[] } {
  const porRowid = new Map(facturas.map((f) => [f.rowid, f]));
  /** Saldo que va quedando: dos transferencias del archivo pueden abonar a la misma factura. */
  const saldos = new Map(facturas.map((f) => [f.rowid, centavos(f.saldo)]));
  const recibos: Recibo[] = [];
  const omitidas: Omitida[] = [];

  for (const t of [...transferencias].sort((a, b) => a.fecha.localeCompare(b.fecha))) {
    const omitir = (motivo: string) =>
      omitidas.push({
        movimientoId: t.movimientoId,
        fecha: t.fecha,
        descripcion: t.descripcion,
        valor: t.valor,
        motivo,
      });

    if (!RECIBO_RICOL.banco.test(t.banco)) {
      omitir(`Solo está configurada la cuenta Bancolombia; este extracto es de "${t.banco}".`);
      continue;
    }
    const aplicado = t.aplicaciones.reduce((s, a) => s + centavos(a.valor), 0);
    const diferencia = centavos(t.valor) - aplicado;
    if (diferencia !== 0) {
      omitir(
        diferencia > 0
          ? `Faltan ${pesos(diferencia)} por relacionar con facturas (o ya se marcó una parte).`
          : "Lo relacionado supera el valor de la transferencia.",
      );
      continue;
    }
    const lineas = t.aplicaciones.map((a) => ({ a, f: porRowid.get(a.facturaRowId) }));
    if (lineas.some((l) => !l.f || (saldos.get(l.a.facturaRowId) ?? 0) < centavos(l.a.valor))) {
      omitir("Alguna factura ya no tiene ese saldo en Siesa. Revisa si el pago ya se registró.");
      continue;
    }
    const elegidas = lineas.map((l) => ({ ...l.f!, valor: l.a.valor }));
    if (new Set(elegidas.map((f) => f.tercero)).size > 1) {
      omitir("Paga facturas de varios clientes: regístrala a mano en Siesa.");
      continue;
    }
    const cobrador = elegidas[0].vendedor;
    if (!cobrador) {
      omitir("El cliente no tiene vendedor en Siesa y el cobrador es obligatorio.");
      continue;
    }
    for (const f of elegidas) saldos.set(f.rowid, saldos.get(f.rowid)! - centavos(f.valor));
    recibos.push({
      movimientoId: t.movimientoId,
      fecha: t.fecha,
      descripcion: t.descripcion,
      valor: t.valor,
      tercero: elegidas[0].tercero,
      cliente: elegidas[0].terceroNombre,
      cobrador,
      facturas: elegidas,
    });
  }
  return { recibos, omitidas };
}

/** Arma el archivo plano con todos los recibos. `fechaDocumento` es AAAA-MM-DD. */
export function generarArchivoRecibos(recibos: Recibo[], fechaDocumento: string) {
  if (recibos.length === 0) throw new ErrorPlano("No hay recibos para generar.");
  const comun = { F_CIA: RECIBO_RICOL.cia };
  const registros: Registro[] = [{ layout: REGISTRO_INICIAL, valores: comun }];

  recibos.forEach((r, i) => {
    // Consecutivo provisional distinto por recibo: une sus líneas; Siesa asigna el real.
    const documento = {
      ...comun,
      F350_ID_CO: RECIBO_RICOL.co,
      F350_ID_TIPO_DOCTO: RECIBO_RICOL.tipoDocto,
      F350_CONSEC_DOCTO: i + 1,
    };
    const notas = r.facturas.map((f) => `${f.tipoDocto} ${f.consecutivo}`).join(" - ");
    registros.push({
      layout: RECIBO_ENCABEZADO,
      valores: {
        ...documento,
        F350_FECHA: fechaDocumento,
        F357_ID_CAJA: RECIBO_RICOL.caja,
        F357_FECHA_RECAUDO: r.fecha,
        F350_ID_TERCERO: r.tercero,
        F357_ID_MONEDA_INGRESO: RECIBO_RICOL.moneda,
        F357_VALOR_INGRESO: r.valor,
        F357_ID_MONEDA_APLICAR: RECIBO_RICOL.moneda,
        F357_VALOR_APLICAR_REAL: r.valor,
        F357_ID_COBRADOR: r.cobrador,
        F357_ID_UN: RECIBO_RICOL.unidadNegocio,
        F357_ID_FE: RECIBO_RICOL.flujoEfectivo,
        F350_NOTAS: notas,
      },
    });
    registros.push({
      layout: RECIBO_CAJA,
      valores: {
        ...documento,
        F358_ID_MEDIOS_PAGO: RECIBO_RICOL.medioPago,
        F358_VALOR: r.valor,
        F358_REFERENCIA_OTROS: r.fecha.replace(/-/g, ""),
        F358_FECHA_CONSIGNACION: r.fecha,
      },
    });
    for (const f of r.facturas) {
      registros.push({
        layout: RECIBO_CXC,
        valores: {
          ...documento,
          F353_ID_AUXILIAR_DOCTO_CRUCE: f.auxiliar,
          F353_ID_CO_DOCTO_CRUCE: f.co,
          F353_ID_UN_DOCTO_CRUCE: f.un,
          F353_ID_SUCURSAL_DOCTO_CRUCE: f.sucursal,
          F353_ID_TIPO_DOCTO_CRUCE: f.tipoDocto,
          F353_CONSEC_DOCTO_CRUCE: f.consecutivo,
          F353_NRO_CUOTA_CRUCE: f.cuota,
          F354_VALOR_CR: f.valor,
        },
      });
    }
  });
  registros.push({ layout: REGISTRO_FINAL, valores: comun });
  return generarTxt(registros);
}
