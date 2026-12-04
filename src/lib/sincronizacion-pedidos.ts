import type { LineaResumenSincronizacion } from "@/lib/sincronizacion-cotizaciones";

/** Resultado de POST /comercial/pedidos/siesa/sincronizar (ver pedidos-siesa.service.ts). */
export interface ResultadoSincronizacionPedidos {
  modo: "SIMULACION" | "GUARDADO";
  total: number;
  hayMas: boolean;
  nuevos: number;
  yaVinculados: number;
  creados: number;
  omitidos: number;
  errores: { erpRowId: number; consecutivo: string; motivo: string }[];
  advertencias: string[];
}

/**
 * Líneas del resumen que muestra el diálogo. Guardado: "Nuevos creados" /
 * "Ya vinculados" (+ omitidos y errores si los hay). Simulación: lo que SE
 * HARÍA ("Nuevos por crear" / "Ya vinculados").
 */
export function resumenSincronizacionPedidos(
  r: ResultadoSincronizacionPedidos,
): LineaResumenSincronizacion[] {
  const guardado = r.modo === "GUARDADO";
  const lineas: LineaResumenSincronizacion[] = [
    {
      etiqueta: guardado ? "Nuevos creados" : "Nuevos por crear",
      valor: guardado ? r.creados : r.nuevos,
      tono: "success",
    },
    { etiqueta: "Ya vinculados", valor: r.yaVinculados, tono: "info" },
  ];
  if (guardado) {
    if (r.omitidos > 0) {
      lineas.push({
        etiqueta: "Omitidos (otro proceso los vinculó)",
        valor: r.omitidos,
        tono: "neutral",
      });
    }
    if (r.errores.length > 0) {
      lineas.push({ etiqueta: "Con error", valor: r.errores.length, tono: "danger" });
    }
  }
  return lineas;
}
