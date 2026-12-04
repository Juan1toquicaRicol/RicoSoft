import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Bandeja agregada de documentos comerciales: filtros avanzados de la pestaña
 * Pedidos (estado visible, cliente, valor, proforma de origen) e ingesta
 * automática desde Siesa. Prisma, el estado de Siesa y la ingesta van mockeados.
 */
const m = vi.hoisted(() => ({
  pedidos: vi.fn(),
  compromiso: vi.fn(),
  autosync: vi.fn(),
  grupoProforma: vi.fn(),
  grupoPedido: vi.fn(),
}));

vi.mock("../../config/prisma", () => ({
  prisma: {
    cotizacion: { findMany: vi.fn(async () => []) },
    proforma: { findMany: vi.fn(async () => []), groupBy: m.grupoProforma },
    pedidoComercial: { findMany: m.pedidos, groupBy: m.grupoPedido },
  },
}));
vi.mock("./pedidos-compromiso.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./pedidos-compromiso.service")>()),
  obtenerCompromisoInventarioPedidos: m.compromiso,
}));
vi.mock("./pedidos-siesa.service", () => ({ sincronizarPedidosSiesaAutomatico: m.autosync }));

import { listarDocumentosComerciales, sugerirNombresDocumentos } from "./documentos.controller";
import { construirCompromiso, type ResumenSiesaPedido } from "./pedidos-compromiso.service";

const fila = (id: string, numero: number, erpRowId: number | null, valor: number) => ({
  id,
  numero,
  clienteNombre: `Cliente ${id}`,
  fecha: new Date(`2026-11-${10 + numero}`),
  estado: "LISTO_PARA_ERP",
  erpNumero: erpRowId ? `PDV-${erpRowId}` : null,
  proforma: null,
  items: [{ cantidad: 1, precioUnitario: valor }],
});

const resumen = (estadoUnoee: string): ResumenSiesaPedido => ({
  pdvRowId: 1,
  pdvNumero: 1,
  estadoOperativo: "Aprobado",
  estadoUnoee,
  cantidadPedida: 10,
  cantidadComprometida: 0,
  cantidadRemisionada: 0,
  cantidadFacturada: 0,
  lineas: 1,
  lineasComprometidas: 0,
});
const dto = (id: string, erpRowId: number | null, estadoUnoee?: string) =>
  construirCompromiso(
    { id, numero: 1, estado: "LISTO_PARA_ERP", erpRowId, erpEstadoSincronizacion: null },
    estadoUnoee ? resumen(estadoUnoee) : undefined,
  );

async function llamar(
  query: Record<string, string>,
  usuario: { isSuperadmin: boolean; permisos: string[] } = { isSuperadmin: true, permisos: [] },
  controlador: typeof listarDocumentosComerciales = listarDocumentosComerciales,
) {
  const req = {
    query,
    user: { id: "u1", nombre: "Ana", tenantId: "ten-1", ...usuario },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- cuerpo de respuesta de prueba, forma libre
  let body: any;
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn((b) => {
      body = b;
      return res;
    }),
  };
  await controlador(req as never, res as never);
  return { status: res.status.mock.calls[0]?.[0] ?? 200, body };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.autosync.mockResolvedValue(undefined);
  m.pedidos.mockResolvedValue([
    fila("a", 1, 10, 1000),
    fila("b", 2, 11, 5000),
    fila("c", 3, null, 9000),
  ]);
  m.compromiso.mockResolvedValue([
    dto("a", 10, "Cantidad Comprometida"),
    dto("b", 11, "Facturado"),
    dto("c", null),
  ]);
});

describe("GET /comercial/documentos — pestaña Pedidos", () => {
  it("ingesta los pedidos de Siesa al abrirla, con el tenant y el usuario de la sesión", async () => {
    await llamar({ tipo: "pedido", incluirCompromiso: "true" });
    expect(m.autosync).toHaveBeenCalledWith("ten-1", { id: "u1", nombre: "Ana" });
  });

  it("no ingesta en otras pestañas", async () => {
    await llamar({ tipo: "proforma" });
    await llamar({ tipo: "todos" });
    expect(m.autosync).not.toHaveBeenCalled();
  });

  it("filtra por el estado VISIBLE y el total/paginación reflejan el filtro", async () => {
    const { body } = await llamar({
      tipo: "pedido",
      incluirCompromiso: "true",
      estadoPedido: "Facturado",
    });
    expect(body.items.map((i: { id: string }) => i.id)).toEqual(["b"]);
    expect(body.total).toBe(1);
    // una sola consulta a Siesa para todos los candidatos (no una por página ni por pedido)
    expect(m.compromiso).toHaveBeenCalledTimes(1);
    expect(m.compromiso.mock.calls[0][1]).toHaveLength(3);
    expect(body.items[0].compromiso.siesa.estadoUnoee).toBe("Facturado");
  });

  it("'Pendiente de envío a ERP' = pedidos sin PDV vinculado", async () => {
    const { body } = await llamar({
      tipo: "pedido",
      incluirCompromiso: "true",
      estadoPedido: "Pendiente de envío a ERP",
    });
    expect(body.items.map((i: { id: string }) => i.id)).toEqual(["c"]);
  });

  it("sin filtro de estado solo consulta Siesa para los pedidos de la página", async () => {
    await llamar({ tipo: "pedido", incluirCompromiso: "true", pageSize: "2" });
    expect(m.compromiso).toHaveBeenCalledTimes(1);
    expect(m.compromiso.mock.calls[0][1]).toHaveLength(2);
  });

  it("rango de valor (sobre el valor de los ítems)", async () => {
    const { body } = await llamar({ tipo: "pedido", valorMin: "2000", valorMax: "6000" });
    expect(body.items.map((i: { id: string }) => i.id)).toEqual(["b"]);
    expect(body.total).toBe(1);
  });

  it("cliente y proforma de origen llegan a la consulta, siempre acotada al tenant", async () => {
    await llamar({ tipo: "pedido", cliente: "Acme", proformaNumero: "77", vendedorNombre: "Luz" });
    const where = m.pedidos.mock.calls[0][0].where;
    expect(where).toMatchObject({
      tenantId: "ten-1",
      clienteNombre: { contains: "Acme" },
      vendedorNombre: { contains: "Luz" },
      proforma: { is: { numero: 77 } },
    });
  });

  it("si Siesa falla la bandeja responde igual y avisa con compromisoDisponible=false", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    m.compromiso.mockRejectedValueOnce(new Error("caído"));
    const { status, body } = await llamar({ tipo: "pedido", incluirCompromiso: "true" });
    expect(status).toBe(200);
    expect(body.compromisoDisponible).toBe(false);
    expect(body.items).toHaveLength(3);
    error.mockRestore();
  });

  it("rechaza filtros inválidos", async () => {
    expect((await llamar({ tipo: "pedido", valorMin: "-1" })).status).toBe(400);
  });
});

describe("GET /comercial/documentos/sugerencias", () => {
  const sugerir = (q: Record<string, string>, usuario?: Parameters<typeof llamar>[1]) =>
    llamar(q, usuario, sugerirNombresDocumentos);

  beforeEach(() => {
    m.grupoProforma.mockResolvedValue([{ clienteNombre: "Acme Colombia" }]);
    m.grupoPedido.mockResolvedValue([
      { clienteNombre: "Acme S.A.S." },
      { clienteNombre: "Constructora Andina" },
    ]);
  });

  it("sugiere clientes parecidos de Proformas y Pedidos, siempre del tenant de la sesión", async () => {
    const { body } = await sugerir({ campo: "cliente", q: "acne" });
    expect(body.sugerencias).toEqual(expect.arrayContaining(["Acme S.A.S.", "Acme Colombia"]));
    expect(body.sugerencias).not.toContain("Constructora Andina");
    expect(m.grupoPedido.mock.calls[0][0].where).toMatchObject({ tenantId: "ten-1" });
    expect(m.grupoProforma.mock.calls[0][0].where).toMatchObject({ tenantId: "ten-1" });
  });

  it("vendedores: omite los vacíos", async () => {
    m.grupoProforma.mockResolvedValue([{ vendedorNombre: "Luz Marina" }, { vendedorNombre: null }]);
    m.grupoPedido.mockResolvedValue([{ vendedorNombre: "Luis Pérez" }]);
    const { body } = await sugerir({ campo: "vendedor", q: "lu" });
    expect(body.sugerencias.sort()).toEqual(["Luis Pérez", "Luz Marina"]);
    expect(m.grupoPedido.mock.calls[0][0].where).toMatchObject({
      vendedorNombre: { not: null },
    });
  });

  it("solo consulta las secciones que el usuario puede ver", async () => {
    await sugerir(
      { campo: "cliente", q: "acme" },
      { isSuperadmin: false, permisos: ["pedidos_comerciales.ver"] },
    );
    expect(m.grupoPedido).toHaveBeenCalled();
    expect(m.grupoProforma).not.toHaveBeenCalled();
  });

  it("respeta la pestaña (tipo) y rechaza parámetros inválidos", async () => {
    await sugerir({ campo: "cliente", tipo: "proforma", q: "acme" });
    expect(m.grupoPedido).not.toHaveBeenCalled();
    expect((await sugerir({ campo: "otro", q: "x" })).status).toBe(400);
    expect((await sugerir({ campo: "cliente", q: "" })).status).toBe(400);
  });
});

describe("pedidos en la bandeja llevan su cliente (para enlazar a la cartera)", () => {
  it("cada pedido trae su cliente (id y NIT) para enlazar a Cartera", async () => {
    m.pedidos.mockResolvedValue([
      { ...fila("a", 1, 10, 1000), clienteRowId: 2042, clienteNit: "900123456-7" },
    ]);
    const { body } = await llamar({ tipo: "pedido" });
    expect(body.items[0].clienteRowId).toBe(2042);
    expect(body.items[0].clienteNit).toBe("900123456-7");
  });
});
