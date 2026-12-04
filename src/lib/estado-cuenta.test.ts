import { describe, expect, it } from "vitest";

import type { DocumentoCarteraSiesa } from "@/hooks/use-creditos";
import {
  SELECCION_COMPLETA,
  filasDocumentosEstadoCuenta,
  nombreArchivoEstadoCuenta,
  numeroDocumentoCartera,
  resumenEstadoCuenta,
  tituloEstadoCuenta,
  type EstadoCuentaCliente,
} from "./estado-cuenta";

const doc = (p: Partial<DocumentoCarteraSiesa>): DocumentoCarteraSiesa => ({
  tipoDocto: "FV",
  prefijo: "FE",
  consecutivo: 100,
  nroCuota: 1,
  fecha: "2026-11-01T00:00:00.000Z",
  vence: "2026-12-01T00:00:00.000Z",
  saldo: 1000,
  diasMora: 0,
  estado: "Al día",
  ...p,
});

const estado: EstadoCuentaCliente = {
  nombre: "RIMOPLASTICAS S.A.S.",
  nit: "800.123-4",
  cupoCredito: 200_000_000,
  carteraTotal: 151_358_456,
  carteraVencida: 0,
  carteraDocumentos: 13,
  pedidosPendientes: { cantidad: 5, valor: 136_582_250 },
  cupoDisponible: -87_940_706,
  bloqueadoCupo: true,
  bloqueadoMora: false,
  documentos: [],
};

describe("estado de cuenta", () => {
  it("número de documento: prefijo-consecutivo y cuota solo si hay varias", () => {
    expect(numeroDocumentoCartera(doc({}))).toBe("FE-100");
    expect(numeroDocumentoCartera(doc({ nroCuota: 3 }))).toBe("FE-100 (cuota 3)");
    expect(numeroDocumentoCartera(doc({ prefijo: null, consecutivo: null }))).toBe("—");
  });

  it("fechas de Siesa sin desfase de día y mora vacía si no hay", () => {
    const [fila] = filasDocumentosEstadoCuenta([doc({})]);
    expect(fila[2]).toBe("1/11/2026");
    expect(fila[3]).toBe("1/12/2026");
    expect(fila[5]).toBe("—");
    expect(filasDocumentosEstadoCuenta([doc({ diasMora: 12 })])[0][5]).toBe("12");
  });

  it("resumen incluye pedidos pendientes y el disponible negativo", () => {
    const r = Object.fromEntries(resumenEstadoCuenta(estado));
    expect(r["Pedidos pendientes (5)"]).toContain("136.582.250");
    expect(r["Cupo disponible"]).toContain("87.940.706");
    expect(r["Bloqueado por cupo"]).toBe("Sí");
    expect(r["Bloqueado por mora"]).toBe("No");
  });

  it("nombre de archivo seguro, con NIT y fecha", () => {
    expect(nombreArchivoEstadoCuenta(estado, new Date("2026-12-04T10:00:00Z"))).toBe(
      "estado-de-cartera-800-123-4-2026-12-04.pdf",
    );
  });

  it("título: ESTADO DE CARTERA {NOMBRE DEL CLIENTE} en mayúsculas", () => {
    expect(tituloEstadoCuenta(estado)).toBe("ESTADO DE CARTERA RIMOPLASTICAS S.A.S.");
    expect(tituloEstadoCuenta({ nombre: "  Plásticos del Norte " })).toBe(
      "ESTADO DE CARTERA PLÁSTICOS DEL NORTE",
    );
    expect(tituloEstadoCuenta({ nombre: null })).toBe("ESTADO DE CARTERA CLIENTE");
  });

  it("solo incluye los parámetros seleccionados en el resumen", () => {
    const sel = {
      ...SELECCION_COMPLETA,
      cupoTotal: false,
      carteraAbierta: false,
      carteraVencida: false,
      pedidosPendientes: false,
      bloqueos: false,
    };
    expect(resumenEstadoCuenta(estado, sel).map(([k]) => k)).toEqual(["Cupo disponible"]);
    const soloBloqueos = Object.fromEntries(
      Object.keys(SELECCION_COMPLETA).map((k) => [k, k === "bloqueos"]),
    ) as typeof SELECCION_COMPLETA;
    expect(resumenEstadoCuenta(estado, soloBloqueos).map(([k]) => k)).toEqual([
      "Bloqueado por cupo",
      "Bloqueado por mora",
    ]);
    expect(resumenEstadoCuenta(estado).length).toBe(7);
  });
});
