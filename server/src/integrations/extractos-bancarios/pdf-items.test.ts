import { describe, it, expect } from "vitest";
import { extraerItemsPdf } from "./pdf-items";
import { leerExtracto } from "./lector-generico";
import { anchoAproximado, crearPdfSintetico, type TextoPosicionado } from "./pdf-sintetico";

/**
 * Punta a punta con un PDF REAL generado en la prueba (no un extracto de ningún
 * banco): pdf.js debe entregar posiciones y anchos, y el lector debe interpretarlos.
 */
const izq = (x: number, y: number, texto: string): TextoPosicionado => ({ x, y, texto });
const der = (derecha: number, y: number, texto: string): TextoPosicionado => ({
  x: derecha - anchoAproximado(texto),
  y,
  texto,
});

const pagina1: TextoPosicionado[] = [
  izq(40, 740, "EXTRACTO DE CUENTA - PRUEBA"),
  izq(40, 700, "Fecha"),
  izq(120, 700, "Descripción"),
  der(420, 700, "Débitos"),
  der(490, 700, "Créditos"),
  der(560, 700, "Saldo"),
  izq(40, 680, "01/12/2026"),
  izq(120, 680, "TRANSFERENCIA ACME SAS NIT 900.111.222"),
  der(490, 680, "1.500.000,00"),
  der(560, 680, "9.500.000,00"),
  izq(40, 660, "02/12/2026"),
  izq(120, 660, "PAGO A PROVEEDOR"),
  der(420, 660, "300.000,00"),
  der(560, 660, "9.200.000,00"),
];

describe("extraerItemsPdf (PDF real generado)", () => {
  it("entrega fragmentos con posición y ancho, página por página", async () => {
    const paginas = await extraerItemsPdf(
      crearPdfSintetico([pagina1, [izq(40, 700, "Página dos")]]),
    );
    expect(paginas).toHaveLength(2);
    expect(paginas[0].pagina).toBe(1);
    const fecha = paginas[0].items.find((i) => i.texto === "01/12/2026");
    expect(fecha).toBeDefined();
    expect(fecha!.x).toBeCloseTo(40, 0);
    expect(fecha!.y).toBeCloseTo(680, 0);
    expect(fecha!.ancho).toBeGreaterThan(30);
    // El importe alineado a la derecha: su borde derecho cae sobre el de su encabezado.
    const credito = paginas[0].items.find((i) => i.texto === "1.500.000,00")!;
    const encabezado = paginas[0].items.find((i) => i.texto.startsWith("Cr"))!;
    // Margen amplio: el generador de PDFs de prueba coloca los encabezados con un
    // ancho APROXIMADO de letras; lo que importa es que sea mucho menor que la
    // separación entre columnas (y que la tolerancia del lector, 35).
    expect(Math.abs(credito.x + credito.ancho - (encabezado.x + encabezado.ancho))).toBeLessThan(
      15,
    );
    expect(paginas[1].items[0].texto).toBe("Página dos");
  });

  it("un PDF sin ningún texto da páginas vacías (señal de documento escaneado)", async () => {
    const paginas = await extraerItemsPdf(crearPdfSintetico([[]]));
    expect(paginas).toHaveLength(1);
    expect(paginas[0].items).toEqual([]);
    expect(leerExtracto(paginas).hayTexto).toBe(false);
  });

  it("lanza con un archivo que no es un PDF válido (no lo trata como vacío)", async () => {
    await expect(
      extraerItemsPdf(Buffer.from("esto no es un pdf, solo texto")),
    ).rejects.toBeDefined();
  });
});

describe("PDF real → lector", () => {
  it("interpreta abonos y débitos por la columna, con métricas reales de fuente", async () => {
    const paginas = await extraerItemsPdf(crearPdfSintetico([pagina1]));
    const r = leerExtracto(paginas);
    expect(r.encabezadosReconocidos).toBe(true);
    expect(r.lineasNoInterpretadas).toBe(0);
    expect(r.movimientos).toHaveLength(2);
    expect(r.movimientos[0]).toMatchObject({
      valorAbs: 1500000,
      clasificacion: "ABONO_CIERTO",
      descripcion: "TRANSFERENCIA ACME SAS NIT 900.111.222",
    });
    expect(r.movimientos[1]).toMatchObject({ valorAbs: 300000, clasificacion: "DEBITO" });
  });

  it("el saldo corrido nunca se toma como valor del movimiento", async () => {
    const r = leerExtracto(await extraerItemsPdf(crearPdfSintetico([pagina1])));
    expect(r.movimientos.map((m) => m.valorAbs)).not.toContain(9500000);
    expect(r.movimientos.map((m) => m.valorAbs)).not.toContain(9200000);
  });
});
