import { z } from "zod";

/** Importe en COP con a lo sumo 2 decimales. */
const importe = z
  .number({ invalid_type_error: "El valor debe ser un número." })
  .positive("El valor debe ser mayor a cero.")
  .max(1_000_000_000_000, "El valor es demasiado grande.")
  .refine(
    (v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6,
    "El valor admite máximo 2 decimales.",
  );

/** Campos de texto del formulario de carga de un extracto (multipart). */
export const extractoCamposSchema = z.object({
  banco: z
    .string({ required_error: "Indica el banco del extracto." })
    .trim()
    .min(2, "Indica el banco del extracto.")
    .max(60, "El nombre del banco es demasiado largo (máx. 60)."),
  cuenta: z
    .string()
    .trim()
    .max(40, "La cuenta es demasiado larga (máx. 40).")
    .optional()
    .transform((v) => (v ? v : undefined)),
});

/** Relacionar (confirmar) un abono con una o varias facturas. */
export const confirmarAplicacionesSchema = z
  .object({
    origen: z.enum(["SUGERIDA", "MANUAL"], { message: "El origen debe ser SUGERIDA o MANUAL." }),
    aplicaciones: z
      .array(
        z.object({
          facturaId: z.string().uuid("Identificador de factura no válido."),
          valor: importe,
          /** Saldo de SIESA que la persona vio al decidir; si cambió, se rechaza (409). */
          saldoVisto: z.number({ invalid_type_error: "Falta el saldo visto de la factura." }),
        }),
      )
      .min(1, "Selecciona al menos una factura.")
      .max(50, "Máximo 50 facturas por abono."),
  })
  .refine(
    (d) => new Set(d.aplicaciones.map((a) => a.facturaId)).size === d.aplicaciones.length,
    "No repitas la misma factura en un mismo reparto.",
  );

/** Motivo obligatorio (anular o eliminar una aplicación). */
export const marcarEnviadasSchema = z.object({
  aplicacionIds: z
    .array(z.string().uuid("Identificador de aplicación no válido."))
    .min(1, "No hay pagos para marcar.")
    .max(500, "Son demasiados pagos en un solo archivo."),
});

export const motivoSchema = z.object({
  motivo: z
    .string({ required_error: "El motivo es obligatorio." })
    .trim()
    .min(5, "Escribe un motivo (mínimo 5 caracteres).")
    .max(255, "El motivo es demasiado largo (máx. 255)."),
});

/** Nota al verificar el reflejo (obligatoria cuando la observación no es COINCIDE; ver controlador). */
export const verificarReflejoSchema = z.object({
  nota: z
    .string()
    .trim()
    .max(500, "La nota es demasiado larga (máx. 500).")
    .optional()
    .transform((v) => (v ? v : undefined)),
});
