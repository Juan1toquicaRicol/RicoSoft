/**
 * Piezas compartidas de las gráficas de los tableros (Recharts). Antes cada
 * pantalla repetía su propio estilo de tooltip y usaba colores --chart-N que
 * no existían en styles.css: las barras salían negras y las líneas no se
 * dibujaban. Los colores viven ahora en styles.css (--chart-1..5, --chart-otros).
 */

/** Colores categóricos en orden fijo: la serie N siempre usa el color N. */
export const COLORES_SERIE = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
] as const;

export const COLOR_OTROS = "var(--chart-otros)";

/** Caja del tooltip, igual en todas las gráficas. */
export const ESTILO_TOOLTIP = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  fontSize: 12,
  color: "var(--popover-foreground)",
  boxShadow: "0 4px 12px rgba(15, 23, 42, 0.08)",
} as const;

/** Ejes discretos: sin línea ni marcas, texto secundario. */
export const PROPS_EJE = {
  tickLine: false,
  axisLine: false,
  fontSize: 12,
  stroke: "var(--muted-foreground)",
} as const;

/** Resalte al pasar el ratón sobre una barra (en vez del gris oscuro por defecto). */
export const CURSOR_BARRA = { fill: "var(--muted)" } as const;

/** Barras finas con el extremo de datos redondeado y anclado a la base. */
export const PROPS_BARRA = {
  radius: [4, 4, 0, 0] as [number, number, number, number],
  maxBarSize: 48,
};

export interface PuntoCategoria {
  etiqueta: string;
  valor: number;
}

/**
 * Una dona con más de 5 porciones no se puede leer: deja las 4 mayores y suma
 * el resto en "Otros" (gris). Con 5 o menos devuelve los datos ordenados.
 */
export function agruparEnOtros(datos: PuntoCategoria[], maximo = 5): PuntoCategoria[] {
  const ordenados = [...datos].filter((d) => d.valor > 0).sort((a, b) => b.valor - a.valor);
  if (ordenados.length <= maximo) return ordenados;
  const principales = ordenados.slice(0, maximo - 1);
  const resto = ordenados.slice(maximo - 1).reduce((s, d) => s + d.valor, 0);
  return [...principales, { etiqueta: "Otros", valor: resto }];
}

/**
 * Resumen en texto para lectores de pantalla: la gráfica sola no se puede
 * "leer" con un lector, así que se describe su punto más alto y más bajo.
 */
export function resumenSerie(
  titulo: string,
  datos: PuntoCategoria[],
  formato: (v: number) => string,
): string {
  const validos = datos.filter((d) => Number.isFinite(d.valor));
  if (validos.length === 0) return `${titulo}: sin datos.`;
  const mayor = validos.reduce((a, b) => (b.valor > a.valor ? b : a));
  const menor = validos.reduce((a, b) => (b.valor < a.valor ? b : a));
  return `${titulo}: ${validos.length} valores. Mayor ${mayor.etiqueta} con ${formato(mayor.valor)}; menor ${menor.etiqueta} con ${formato(menor.valor)}.`;
}
