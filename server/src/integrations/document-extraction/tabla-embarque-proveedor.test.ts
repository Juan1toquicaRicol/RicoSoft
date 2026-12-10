import { describe, expect, it } from "vitest";
import { leerTablaEmbarqueProveedor } from "./tabla-embarque-proveedor";

const ENCABEZADOS = [
  "SO NUMBER",
  "PO CUSTOMER",
  "PORT",
  "ETD",
  "ETA",
  "SEA LINE",
  "BOOKING",
  "FREE TIME",
  "VESSEL",
];
const fila = (bl: string, etd = "21-nov", eta = "17-dic") => [
  "SO-1",
  "IMP 1",
  "BUENAVENTURA",
  etd,
  eta,
  "DEMO LINE",
  bl,
  "21",
  "DEMO VESSEL",
];
const correo = (...filas: string[][]) =>
  [
    "Buen día, la carga tiene fecha estimada de llegada.",
    "",
    ...ENCABEZADOS,
    ...filas.flat(),
    "",
    "Nota: texto final",
  ].join("\r\n");
const FECHA = new Date("2026-12-03T20:00:00Z");

describe("leerTablaEmbarqueProveedor", () => {
  it("lee ETA, ETD, naviera y buque de la fila del BL", () => {
    expect(leerTablaEmbarqueProveedor(correo(fila("280785177")), "280785177", FECHA)).toEqual({
      blAwb: "280785177",
      eta: "2026-12-17",
      etd: "2026-11-21",
      naviera: "DEMO LINE",
      buque: "DEMO VESSEL",
    });
  });

  it("con varias filas toma la del BL pedido", () => {
    const t = correo(fila("111111111", "01-nov", "02-dic"), fila("280785177"));
    expect(leerTablaEmbarqueProveedor(t, "280785177", FECHA)?.eta).toBe("2026-12-17");
    expect(leerTablaEmbarqueProveedor(t, "111111111", FECHA)?.eta).toBe("2026-12-02");
  });

  it("asigna el año más cercano a la fecha del correo (cambio de año)", () => {
    const t = correo(fila("280785177", "20-dic", "08-ene"));
    expect(leerTablaEmbarqueProveedor(t, "280785177", FECHA)).toMatchObject({
      etd: "2026-12-20",
      eta: "2027-01-08",
    });
  });

  it("ignora la tabla citada de un correo anterior", () => {
    const citado = correo(fila("280785177"))
      .split("\r\n")
      .map((l) => `> ${l}`)
      .join("\r\n");
    expect(
      leerTablaEmbarqueProveedor(`Gracias, recibido.\r\n${citado}`, "280785177", FECHA),
    ).toBeNull();
  });

  it("no devuelve nada sin tabla, con otro BL o si la celda ETA no es una fecha", () => {
    expect(leerTablaEmbarqueProveedor("BL 280785177 llega el 17", "280785177", FECHA)).toBeNull();
    expect(leerTablaEmbarqueProveedor(correo(fila("999999999")), "280785177", FECHA)).toBeNull();
    expect(
      leerTablaEmbarqueProveedor(correo(fila("280785177", "21-nov", "TBA")), "280785177", FECHA),
    ).toBeNull();
  });
});
