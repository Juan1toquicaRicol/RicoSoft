import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Reconciliación del catálogo de permisos por tenant: los nombres/agrupadores
 * se siembran una sola vez, así que los de versiones anteriores del catálogo se
 * actualizan al vigente SOLO si nadie los personalizó. Sin base de datos.
 */
const m = vi.hoisted(() => ({
  findMany: vi.fn(),
  createMany: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
  prisma: { permiso: { findMany: m.findMany, createMany: m.createMany, update: m.update } },
}));

const { cambiosDeNombre, listarCatalogoPermisos } = await import("./permisos.service");
const { PERMISOS_SISTEMA } = await import("../../lib/permissions");

const fila = (codigo: string, nombre: string, modulo: string, extra: object = {}) => ({
  id: `id-${codigo}`,
  tenantId: "ten-1",
  codigo,
  nombre,
  descripcion: null,
  modulo,
  esSistema: true,
  activo: true,
  createdAt: new Date(),
  ...extra,
});

describe("cambiosDeNombre", () => {
  it("actualiza el nombre y el agrupador sembrados con el formato antiguo", () => {
    expect(cambiosDeNombre(fila("toma_fisica.ver", "Toma Fisica Ver", "Toma_fisica"))).toEqual({
      nombre: "Toma física · Ver",
      modulo: "Inventario y Producción",
    });
  });

  it("migra los nombres de Créditos a Cartera", () => {
    expect(cambiosDeNombre(fila("creditos.ver", "Créditos · Ver", "Créditos de Clientes"))).toEqual(
      { nombre: "Cartera · Ver", modulo: "Cartera" },
    );
    expect(cambiosDeNombre(fila("creditos.gestionar", "Creditos Gestionar", "Creditos"))).toEqual({
      nombre: "Cartera · Gestionar",
      modulo: "Cartera",
    });
  });

  it("respeta un nombre o agrupador personalizado por el administrador", () => {
    expect(cambiosDeNombre(fila("toma_fisica.ver", "Ver inventarios", "Mi grupo"))).toBeNull();
    expect(cambiosDeNombre(fila("toma_fisica.ver", "Toma Fisica Ver", "Mi grupo"))).toEqual({
      nombre: "Toma física · Ver",
    });
  });

  it("no cambia lo que ya está vigente", () => {
    expect(
      cambiosDeNombre(fila("toma_fisica.ver", "Toma física · Ver", "Inventario y Producción")),
    ).toBeNull();
  });

  it("ignora permisos personalizados y códigos fuera del catálogo", () => {
    expect(
      cambiosDeNombre(fila("dashboard.ver", "Dashboard Ver", "Dashboard", { esSistema: false })),
    ).toBeNull();
    expect(cambiosDeNombre(fila("contratos.ver", "Contratos Ver", "Contratos"))).toBeNull();
  });
});

describe("listarCatalogoPermisos", () => {
  beforeEach(() => {
    m.findMany.mockReset();
    m.createMany.mockReset();
    m.update.mockReset().mockResolvedValue({});
  });

  const sembrados = () =>
    Object.values(PERMISOS_SISTEMA).map((c) => ({ codigo: c })) as { codigo: string }[];

  it("actualiza las filas con nombre antiguo y devuelve los valores vigentes", async () => {
    m.findMany
      .mockResolvedValueOnce(sembrados()) // existentes (siembra)
      .mockResolvedValueOnce([fila("toma_fisica.ver", "Toma Fisica Ver", "Toma_fisica")]);

    const lista = await listarCatalogoPermisos("ten-1");

    expect(m.update).toHaveBeenCalledWith({
      where: { id: "id-toma_fisica.ver" },
      data: { nombre: "Toma física · Ver", modulo: "Inventario y Producción" },
    });
    expect(lista[0]).toMatchObject({
      nombre: "Toma física · Ver",
      modulo: "Inventario y Producción",
    });
  });

  it("no escribe nada si todo está vigente", async () => {
    m.findMany
      .mockResolvedValueOnce(sembrados())
      .mockResolvedValueOnce([
        fila("toma_fisica.ver", "Toma física · Ver", "Inventario y Producción"),
      ]);
    await listarCatalogoPermisos("ten-1");
    expect(m.update).not.toHaveBeenCalled();
  });

  it("oculta códigos legacy y filas de sistema de códigos que ya no existen", async () => {
    m.findMany
      .mockResolvedValueOnce(sembrados())
      .mockResolvedValueOnce([
        fila("cotizaciones.manipular", "Cotizaciones Manipular", "Cotizaciones"),
        fila("contratos.ver", "Contratos Ver", "Contratos"),
        fila("dashboard.ver", "Dashboard", "Gerencia", { esSistema: false }),
        fila("toma_fisica.ver", "Toma física · Ver", "Inventario y Producción"),
      ]);
    const codigos = (await listarCatalogoPermisos("ten-1")).map((p) => p.codigo);
    expect(codigos).toEqual(["dashboard.ver", "toma_fisica.ver"]);
  });
});
