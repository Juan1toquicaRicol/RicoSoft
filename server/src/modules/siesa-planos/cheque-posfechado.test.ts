import { describe, expect, it } from "vitest";
import {
  generarChequePosfechado,
  repartirCheques,
  type DatosCheque,
  type FacturaAPagar,
} from "./cheque-posfechado";

const factura = (consecutivo: number, valor: number): FacturaAPagar => ({
  auxiliar: "13050505",
  co: "001",
  un: "99",
  sucursal: "001",
  tipoDocto: "FVE",
  consecutivo,
  cuota: 0,
  valor,
});
const cheque = (numero: string, valor: number, fechaConsignacion: string) => ({
  banco: "07",
  numero,
  cuenta: "123456789",
  valor,
  fechaConsignacion,
});

const datos: DatosCheque = {
  cia: 1,
  co: "001",
  caja: "005",
  fecha: "2026-12-10",
  tercero: "900000001",
  cobrador: "DR",
  notas: "Cheques de prueba ".repeat(30),
  cheques: [cheque("2002", 700000, "2027-02-10"), cheque("2001", 500000.5, "2027-01-10")],
  facturas: [factura(100, 800000), factura(101, 400000.5)],
};

/** Texto de una línea según posición inicial (desde 1) y tamaño de la plantilla. */
const campo = (linea: string, inicio: number, tamano: number) =>
  linea.slice(inicio - 1, inicio - 1 + tamano);

describe("repartirCheques", () => {
  it("parte los valores entre facturas sin perder centavos", () => {
    const r = repartirCheques(
      [cheque("1", 500000.5, "2027-01-10"), cheque("2", 700000, "2027-02-10")],
      datos.facturas,
    );
    expect(r.map((a) => [a.cheque, a.factura.consecutivo, a.valor])).toEqual([
      [1, 100, 500000.5],
      [2, 100, 299999.5],
      [2, 101, 400000.5],
    ]);
  });

  it("exige que cheques y facturas sumen igual", () => {
    expect(() => repartirCheques([cheque("1", 10, "2027-01-10")], [factura(1, 11)])).toThrow(
      /Deben ser iguales/,
    );
  });
});

describe("generarChequePosfechado", () => {
  const { lineas, contenido, total } = generarChequePosfechado(datos);
  const textos = lineas.map((l) => l.texto);

  it("genera inicio, encabezado, 2 cheques, 3 aplicaciones y cierre con su largo exacto", () => {
    expect(textos.map((t) => t.length)).toEqual([18, 449, 466, 466, 121, 121, 121, 18]);
    expect(textos.map((t) => t.slice(0, 7))).toEqual(
      textos.map((_, i) => String(i + 1).padStart(7, "0")),
    );
    expect(total).toBe(1200000.5);
    expect(contenido.endsWith("\r\n")).toBe(true);
  });

  it("encabezado: cada dato en su posición", () => {
    const l = textos[1];
    expect(campo(l, 8, 4)).toBe("0357");
    expect(campo(l, 12, 2)).toBe("10");
    expect(campo(l, 16, 3)).toBe("001");
    expect(campo(l, 19, 1)).toBe("1");
    expect(campo(l, 20, 6)).toBe("001RC ");
    expect(campo(l, 34, 8)).toBe("20261210");
    expect(campo(l, 42, 3)).toBe("005");
    expect(campo(l, 53, 15)).toBe("900000001      ");
    expect(campo(l, 68, 3)).toBe("COP");
    expect(campo(l, 71, 21)).toBe("+000000001200000.5000");
    expect(campo(l, 116, 4)).toBe("DR  ");
    expect(campo(l, 155, 13)).toBe("100101       ");
    expect(campo(l, 168, 7)).toBe("0015000");
    expect(campo(l, 195, 255)).toHaveLength(255);
  });

  it("cheques ordenados por fecha de consignación", () => {
    expect(campo(textos[2], 33, 8)).toBe("00000001");
    expect(campo(textos[2], 41, 3)).toBe("CHP");
    expect(campo(textos[2], 75, 8)).toBe("00002001");
    expect(campo(textos[2], 118, 8)).toBe("20270110");
    expect(campo(textos[3], 75, 8)).toBe("00002002");
    expect(campo(textos[2], 381, 86)).toBe(" ".repeat(86));
  });

  it("cada aplicación apunta al identificador de un cheque existente", () => {
    const cheques = textos.slice(2, 4).map((l) => campo(l, 33, 8));
    for (const l of textos.slice(4, 7)) expect(cheques).toContain(campo(l, 33, 8));
    expect(campo(textos[4], 41, 20)).toBe("13050505".padEnd(20));
    expect(campo(textos[4], 87, 14)).toBe("FVE00000100000");
    expect(campo(textos[4], 101, 21)).toBe("+000000000500000.5000");
  });

  it.each([
    [{ cheques: [] }, /al menos un cheque/],
    [{ facturas: [] }, /al menos una factura/],
    [{ facturas: [factura(1, -5)] }, /mayores que cero/],
    [{ cheques: [cheque("1", 1200000.5, "2026-12-09")] }, /anterior a la fecha/],
    [{ cheques: [cheque("123456789", 1200000.5, "2027-01-10")] }, /F358_NRO_CHEQUE/],
    [{ cobrador: "" }, /F357_ID_COBRADOR/],
  ])("rechaza %j", (cambio, mensaje) => {
    expect(() => generarChequePosfechado({ ...datos, ...cambio })).toThrow(mensaje);
  });
});
