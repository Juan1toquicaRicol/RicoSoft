import { describe, expect, it } from "vitest";
import { verificarOrden } from "./verificar-orden";
import { itemVacio, type FormularioOrden, type ItemFormulario } from "./formulario";

const form: FormularioOrden = {
  fechaOrden: "2026-12-01",
  incoterm: "FOB",
  lugarPactado: "Shanghai",
  proveedorId: "p-1",
  proveedorExtranjero: "",
  proveedorNombreCatalogado: "Proveedor",
  paisOrigen: "China",
  moneda: "USD",
  trmPactada: 4000,
  tasaCambioFecha: "2026-12-01",
  tasaCambioFuente: "Pactada",
  formaPago: "Giro",
  condicionPago: "",
  detallePago: "",
  fechaRequeridaLlegada: "2027-01-15",
  responsableId: "u-1",
  observaciones: "Sin novedad",
};
const item: ItemFormulario = {
  ...itemVacio,
  descripcion: "Resina",
  referencia: "R1",
  referenciaProveedor: "P1",
  cantidad: 10,
  valorUnitarioFob: 3,
};
const verificar = (cambios: Partial<Parameters<typeof verificarOrden>[0]> = {}) =>
  verificarOrden({
    form,
    items: [item],
    proveedorNoCatalogado: false,
    trmDifiereMucho: false,
    diferenciaTrm: 0,
    ...cambios,
  });

describe("verificarOrden", () => {
  it("una orden completa no tiene nada pendiente", () => {
    expect(verificar()).toEqual({ errores: [], advertencias: [], recomendaciones: [] });
  });

  it("exige proveedor, país y una tasa mayor a cero, en la etapa 1", () => {
    const { errores } = verificar({
      form: { ...form, proveedorId: "", paisOrigen: "", trmPactada: 0 },
    });
    expect(errores).toHaveLength(3);
    expect(errores.every((e) => e.etapa === 1)).toBe(true);
  });

  it("un proveedor no catalogado necesita nombre", () => {
    const { errores } = verificar({
      form: { ...form, proveedorId: "" },
      proveedorNoCatalogado: true,
    });
    expect(errores.map((e) => e.texto)).toEqual(["Falta el nombre del proveedor no catalogado."]);
  });

  it("señala cada problema de un ítem en la etapa 2", () => {
    const { errores } = verificar({
      items: [{ ...item, descripcion: " ", unidadMedida: "", cantidad: 0, valorUnitarioFob: -1 }],
    });
    expect(errores.map((e) => e.texto)).toEqual([
      "Ítem 1: falta la descripción.",
      "Ítem 1: falta la unidad comercial.",
      "Ítem 1: la cantidad debe ser mayor a cero.",
      "Ítem 1: el FOB unitario no puede ser negativo.",
    ]);
  });

  it("una tasa alejada de la oficial avisa pero no bloquea", () => {
    const r = verificar({ trmDifiereMucho: true, diferenciaTrm: 0.05 });
    expect(r.errores).toEqual([]);
    expect(r.advertencias[0].texto).toContain("5.0%");
  });
});
