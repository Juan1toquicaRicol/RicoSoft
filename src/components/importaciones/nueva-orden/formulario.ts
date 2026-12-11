import { type NumeroEtapa } from "@/components/importaciones/etapas-orden-config";
import { type ItemOrdenInput } from "@/hooks/use-importaciones";

export const MONEDAS = ["USD", "EUR", "CNY", "GBP", "JPY"];

/** Ítem de formulario: extiende ItemOrdenInput con un marcador puramente
 * de UI (nunca se envía al backend, el schema del servidor ignora campos
 * desconocidos) para distinguir visualmente si vino de una búsqueda en
 * Siesa o fue capturado a mano. */
export type ItemFormulario = ItemOrdenInput & { _origen?: "siesa" | "manual" };

export const itemVacio: ItemFormulario = {
  descripcion: "",
  referencia: "",
  referenciaProveedor: "",
  unidadMedida: "KG",
  cantidad: 1,
  pesoKg: undefined,
  valorUnitarioFob: 0,
};

export function hoyISO() {
  return new Date().toISOString().slice(0, 10);
}

/** Datos de cabecera de la orden mientras se llena el formulario. */
export interface FormularioOrden {
  fechaOrden: string;
  incoterm: string;
  lugarPactado: string;
  proveedorId: string;
  proveedorExtranjero: string;
  proveedorNombreCatalogado: string;
  paisOrigen: string;
  moneda: string;
  trmPactada: number;
  tasaCambioFecha: string;
  tasaCambioFuente: "" | "Oficial" | "Pactada" | "Manual";
  formaPago: string;
  condicionPago: string;
  detallePago: string;
  fechaRequeridaLlegada: string;
  responsableId: string;
  observaciones: string;
}

export interface Verificacion {
  texto: string;
  /** Etapa visual del formulario a la que pertenece la regla (solo navegación). */
  etapa: NumeroEtapa;
  /** Solo errores de precisión decimal (alimenta camposConErrorPrecision). */
  campoId?: string;
  /** id del control a enfocar al ir a este error (precisión o fecha). */
  focoId?: string;
}

export interface SugerenciaImp {
  fechaOrden: string | null;
  incoterm: string | null;
  moneda: string | null;
  tasaLocal: number | null;
  condicionPago: string | null;
  origen: string | null;
  destino: string | null;
  notas: string | null;
  paisOrigen: string | null;
  proveedor: { id: string | null; nombre: string | null } | null;
  lineas: {
    movtoRowId: number;
    unidad: string | null;
    precioUnitario: number | null;
    subpartidaArancelariaId: string | null;
  }[];
}

export interface PrellenadoImp {
  numero: string;
  referenciaImportacion: string | null;
  fechaArribo: string | null;
  sugerencia: SugerenciaImp | null;
  items: ItemFormulario[];
}
