import { z } from "zod";

export const consultarDisponibilidadSchema = z.object({
  itemRowId: z.coerce.number({ required_error: "itemRowId es requerido." }).int(),
  cantidad: z.coerce
    .number({ required_error: "cantidad es requerida." })
    .positive("cantidad debe ser mayor a 0."),
});

export const buscarProductosSchema = z.object({
  search: z.string().min(2, "Escribe al menos 2 caracteres para buscar."),
});

export const contextoProductoSchema = z.object({
  itemRowId: z.coerce.number({ required_error: "itemRowId es requerido." }).int(),
});

/** Lotes de un producto en un rango de fechas (ambos inclusivos, YYYY-MM-DD). */
export const lotesProductoSchema = z
  .object({
    itemRowId: z.coerce.number({ required_error: "itemRowId es requerido." }).int(),
    desde: z.coerce.date({ required_error: "La fecha inicial (desde) es requerida." }),
    hasta: z.coerce.date({ required_error: "La fecha final (hasta) es requerida." }),
  })
  .refine((v) => v.desde.getTime() <= v.hasta.getTime(), {
    message: "La fecha inicial no puede ser posterior a la fecha final.",
    path: ["desde"],
  });

// Un parámetro de query vacío ("?valorMin=") llega como "": se trata como ausente.
const vacioAUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const textoOpcional = z.preprocess(vacioAUndefined, z.string().trim().max(100).optional());

/** Bandeja paginada de facturas de venta (Gestión Comercial > Facturas). Fechas inclusivas. */
export const listarFacturasVentaSchema = z
  .object({
    page: z.coerce.number().int().positive().optional().default(1),
    pageSize: z.coerce.number().int().positive().max(100).optional().default(25),
    search: textoOpcional,
    cliente: textoOpcional,
    vendedor: textoOpcional,
    desde: z.preprocess(vacioAUndefined, z.coerce.date().optional()),
    hasta: z.preprocess(vacioAUndefined, z.coerce.date().optional()),
    valorMin: z.preprocess(vacioAUndefined, z.coerce.number().nonnegative().optional()),
    valorMax: z.preprocess(vacioAUndefined, z.coerce.number().nonnegative().optional()),
  })
  .refine((v) => !v.desde || !v.hasta || v.desde.getTime() <= v.hasta.getTime(), {
    message: "La fecha inicial no puede ser posterior a la fecha final.",
    path: ["desde"],
  })
  .refine((v) => v.valorMin === undefined || v.valorMax === undefined || v.valorMin <= v.valorMax, {
    message: "El valor mínimo no puede ser mayor que el máximo.",
    path: ["valorMin"],
  });

/** Factura de venta por su id interno de Siesa (f461_rowid_docto). */
export const detalleFacturaVentaSchema = z.object({
  docRowId: z.coerce
    .number({ required_error: "docRowId es requerido." })
    .int("docRowId inválido.")
    .positive("docRowId inválido."),
});

/** Facturas de un lote concreto de un producto. `lote` vacío = líneas sin lote. */
export const documentosLoteProductoSchema = lotesProductoSchema.and(
  z.object({
    lote: z.string().max(60, "El lote es demasiado largo.").default(""),
  }),
);

export const historicoClienteSchema = z.object({
  clienteRowId: z.coerce.number({ required_error: "clienteRowId es requerido." }).int(),
});

const paginacionClienteSchema = {
  clienteRowId: z.coerce.number({ required_error: "clienteRowId es requerido." }).int(),
  page: z.coerce.number().int().positive().optional().default(1),
  pageSize: z.coerce.number().int().positive().max(100).optional().default(25),
};

export const listarPedidosClienteSchema = z.object(paginacionClienteSchema);
export const listarRemisionesClienteSchema = z.object(paginacionClienteSchema);
export const listarFacturasClienteSchema = z
  .object({
    ...paginacionClienteSchema,
    desde: z.coerce.date().optional(),
    hasta: z.coerce.date().optional(),
  })
  .refine((v) => !v.desde || !v.hasta || v.desde.getTime() <= v.hasta.getTime(), {
    message: "La fecha inicial no puede ser posterior a la final.",
    path: ["desde"],
  });

/** Rango opcional (YYYY-MM-DD, ambos inclusivos) para los pedidos pendientes de facturar. */
export const pedidosPendientesFacturarSchema = z
  .object({
    desde: z.preprocess(vacioAUndefined, z.coerce.date().optional()),
    hasta: z.preprocess(vacioAUndefined, z.coerce.date().optional()),
  })
  .refine((v) => !v.desde || !v.hasta || v.desde.getTime() <= v.hasta.getTime(), {
    message: "La fecha inicial no puede ser posterior a la fecha final.",
    path: ["desde"],
  });

export const trazabilidadPedidoSchema = z.object({
  clienteRowId: z.coerce.number({ required_error: "clienteRowId es requerido." }).int(),
  pedidoRowId: z.coerce.number({ required_error: "pedidoRowId es requerido." }).int(),
});

export const detalleRemisionSchema = z.object({
  clienteRowId: z.coerce.number({ required_error: "clienteRowId es requerido." }).int(),
  remisionRowId: z.coerce.number({ required_error: "remisionRowId es requerido." }).int(),
});

export const clienteResumenSchema = z.object({
  clienteRowId: z.coerce.number({ required_error: "clienteRowId es requerido." }).int(),
});
