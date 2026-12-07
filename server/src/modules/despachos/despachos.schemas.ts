import { z } from "zod";

export const crearDespachoSchema = z.object({
  siesaDocRowId: z.number({ required_error: "siesaDocRowId es requerido." }).int(),
  direccionEntrega: z.string().max(500).nullable().optional(),
  contactoEntrega: z.string().max(255).nullable().optional(),
  telefonoContacto: z.string().max(50).nullable().optional(),
  bodegaRowId: z.number().int().nullable().optional(),
  bodegaNombre: z.string().max(255).nullable().optional(),
  fechaEntregaEstimada: z.coerce.date().nullable().optional(),
});

export const crearDespachoDesdeRemisionSchema = z.object({
  pedidoId: z.string({ required_error: "pedidoId es requerido." }).uuid("pedidoId inválido."),
  remisionRowId: z.number({ required_error: "remisionRowId es requerido." }).int(),
  direccionEntrega: z.string().max(500).nullable().optional(),
  contactoEntrega: z.string().max(255).nullable().optional(),
  telefonoContacto: z.string().max(50).nullable().optional(),
  bodegaRowId: z.number().int().nullable().optional(),
  bodegaNombre: z.string().max(255).nullable().optional(),
  fechaEntregaEstimada: z.coerce.date().nullable().optional(),
});

/** Corrección del encabezado (dirección, contacto, fecha estimada, vehículo y conductor). */
export const actualizarDespachoSchema = z
  .object({
    direccionEntrega: z.string().max(500).nullable().optional(),
    contactoEntrega: z.string().max(255).nullable().optional(),
    telefonoContacto: z.string().max(50).nullable().optional(),
    bodegaRowId: z.number().int().nullable().optional(),
    bodegaNombre: z.string().max(255).nullable().optional(),
    fechaEntregaEstimada: z.coerce.date().nullable().optional(),
    vehiculoPlaca: z.string().max(20).nullable().optional(),
    vehiculoTipo: z.string().max(50).nullable().optional(),
    conductorNombre: z.string().max(255).nullable().optional(),
    conductorTelefono: z.string().max(50).nullable().optional(),
    /** Obligatorio al corregir un despacho ya entregado (queda en la auditoría). */
    motivo: z.string().trim().max(500).optional(),
  })
  .strict();

/** Eliminar un despacho exige el motivo: queda en la auditoría junto con un resumen de lo borrado. */
export const eliminarDespachoSchema = z.object({
  motivo: z
    .string({ required_error: "Indica el motivo de la eliminación." })
    .trim()
    .min(3, "Indica el motivo de la eliminación.")
    .max(500),
});

export const ESTADOS_DESPACHO = [
  "RECIBIDO",
  "PREPARANDO",
  "PREPARADO",
  "PENDIENTE_CARGUE",
  "CARGANDO",
  "CARGADO",
  "DESPACHADO",
  "EN_TRANSITO",
  "ENTREGADO",
  "ENTREGA_PARCIAL",
  "DEVUELTO",
  "CANCELADO",
] as const;

export const actualizarEstadoDespachoSchema = z.object({
  estado: z.enum(ESTADOS_DESPACHO, { required_error: "estado es requerido." }),
  observacion: z.string().max(500).nullable().optional(),
  vehiculoPlaca: z.string().max(20).nullable().optional(),
  vehiculoTipo: z.string().max(50).nullable().optional(),
  conductorNombre: z.string().max(255).nullable().optional(),
  conductorTelefono: z.string().max(50).nullable().optional(),
  recibidoPor: z.string().max(255).nullable().optional(),
});

export const actualizarLineaDespachoSchema = z.object({
  cantidadPreparada: z.number().min(0).nullable().optional(),
  cantidadDespachada: z.number().min(0).nullable().optional(),
  cantidadEntregada: z.number().min(0).nullable().optional(),
  observacion: z.string().max(500).nullable().optional(),
  /** Obligatorio al corregir las cantidades de un despacho ya entregado. */
  motivo: z.string().trim().max(500).optional(),
});

/**
 * Conjunto histórico FIJO de tipos de novedad. Los tipos vigentes viven ahora
 * en CatalogoValor (tipo="MOTIVO_NOVEDAD_DESPACHO", administrable desde
 * Configuración → Catálogos); esta lista queda solo como respaldo cuando el
 * catálogo aún no fue sembrado en la base (ver crearNovedad).
 */
export const TIPOS_NOVEDAD = [
  "PRODUCTO_FALTANTE",
  "DIRECCION_INCORRECTA",
  "CLIENTE_AUSENTE",
  "VEHICULO_NO_DISPONIBLE",
  "MERCANCIA_AVERIADA",
  "ENTREGA_PARCIAL",
  "RECHAZO_CLIENTE",
  "DEVOLUCION",
  "OTRA",
] as const;

export const crearNovedadSchema = z.object({
  // La validación contra el catálogo dinámico (por tenant) la hace el
  // controller: aquí solo la forma, para no fijar la lista en el esquema.
  tipo: z
    .string({ required_error: "tipo es requerido." })
    .trim()
    .min(1, "tipo es requerido.")
    .max(30, "tipo no puede superar 30 caracteres."),
  descripcion: z.string().min(1, "descripcion es requerida.").max(500),
});

export const resolverNovedadSchema = z.object({
  observacionResolucion: z.string().max(500).nullable().optional(),
});

export const listarDespachosSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  estado: z.enum(ESTADOS_DESPACHO).optional(),
  clienteSearch: z.string().optional(),
  bodegaRowId: z.coerce.number().int().optional(),
  conductorSearch: z.string().optional(),
  documentoSearch: z.string().trim().max(100).optional(),
  pedidoComercialId: z.string().uuid("pedidoComercialId inválido.").optional(),
  atrasados: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  desde: z.coerce.date().optional(),
  hasta: z.coerce.date().optional(),
});

export const documentosVentaParaDespachoSchema = z.object({
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
});
