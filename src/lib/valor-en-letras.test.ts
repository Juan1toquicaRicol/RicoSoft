import { describe, expect, it } from "vitest";
import { valorEnLetrasCOP } from "./valor-en-letras";

describe("valorEnLetrasCOP", () => {
  it("convierte el ejemplo de la factura", () => {
    expect(valorEnLetrasCOP(1713273)).toBe(
      "UN MILLON SETECIENTOS TRECE MIL DOSCIENTOS SETENTA Y TRES PESOS M/CTE",
    );
  });
  it("casos límite", () => {
    expect(valorEnLetrasCOP(0)).toBe("CERO PESOS M/CTE");
    expect(valorEnLetrasCOP(100)).toBe("CIEN PESOS M/CTE");
    expect(valorEnLetrasCOP(21000)).toBe("VEINTIUN MIL PESOS M/CTE");
    expect(valorEnLetrasCOP(2_000_000)).toBe("DOS MILLONES DE PESOS M/CTE");
    expect(valorEnLetrasCOP(1_000)).toBe("MIL PESOS M/CTE");
  });
});
