import { describe, expect, it } from "vitest";
import {
  generarArchivoRecibos,
  planificarRecibos,
  type FacturaSiesa,
  type Transferencia,
} from "./recibo-caja";

const factura = (
  rowid: number,
  saldo: number,
  extra: Partial<FacturaSiesa> = {},
): FacturaSiesa => ({
  rowid,
  tercero: "900000001",
  terceroNombre: "CLIENTE DEMO",
  auxiliar: "13050505",
  co: "001",
  un: "99",
  sucursal: "001",
  tipoDocto: "FVE",
  consecutivo: 1000 + rowid,
  cuota: 0,
  saldo,
  vendedor: "0011",
  ...extra,
});

const transferencia = (extra: Partial<Transferencia> = {}): Transferencia => ({
  movimientoId: "m1",
  fecha: "2026-12-02",
  descripcion: "PAGO DE PROV CLIENTE DEMO",
  banco: "bancolombia",
  valor: 150000,
  aplicaciones: [
    { facturaRowId: 1, valor: 100000 },
    { facturaRowId: 2, valor: 50000 },
  ],
  ...extra,
});

const facturas = [factura(1, 100000), factura(2, 80000)];
const motivo = (t: Transferencia, f = facturas) => planificarRecibos([t], f).omitidas[0]?.motivo;

describe("planificarRecibos", () => {
  it("arma un recibo con las facturas que paga la transferencia", () => {
    const { recibos, omitidas } = planificarRecibos([transferencia()], facturas);
    expect(omitidas).toEqual([]);
    expect(recibos).toHaveLength(1);
    expect(recibos[0]).toMatchObject({ valor: 150000, tercero: "900000001", cobrador: "0011" });
    expect(recibos[0].facturas.map((f) => f.valor)).toEqual([100000, 50000]);
  });

  it("deja fuera una transferencia sin relacionar por completo", () => {
    expect(motivo(transferencia({ valor: 200000 }))).toMatch(/Faltan 50\.000/);
  });

  it("deja fuera la que paga una factura que ya no tiene saldo", () => {
    expect(motivo(transferencia(), [factura(1, 100000), factura(2, 10000)])).toMatch(/saldo/);
    expect(motivo(transferencia(), [factura(1, 100000)])).toMatch(/saldo/);
  });

  it("no gasta dos veces el mismo saldo dentro del archivo", () => {
    const unica = { valor: 100000, aplicaciones: [{ facturaRowId: 1, valor: 100000 }] };
    const r = planificarRecibos(
      [transferencia(unica), transferencia({ ...unica, movimientoId: "m2" })],
      facturas,
    );
    expect(r.recibos).toHaveLength(1);
    expect(r.omitidas[0].movimientoId).toBe("m2");
  });

  it("deja fuera otros bancos, varios clientes y clientes sin vendedor", () => {
    expect(motivo(transferencia({ banco: "Davivienda" }))).toMatch(/Bancolombia/);
    expect(motivo(transferencia(), [facturas[0], factura(2, 80000, { tercero: "800" })])).toMatch(
      /varios clientes/,
    );
    expect(motivo(transferencia(), [factura(1, 100000, { vendedor: null }), facturas[1]])).toMatch(
      /vendedor/,
    );
  });
});

describe("generarArchivoRecibos", () => {
  const { recibos } = planificarRecibos([transferencia()], facturas);
  const { lineas, contenido } = generarArchivoRecibos(recibos, "2026-12-11");

  it("escribe inicio, encabezado, consignación, una línea por factura y cierre", () => {
    expect(lineas.map((l) => l.longitud)).toEqual([18, 559, 446, 158, 158, 18]);
    expect(contenido.endsWith("\r\n")).toBe(true);
  });

  it("pone cada dato en la posición de la plantilla", () => {
    const col = (linea: number, inicio: number, tamano: number) =>
      lineas[linea].texto.slice(inicio - 1, inicio - 1 + tamano);
    expect(col(1, 8, 6)).toBe("035700");
    expect(col(1, 23, 3)).toBe("RC ");
    expect(col(1, 34, 8)).toBe("20261211");
    expect(col(1, 42, 3)).toBe("005");
    expect(col(1, 45, 8)).toBe("20261202");
    expect(col(1, 71, 21)).toBe("+000000000150000.0000");
    expect(col(1, 150, 5)).toBe("00014");
    expect(col(1, 155, 1)).toBe("0");
    expect(col(2, 33, 3)).toBe("CGS");
    expect(col(2, 121, 8)).toBe("20261202");
    expect(col(3, 64, 8)).toBe("00001001");
    expect(col(3, 75, 21)).toBe("+000000000100000.0000");
    expect(col(3, 138, 21)).toBe("+000000000000000.0000");
  });

  it("numera cada recibo con un consecutivo distinto", () => {
    const dos = generarArchivoRecibos([recibos[0], recibos[0]], "2026-12-11").lineas;
    const encabezados = dos.filter((l) => l.texto.slice(7, 13) === "035700");
    expect(encabezados.map((l) => l.texto.slice(25, 33))).toEqual(["00000001", "00000002"]);
  });
});
