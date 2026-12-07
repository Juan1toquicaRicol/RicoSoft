import { z } from "zod";

export const CANALES_COBRO = ["Llamada", "WhatsApp", "Correo", "Visita", "Carta", "Otro"] as const;
export const RESULTADOS_COBRO = [
  "Contactado",
  "SinRespuesta",
  "PromesaPago",
  "Disputa",
  "Pagado",
  "NoLocalizado",
] as const;

export const clienteParamsSchema = z.object({
  clienteRowId: z.coerce.number({ required_error: "clienteRowId es requerido." }).int().positive(),
});

const fechaDia = z.coerce.date({ invalid_type_error: "Fecha inválida." });

export const crearGestionSchema = z
  .object({
    clienteNombre: z.string().trim().min(1, "El nombre del cliente es obligatorio.").max(255),
    canal: z.enum(CANALES_COBRO, { required_error: "El canal es obligatorio." }),
    resultado: z.enum(RESULTADOS_COBRO, { required_error: "El resultado es obligatorio." }),
    comentario: z
      .string()
      .trim()
      .max(4000, "El comentario es demasiado largo (máx. 4000).")
      .nullish(),
    montoPrometido: z.coerce.number().positive("El monto prometido debe ser mayor a 0.").nullish(),
    fechaPromesa: fechaDia.nullish(),
    proximaAccionFecha: fechaDia.nullish(),
  })
  .superRefine((d, ctx) => {
    if (d.resultado === "PromesaPago") {
      if (d.montoPrometido == null)
        ctx.addIssue({
          code: "custom",
          path: ["montoPrometido"],
          message: "Una promesa de pago requiere el monto prometido.",
        });
      if (d.fechaPromesa == null)
        ctx.addIssue({
          code: "custom",
          path: ["fechaPromesa"],
          message: "Una promesa de pago requiere la fecha prometida.",
        });
    } else if (d.montoPrometido != null || d.fechaPromesa != null) {
      ctx.addIssue({
        code: "custom",
        path: ["resultado"],
        message: "Monto y fecha de promesa solo aplican al resultado 'PromesaPago'.",
      });
    }
  });

export const resolverPromesaSchema = z.object({
  estado: z.enum(["CUMPLIDA", "INCUMPLIDA"], { required_error: "El estado es obligatorio." }),
});

export const rangoDiasQuerySchema = z.object({
  dias: z.coerce.number().int().min(1).max(365).default(90),
});
