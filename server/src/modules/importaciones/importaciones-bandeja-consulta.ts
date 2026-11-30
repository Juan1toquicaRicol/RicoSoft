import type { Prisma } from "@prisma/client";
import { z } from "zod";

/**
 * Consulta de la lista de correos de la Bandeja (búsqueda, filtros, orden y
 * paginación). Todo se resuelve en el servidor: el tenant lo pone SIEMPRE el
 * controlador desde la sesión (nunca viene de la consulta).
 */

/**
 * Estados de `ImportacionCorreo.estadoProcesamiento` que el backend realmente
 * asigna. `MATCHEADO` ya no se asigna desde el commit c0e56a6 y por eso no
 * forma parte de la lista: un filtro por ese valor se rechaza con 400.
 */
export const ESTADOS_PROCESAMIENTO_CORREO = [
  "PENDIENTE",
  "CLASIFICADO",
  "EXTRAIDO",
  "REQUIERE_REVISION",
  "RESUELTO",
  "ERROR",
] as const;
export type EstadoProcesamientoCorreo = (typeof ESTADOS_PROCESAMIENTO_CORREO)[number];

export const TAMANOS_PAGINA_CORREOS = [25, 50, 100] as const;
export const TAMANO_PAGINA_CORREOS_DEFECTO = 25;
export const MINIMO_CARACTERES_BUSQUEDA = 2;
export const MAXIMO_CARACTERES_BUSQUEDA = 100;

export const ORDENES_LISTA_CORREOS = ["fecha", "remitente", "estado", "responsable"] as const;

const mensajeEstado = `Estado no reconocido. Valores válidos: ${ESTADOS_PROCESAMIENTO_CORREO.join(", ")}.`;

export const consultaListaCorreosSchema = z.object({
  q: z
    .string()
    .trim()
    .min(MINIMO_CARACTERES_BUSQUEDA, {
      message: `La búsqueda requiere al menos ${MINIMO_CARACTERES_BUSQUEDA} caracteres.`,
    })
    .max(MAXIMO_CARACTERES_BUSQUEDA, {
      message: `La búsqueda admite como máximo ${MAXIMO_CARACTERES_BUSQUEDA} caracteres.`,
    })
    .optional(),
  estado: z
    .enum(ESTADOS_PROCESAMIENTO_CORREO, { errorMap: () => ({ message: mensajeEstado }) })
    .optional(),
  leido: z
    .enum(["true", "false"], { errorMap: () => ({ message: "leido debe ser true o false." }) })
    .optional(),
  requiereRevision: z.string().optional(),
  proveedorId: z.string().optional(),
  ordenCompraId: z.string().optional(),
  clasificacion: z.string().optional(),
  page: z.coerce
    .number({ invalid_type_error: "page debe ser un número entero mayor o igual a 1." })
    .int({ message: "page debe ser un número entero mayor o igual a 1." })
    .min(1, { message: "page debe ser un número entero mayor o igual a 1." })
    .max(100000, { message: "page fuera de rango." })
    .default(1),
  pageSize: z.coerce
    .number({ invalid_type_error: "pageSize inválido." })
    .refine((v) => (TAMANOS_PAGINA_CORREOS as readonly number[]).includes(v), {
      message: `pageSize debe ser uno de: ${TAMANOS_PAGINA_CORREOS.join(", ")}.`,
    })
    .default(TAMANO_PAGINA_CORREOS_DEFECTO),
  sort: z
    .enum(ORDENES_LISTA_CORREOS, {
      errorMap: () => ({ message: `sort debe ser uno de: ${ORDENES_LISTA_CORREOS.join(", ")}.` }),
    })
    .default("fecha"),
  order: z
    .enum(["asc", "desc"], { errorMap: () => ({ message: "order debe ser asc o desc." }) })
    .default("desc"),
});
export type ConsultaListaCorreos = z.infer<typeof consultaListaCorreosSchema>;

/**
 * Prisma NO escapa los comodines en `contains` (verificado contra SQL Server:
 * `contains: "_"` coincidió con todas las filas). En LIKE de SQL Server, `%`,
 * `_` y `[` tienen significado propio; encerrarlos entre corchetes los vuelve
 * texto literal sin necesitar la cláusula ESCAPE (que Prisma no expone).
 */
export function escaparComodinesLike(texto: string): string {
  return texto.replace(/[%_[]/g, (caracter) => `[${caracter}]`);
}

/**
 * Condición de búsqueda de texto (parcial, sin distinguir mayúsculas según la
 * intercalación de la base) sobre asunto, remitente, proveedor (nombre y NIT),
 * número de orden, nombre de adjunto y responsable. El cuerpo del correo queda
 * fuera a propósito: no tiene índice de texto completo (mejora futura).
 */
export function condicionBusquedaCorreos(q: string): Prisma.ImportacionCorreoWhereInput {
  const contiene = { contains: escaparComodinesLike(q) };
  return {
    OR: [
      { asunto: contiene },
      { remitente: contiene },
      { proveedor: { is: { OR: [{ nombre: contiene }, { nit: contiene }] } } },
      { ordenCompra: { is: { numeroOrden: contiene } } },
      { adjuntos: { some: { nombreOriginal: contiene } } },
      { responsable: { is: { nombre: contiene } } },
    ],
  };
}

/**
 * Orden estable: siempre desempata por id para que la paginación no repita ni
 * omita filas cuando varias comparten el mismo valor de ordenación.
 */
export function ordenamientoCorreos(
  sort: ConsultaListaCorreos["sort"],
  order: ConsultaListaCorreos["order"],
): Prisma.ImportacionCorreoOrderByWithRelationInput[] {
  switch (sort) {
    case "remitente":
      return [{ remitente: order }, { fechaRecibido: "desc" }, { id: "asc" }];
    case "estado":
      return [{ estadoProcesamiento: order }, { fechaRecibido: "desc" }, { id: "asc" }];
    case "responsable":
      return [{ responsable: { nombre: order } }, { fechaRecibido: "desc" }, { id: "asc" }];
    case "fecha":
    default:
      return [{ fechaRecibido: order }, { id: order }];
  }
}
