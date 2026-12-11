import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { VistaCartera } from "./vista-cartera";
import type {
  ClienteConciliacion,
  ResumenConciliacion,
  useClientesConciliacion,
} from "@/hooks/use-conciliacion-cartera";

/**
 * Renderizado estático (sin jsdom, como el resto de pruebas de componentes del
 * repo): fija que la copia de trabajo conserva la distribución de Créditos >
 * Cartera Siesa y suma lo propio de la conciliación.
 */
const resumen: ResumenConciliacion = {
  porRecaudar: 12_000_000,
  vencido: 5_000_000,
  porVencer: 1_000_000,
  alDia: 6_000_000,
  clientesEnMora: 1,
  clientes: 2,
  facturas: 3,
  descuentoPorReflejar: 1_000_000,
  saldoPorConciliar: 11_000_000,
  aplicacionesPorVerificar: 2,
  aplicacionesListas: 4,
};

const cliente: ClienteConciliacion = {
  terceroRowId: 1,
  cliente: "PLASTICOS ANDINOS SAS",
  nit: "900111222",
  saldo: 6_000_000,
  saldoPorConciliar: 5_000_000,
  descuentoPorReflejar: 1_000_000,
  vencido: 5_000_000,
  porVencer: 0,
  alDia: 1_000_000,
  diasMora: 40,
  vence: "2026-10-25T00:00:00.000Z",
  estado: "Vencido",
  aplicacionesPorVerificar: 1,
  documentos: [],
};

const datos = (over: Partial<ReturnType<typeof useClientesConciliacion>> = {}) =>
  ({
    items: [cliente],
    resumen,
    ultimaSincronizacion: null,
    sincronizacionEnCurso: false,
    disponible: true,
    motivo: "",
    total: 1,
    page: 1,
    totalPages: 1,
    loading: false,
    error: "",
    refresh: async () => undefined,
    sincronizar: async () => {
      throw new Error("no se usa");
    },
    ...over,
  }) as unknown as ReturnType<typeof useClientesConciliacion>;

describe("VistaCartera (misma distribución que Cartera Siesa)", () => {
  const html = renderToStaticMarkup(<VistaCartera datos={datos()} />);

  it("muestra los mismos 5 KPIs que Cartera Siesa", () => {
    for (const etiqueta of [
      "Por recaudar",
      "Vencido",
      "Por vencer",
      "Al día",
      "Clientes en mora",
    ]) {
      expect(html).toContain(etiqueta);
    }
  });

  it("incluye la barra de distribución, el filtro y la búsqueda como Cartera Siesa", () => {
    expect(html).toContain("del total por recaudar");
    expect(html).toContain("Buscar por cliente o NIT...");
    expect(html).toContain("El filtro y la búsqueda afectan solo la tabla");
  });

  it("la tabla tiene las columnas de Cartera Siesa más «Por conciliar»", () => {
    for (const col of [
      "Cliente",
      "Saldo por recaudar",
      "Por conciliar",
      "Saldo vencido",
      "Próximo vencimiento",
      "Días de mora",
      "Estado",
    ]) {
      expect(html).toContain(col);
    }
  });

  it("cada cliente se puede expandir y muestra su NIT, mora y lo aplicado sin verificar", () => {
    expect(html).toContain("PLASTICOS ANDINOS SAS");
    expect(html).toContain("NIT 900111222");
    expect(html).toContain("40 días");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("aplicado"); // «− $… aplicado»
  });

  it("suma lo propio de la conciliación: por conciliar, aplicado por reflejar y contadores", () => {
    expect(html).toContain("Aplicado por reflejar");
    expect(html).toContain("Listas para SIESA");
    expect(html).not.toContain("Por verificar reflejo");
    expect(html).toContain("saldo de SIESA − lo aplicado sin verificar");
  });

  it("sin clientes muestra el mensaje vacío, y cargando lo indica", () => {
    expect(renderToStaticMarkup(<VistaCartera datos={datos({ items: [], total: 0 })} />)).toContain(
      "No hay clientes con saldo pendiente.",
    );
    expect(
      renderToStaticMarkup(<VistaCartera datos={datos({ items: [], loading: true })} />),
    ).toContain("Cargando cartera...");
  });
});
