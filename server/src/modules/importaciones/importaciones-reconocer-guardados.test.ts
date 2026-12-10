import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ find: vi.fn(), update: vi.fn(), texto: vi.fn() }));
vi.mock("../../config/prisma", () => ({
  prisma: { ordenCompraIntlDocumento: { findMany: m.find, updateMany: m.update } },
}));
vi.mock("../../integrations/document-extraction/pdf-text", () => ({
  extraerTextoPdf: async () => ({ textoCompleto: m.texto(), paginas: [] }),
}));

import { reconocerDocumentosGuardados } from "./importaciones-reconocer-guardados";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reconocer-"));
fs.writeFileSync(path.join(dir, "a.pdf"), "x");
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const guardado = JSON.stringify({
  clasificacion: "Documento de correo",
  legible: true,
  datos: {},
  destinos: ["Pagos · pago registrado"],
});
const relleno = " Texto adicional del documento para que se considere legible.".repeat(3);

beforeEach(() => {
  vi.clearAllMocks();
  m.find.mockResolvedValue([{ id: "d-1", ruta: "a.pdf", datosExtraidos: guardado }]);
});

describe("reconocerDocumentosGuardados", () => {
  it("corrige el tipo y conserva dónde estaba archivado, dentro del tenant", async () => {
    m.texto.mockReturnValue("No. 1 de 1 DO: 00000001-1 DI: 1000001 DAV: 2000002" + relleno);
    expect(await reconocerDocumentosGuardados("t-1", "o-1", dir)).toBe(1);
    expect(m.find.mock.calls[0][0].where).toMatchObject({ tenantId: "t-1", ordenCompraId: "o-1" });
    const { where, data } = m.update.mock.calls[0][0];
    expect(where).toMatchObject({ id: "d-1", tenantId: "t-1" });
    expect(JSON.parse(data.datosExtraidos)).toMatchObject({
      clasificacion: "Borrador de declaración",
      datos: { DO: "00000001-1", DI: "1000001" },
      destinos: ["Pagos · pago registrado"],
    });
  });

  it("si sigue sin reconocerse no escribe nada", async () => {
    m.texto.mockReturnValue("Una carta cualquiera." + relleno);
    expect(await reconocerDocumentosGuardados("t-1", "o-1", dir)).toBe(0);
    expect(m.update).not.toHaveBeenCalled();
  });

  it("no lee archivos fuera de la carpeta", async () => {
    m.find.mockResolvedValue([{ id: "d-1", ruta: "../fuera.pdf", datosExtraidos: guardado }]);
    expect(await reconocerDocumentosGuardados("t-1", "o-1", dir)).toBe(0);
    expect(m.texto).not.toHaveBeenCalled();
  });
});
