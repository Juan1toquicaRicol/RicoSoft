import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import request from "supertest";
import {
  crearPdfSintetico,
  anchoAproximado,
  type TextoPosicionado,
} from "../../integrations/extractos-bancarios/pdf-sintetico";

/**
 * Flujo de conciliación (extractos, movimientos, aplicaciones) con el router REAL,
 * el requirePermission REAL, el middleware de subida REAL (multer) y el lector de
 * PDF REAL; sin base de datos ni SIESA (simulados). La sesión se fija con
 * authenticateJWT sustituido.
 */
const m = vi.hoisted(() => {
  const db = {
    extractoBancario: {
      findFirst: vi.fn(),
      create: vi.fn(),
      count: vi.fn(),
      findMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    extractoMovimiento: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      createMany: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
      groupBy: vi.fn(),
    },
    carteraConciliacionFactura: { findMany: vi.fn() },
    carteraConciliacionAplicacion: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      aggregate: vi.fn(),
      groupBy: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
      count: vi.fn(),
    },
    auditoria: { create: vi.fn() },
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
  };
  return { permisos: [] as string[], isSuperadmin: false, db };
});

vi.mock("../../config/prisma", () => ({ prisma: {} }));
vi.mock("../../lib/tenant-prisma", () => ({ getTenantPrisma: vi.fn(() => m.db) }));
vi.mock("../../lib/siesa-tenant", () => ({ resolverCiaSiesa: vi.fn(async () => 1) }));
vi.mock("../integraciones-siesa/siesa-cartera-conciliacion.service", () => ({
  leerFacturasVentaAbiertasSiesa: vi.fn(),
  leerEstadoFilasSiesa: vi.fn(),
}));
vi.mock("../../middleware/auth.middleware", async () => {
  const real = await vi.importActual<typeof import("../../middleware/auth.middleware")>(
    "../../middleware/auth.middleware",
  );
  return {
    ...real,
    authenticateJWT: (req: { user?: unknown }, _res: unknown, next: () => void) => {
      req.user = {
        id: "11111111-1111-4111-8111-111111111111",
        tenantId: "ten-A",
        nombre: "Usuario A",
        isSuperadmin: m.isSuperadmin,
        permisos: m.permisos,
      };
      next();
    },
  };
});

const { default: router } = await import("./conciliacion-cartera.routes");
const { leerEstadoFilasSiesa } =
  await import("../integraciones-siesa/siesa-cartera-conciliacion.service");
const { permisosRequeridos } = await import("../../lib/catalogo-permisos");
const { PERMISOS_SISTEMA } = await import("../../lib/permissions");
const { UPLOADS_DIR_EXTRACTOS } = await import("../../middleware/upload.middleware");

const app = express();
app.use(express.json());
app.use("/api/cc", router);

const TMP_DIR = path.join(UPLOADS_DIR_EXTRACTOS, "..", "_tmp");
/**
 * ¿Queda en la carpeta temporal compartida una copia EXACTA de este contenido?
 * Se busca por CONTENIDO y no listando la carpeta: otros archivos de prueba,
 * que Vitest ejecuta en paralelo, escriben y borran archivos en la misma
 * carpeta, y comparar listados completos daba falsos fallos intermitentes.
 */
const hayCopiaEnTmp = (contenido: Buffer): boolean => {
  if (!fs.existsSync(TMP_DIR)) return false;
  for (const nombre of fs.readdirSync(TMP_DIR)) {
    try {
      if (fs.readFileSync(path.join(TMP_DIR, nombre)).equals(contenido)) return true;
    } catch {
      /* otro proceso lo borró entre el listado y la lectura */
    }
  }
  return false;
};
/** Añade un comentario PDF único al final: su copia temporal se reconoce y ningún otro test la comparte. */
const conIdentificador = (pdf: Buffer): Buffer =>
  Buffer.concat([
    pdf,
    Buffer.from(
      `
%id-${crypto.randomUUID()}
`,
      "latin1",
    ),
  ]);

const ID = "22222222-2222-4222-8222-222222222222";
const FACTURA_A = "33333333-3333-4333-8333-333333333333";
const FACTURA_B = "44444444-4444-4444-8444-444444444444";
const conAmbos = () => permisosRequeridos(PERMISOS_SISTEMA.CREDITOS_CONCILIAR);
const soloVer = () => [PERMISOS_SISTEMA.CREDITOS_VER];
const soloConciliar = () => [PERMISOS_SISTEMA.CREDITOS_CONCILIAR];

const d = (n: number) =>
  ({ toString: () => String(n), valueOf: () => n, toNumber: () => n }) as never;

beforeEach(() => {
  m.permisos = [];
  m.isSuperadmin = false;
  vi.clearAllMocks();
  m.db.$transaction.mockImplementation(async (fn: (tx: typeof m.db) => unknown) => fn(m.db));
  m.db.auditoria.create.mockResolvedValue({});
  m.db.extractoBancario.findFirst.mockResolvedValue(null);
});

// ---------------------------------------------------------------------------
// Permisos de TODAS las rutas nuevas
// ---------------------------------------------------------------------------
const MUTACIONES: Array<[string, string, Record<string, unknown> | undefined]> = [
  ["post", `/api/cc/movimientos/${ID}/verificar-abono`, undefined],
  ["post", `/api/cc/movimientos/${ID}/clasificar-debito`, undefined],
  [
    "post",
    `/api/cc/movimientos/${ID}/confirmar`,
    { origen: "MANUAL", aplicaciones: [{ facturaId: FACTURA_A, valor: 100, saldoVisto: 100 }] },
  ],
  ["post", `/api/cc/aplicaciones/${ID}/marcar-aplicada-siesa`, undefined],
  ["post", "/api/cc/aplicaciones/marcar-enviadas", { aplicacionIds: [ID] }],
  ["post", `/api/cc/aplicaciones/${ID}/devolver-a-lista`, undefined],
  ["post", `/api/cc/aplicaciones/${ID}/verificar-reflejo`, {}],
  ["post", `/api/cc/aplicaciones/${ID}/anular`, { motivo: "se registró mal" }],
  ["delete", `/api/cc/aplicaciones/${ID}`, { motivo: "prueba de conciliación" }],
  ["delete", `/api/cc/extractos/${ID}`, { motivo: "extracto cargado por error" }],
  ["delete", `/api/cc/movimientos/${ID}`, { motivo: "línea mal leída" }],
];
const LECTURAS: string[] = [
  "/api/cc/clientes",
  "/api/cc/extractos",
  `/api/cc/extractos/${ID}`,
  `/api/cc/extractos/${ID}/movimientos`,
  `/api/cc/movimientos/${ID}/sugerencias`,
  "/api/cc/aplicaciones",
];
type Llamada = Record<string, (r: string) => request.Test>;

describe("permisos de las rutas de conciliación", () => {
  it.each(MUTACIONES)(
    "%s %s: 403 sin permisos, 403 con solo creditos.ver y 403 con solo creditos.conciliar (sin tocar la BD)",
    async (metodo, ruta, cuerpo) => {
      for (const permisos of [[], soloVer(), soloConciliar()]) {
        m.permisos = permisos;
        const res = await (request(app) as never as Llamada)[metodo](ruta).send(cuerpo);
        expect(res.status).toBe(403);
      }
      expect(m.db.$transaction).not.toHaveBeenCalled();
      expect(m.db.auditoria.create).not.toHaveBeenCalled();
    },
  );

  it.each(LECTURAS)("GET %s: 403 sin creditos.ver", async (ruta) => {
    const res = await request(app).get(ruta);
    expect(res.status).toBe(403);
  });

  it("un :id que no es UUID se rechaza (400) antes de tocar la BD", async () => {
    m.permisos = conAmbos();
    const res = await request(app).post("/api/cc/movimientos/no-es-uuid/verificar-abono");
    expect(res.status).toBe(400);
    expect(m.db.$transaction).not.toHaveBeenCalled();
  });

  it("subir un extracto sin permiso da 403 y NO escribe nada en la carpeta temporal", async () => {
    const pdf = conIdentificador(crearPdfSintetico([[]]));
    m.permisos = soloVer();
    const res = await request(app)
      .post("/api/cc/extractos")
      .field("banco", "Banco X")
      .attach("archivo", pdf, { filename: "e.pdf", contentType: "application/pdf" });
    expect(res.status).toBe(403);
    expect(hayCopiaEnTmp(pdf)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Carga de un extracto (multer real + PDF real + lector real)
// ---------------------------------------------------------------------------
const izq = (x: number, y: number, texto: string): TextoPosicionado => ({ x, y, texto });
const der = (derecha: number, y: number, texto: string): TextoPosicionado => ({
  x: derecha - anchoAproximado(texto),
  y,
  texto,
});
const EXTRACTO_OK: TextoPosicionado[] = [
  izq(40, 700, "Fecha"),
  izq(120, 700, "Descripción"),
  der(420, 700, "Débitos"),
  der(490, 700, "Créditos"),
  der(560, 700, "Saldo"),
  izq(40, 680, "01/12/2026"),
  izq(120, 680, "TRANSFERENCIA ACME SAS"),
  der(490, 680, "1.500.000,00"),
  der(560, 680, "9.500.000,00"),
  izq(40, 660, "02/12/2026"),
  izq(120, 660, "PAGO A PROVEEDOR"),
  der(420, 660, "300.000,00"),
  der(560, 660, "9.200.000,00"),
];
const EXTRACTO_VALOR_UNICO: TextoPosicionado[] = [
  izq(40, 700, "Fecha"),
  izq(120, 700, "Descripción"),
  der(490, 700, "Valor"),
  izq(40, 680, "01/12/2026"),
  izq(120, 680, "ABONO CUALQUIERA"),
  der(490, 680, "800.000,00"),
];

describe("hayCopiaEnTmp (la comprobación de las pruebas de subida)", () => {
  it("detecta una copia exacta en la carpeta temporal y no se confunde con otros contenidos", () => {
    fs.mkdirSync(TMP_DIR, { recursive: true });
    const contenido = Buffer.from(`prueba-del-ayudante ${crypto.randomUUID()}`);
    const archivo = path.join(TMP_DIR, `ayudante-${crypto.randomUUID()}.tmp`);
    fs.writeFileSync(archivo, contenido);
    try {
      expect(hayCopiaEnTmp(contenido)).toBe(true);
      expect(hayCopiaEnTmp(Buffer.from("otro contenido distinto"))).toBe(false);
    } finally {
      fs.unlinkSync(archivo);
    }
    expect(hayCopiaEnTmp(contenido)).toBe(false);
  });
});

describe("POST /extractos", () => {
  const idsCreados: string[] = [];
  afterEach(() => {
    for (const id of idsCreados.splice(0)) {
      fs.rmSync(path.join(UPLOADS_DIR_EXTRACTOS, id), { recursive: true, force: true });
    }
  });
  /** El último PDF enviado (con identificador único), para comprobar que no queda su copia temporal. */
  let ultimoPdf: Buffer = Buffer.alloc(0);

  const subir = (
    items: TextoPosicionado[][],
    campos: Record<string, string> = { banco: "Banco X" },
  ) => {
    let req = request(app).post("/api/cc/extractos");
    for (const [k, v] of Object.entries(campos)) req = req.field(k, v);
    ultimoPdf = conIdentificador(crearPdfSintetico(items));
    return req.attach("archivo", ultimoPdf, {
      filename: "extracto-dic.pdf",
      contentType: "application/pdf",
    });
  };

  beforeEach(() => {
    m.permisos = conAmbos();
    m.db.extractoMovimiento.findMany.mockResolvedValue([]);
    m.db.extractoBancario.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        ...data,
        createdAt: new Date(),
      }),
    );
    m.db.extractoMovimiento.createMany.mockResolvedValue({ count: 2 });
  });

  it("lee el PDF, clasifica por columna, guarda con el tenant de la sesión y audita en la MISMA transacción", async () => {
    const res = await subir([EXTRACTO_OK]);
    expect(res.status).toBe(201);
    idsCreados.push(res.body.extracto.id);

    expect(res.body.cuadre).toMatchObject({
      abonos: { cantidad: 1, valor: 1500000 },
      debitos: { cantidad: 1, valor: 300000 },
      noClasificables: { cantidad: 0, valor: 0 },
      estado: "SIN_PENDIENTES",
      identidadOk: true,
    });
    const extracto = m.db.extractoBancario.create.mock.calls[0][0].data;
    expect(extracto).toMatchObject({
      tenantId: "ten-A",
      banco: "Banco X",
      archivoNombre: "extracto-dic.pdf",
      cargadoPorNombre: "Usuario A",
    });
    expect(extracto.hashSha256).toMatch(/^[0-9a-f]{64}$/);
    const filas = m.db.extractoMovimiento.createMany.mock.calls[0][0].data;
    expect(filas.every((f: { tenantId: string }) => f.tenantId === "ten-A")).toBe(true);
    expect(filas.map((f: { clasificacion: string }) => f.clasificacion)).toEqual([
      "ABONO_CIERTO",
      "DEBITO",
    ]);
    expect(m.db.$transaction).toHaveBeenCalledTimes(1);
    expect(m.db.auditoria.create.mock.calls[0][0].data).toMatchObject({
      tenantId: "ten-A",
      accion: "EXTRACTO_BANCARIO_CARGADO",
      entidadId: extracto.id,
    });
    // El PDF quedó guardado en la carpeta privada del extracto.
    expect(fs.existsSync(path.join(UPLOADS_DIR_EXTRACTOS, extracto.archivoRuta))).toBe(true);
  });

  it("una columna única de valor deja el movimiento como NO_CLASIFICABLE (no se supone abono)", async () => {
    const res = await subir([EXTRACTO_VALOR_UNICO]);
    expect(res.status).toBe(201);
    idsCreados.push(res.body.extracto.id);
    const filas = m.db.extractoMovimiento.createMany.mock.calls[0][0].data;
    expect(filas[0]).toMatchObject({
      clasificacion: "NO_CLASIFICABLE",
      clasificacionOriginal: "NO_CLASIFICABLE",
    });
    expect(res.body.cuadre.estado).toBe("CON_PENDIENTES");
    expect(res.body.cuadre.noClasificables.cantidad).toBe(1);
  });

  it("marca como posible duplicado un movimiento que ya existe en otro extracto", async () => {
    m.db.extractoMovimiento.findMany.mockResolvedValue([
      {
        fecha: new Date("2026-12-01T00:00:00.000Z"),
        valorAbs: d(1500000),
        descripcion: "TRANSFERENCIA ACME SAS",
      },
    ]);
    const res = await subir([EXTRACTO_OK]);
    idsCreados.push(res.body.extracto.id);
    expect(res.body.movimientosDuplicados).toBe(1);
    const filas = m.db.extractoMovimiento.createMany.mock.calls[0][0].data;
    expect(filas.map((f: { posibleDuplicado: boolean }) => f.posibleDuplicado)).toEqual([
      true,
      false,
    ]);
  });

  it("el mismo archivo dos veces: 409 y el temporal se borra", async () => {
    m.db.extractoBancario.findFirst.mockResolvedValue({
      id: ID,
      archivoNombre: "previo.pdf",
      createdAt: new Date(),
    });
    const res = await subir([EXTRACTO_OK]);
    expect(res.status).toBe(409);
    expect(res.body.extractoId).toBe(ID);
    expect(m.db.$transaction).not.toHaveBeenCalled();
    expect(hayCopiaEnTmp(ultimoPdf)).toBe(false);
  });

  it("sin banco: 400 y el temporal se borra", async () => {
    const res = await subir([EXTRACTO_OK], {});
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/banco/i);
    expect(hayCopiaEnTmp(ultimoPdf)).toBe(false);
  });

  it("un PDF escaneado (sin texto): 422 explicando que no hay OCR", async () => {
    const res = await subir([[]]);
    expect(res.status).toBe(422);
    expect(res.body.message).toMatch(/OCR|escaneado/i);
    expect(m.db.$transaction).not.toHaveBeenCalled();
    expect(hayCopiaEnTmp(ultimoPdf)).toBe(false);
  });

  it("un PDF sin encabezados de columnas reconocibles: 422 (formato no soportado), sin guardar nada", async () => {
    const res = await subir([[izq(40, 700, "Texto cualquiera sin tabla")]]);
    expect(res.status).toBe(422);
    expect(res.body.message).toMatch(/encabezados|formato/i);
    expect(m.db.extractoBancario.create).not.toHaveBeenCalled();
    expect(hayCopiaEnTmp(ultimoPdf)).toBe(false);
  });

  it("un archivo que no es PDF (contenido de texto renombrado) se rechaza y no deja residuos", async () => {
    const falso = Buffer.from(`esto no es un pdf ${crypto.randomUUID()}`);
    const res = await request(app)
      .post("/api/cc/extractos")
      .field("banco", "Banco X")
      .attach("archivo", falso, { filename: "falso.pdf", contentType: "application/pdf" });
    expect(res.status).toBe(400);
    expect(m.db.extractoBancario.create).not.toHaveBeenCalled();
    expect(hayCopiaEnTmp(falso)).toBe(false);
  });

  it("si la transacción falla se borra la carpeta del extracto completa (nada queda huérfano)", async () => {
    const carpetas = () =>
      fs.existsSync(UPLOADS_DIR_EXTRACTOS) ? fs.readdirSync(UPLOADS_DIR_EXTRACTOS).sort() : [];
    const antes = carpetas();
    m.db.$transaction.mockRejectedValueOnce(new Error("deadlock"));
    const res = await subir([EXTRACTO_OK]);
    expect(res.status).toBe(500);
    expect(m.db.auditoria.create).not.toHaveBeenCalled();
    expect(carpetas()).toEqual(antes);
    expect(hayCopiaEnTmp(ultimoPdf)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Verificar un movimiento no clasificable
// ---------------------------------------------------------------------------
describe("verificar / clasificar un movimiento", () => {
  beforeEach(() => {
    m.permisos = conAmbos();
    m.db.extractoMovimiento.findFirst.mockResolvedValue({
      id: ID,
      descripcion: "ABONO",
      valorAbs: d(800000),
      extractoId: "e1",
    });
  });

  it("verificar como abono: update CONDICIONAL desde NO_CLASIFICABLE con tenant + auditoría en la misma transacción", async () => {
    m.db.extractoMovimiento.updateMany.mockResolvedValue({ count: 1 });
    const res = await request(app).post(`/api/cc/movimientos/${ID}/verificar-abono`);
    expect(res.status).toBe(200);
    const llamada = m.db.extractoMovimiento.updateMany.mock.calls[0][0];
    expect(llamada.where).toEqual({ id: ID, tenantId: "ten-A", clasificacion: "NO_CLASIFICABLE" });
    expect(llamada.data).toMatchObject({
      clasificacion: "ABONO_CIERTO",
      verificadoPorNombre: "Usuario A",
    });
    expect(m.db.auditoria.create.mock.calls[0][0].data.accion).toBe(
      "EXTRACTO_MOVIMIENTO_VERIFICADO_ABONO",
    );
  });

  it("si ya no estaba pendiente (otra persona lo resolvió): 409 y no se audita", async () => {
    m.db.extractoMovimiento.updateMany.mockResolvedValue({ count: 0 });
    const res = await request(app).post(`/api/cc/movimientos/${ID}/verificar-abono`);
    expect(res.status).toBe(409);
    expect(m.db.auditoria.create).not.toHaveBeenCalled();
  });

  it("clasificar como débito usa la misma condición y NO es un descarte", async () => {
    m.db.extractoMovimiento.updateMany.mockResolvedValue({ count: 1 });
    const res = await request(app).post(`/api/cc/movimientos/${ID}/clasificar-debito`);
    expect(res.status).toBe(200);
    expect(m.db.extractoMovimiento.updateMany.mock.calls[0][0].data.clasificacion).toBe("DEBITO");
  });

  it("un movimiento de otro tenant (no aparece al buscar con el tenant de la sesión): 404", async () => {
    m.db.extractoMovimiento.findFirst.mockResolvedValue(null);
    const res = await request(app).post(`/api/cc/movimientos/${ID}/verificar-abono`);
    expect(res.status).toBe(404);
    expect(m.db.extractoMovimiento.findFirst.mock.calls[0][0].where).toEqual({
      id: ID,
      tenantId: "ten-A",
    });
  });

  it("sugerencias de un NO clasificable: 409 (no recibe sugerencias hasta verificarlo)", async () => {
    m.db.extractoMovimiento.findFirst.mockResolvedValue({
      id: ID,
      clasificacion: "NO_CLASIFICABLE",
      descripcion: "X",
      valorAbs: d(100),
    });
    const res = await request(app).get(`/api/cc/movimientos/${ID}/sugerencias`);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/verifica/i);
  });
});

// ---------------------------------------------------------------------------
// Eliminar extractos y movimientos
// ---------------------------------------------------------------------------
describe("eliminar extractos y movimientos", () => {
  const motivo = { motivo: "cargado por error" };
  let carpetas: string[] = [];

  beforeEach(() => {
    m.permisos = conAmbos();
    carpetas = [];
  });
  afterEach(() => {
    for (const c of carpetas) fs.rmSync(c, { recursive: true, force: true });
  });

  const extractoConArchivo = () => {
    const carpetaId = `test-${crypto.randomUUID()}`;
    const carpeta = path.join(UPLOADS_DIR_EXTRACTOS, carpetaId);
    fs.mkdirSync(carpeta, { recursive: true });
    fs.writeFileSync(path.join(carpeta, "extracto.pdf"), "%PDF-1.4 prueba");
    carpetas.push(carpeta);
    return {
      carpeta,
      fila: {
        id: ID,
        banco: "Banco X",
        cuenta: "123",
        archivoNombre: "extracto.pdf",
        archivoRuta: `${carpetaId}/extracto.pdf`,
        hashSha256: "h".repeat(64),
        paginas: 1,
        periodoDesde: null,
        periodoHasta: null,
        cargadoPorNombre: "Alguien",
        createdAt: new Date(),
      },
    };
  };

  it("DELETE /extractos/:id exige un motivo", async () => {
    const res = await request(app).delete(`/api/cc/extractos/${ID}`).send({});
    expect(res.status).toBe(400);
    expect(m.db.extractoBancario.deleteMany).not.toHaveBeenCalled();
  });

  it("elimina el extracto y sus movimientos con tenant, audita en la misma transacción y borra el PDF", async () => {
    const { carpeta, fila } = extractoConArchivo();
    m.db.extractoBancario.findFirst.mockResolvedValue(fila);
    m.db.carteraConciliacionAplicacion.count.mockResolvedValue(0);
    m.db.extractoMovimiento.deleteMany.mockResolvedValue({ count: 7 });
    m.db.extractoBancario.deleteMany.mockResolvedValue({ count: 1 });

    const res = await request(app).delete(`/api/cc/extractos/${ID}`).send(motivo);

    expect(res.status).toBe(200);
    expect(m.db.extractoBancario.findFirst.mock.calls[0][0].where).toEqual({
      id: ID,
      tenantId: "ten-A",
    });
    expect(m.db.carteraConciliacionAplicacion.count.mock.calls[0][0].where).toEqual({
      tenantId: "ten-A",
      movimiento: { extractoId: ID },
    });
    expect(m.db.extractoMovimiento.deleteMany.mock.calls[0][0].where).toEqual({
      tenantId: "ten-A",
      extractoId: ID,
    });
    expect(m.db.extractoBancario.deleteMany.mock.calls[0][0].where).toEqual({
      id: ID,
      tenantId: "ten-A",
    });
    const auditoria = m.db.auditoria.create.mock.calls[0][0].data;
    expect(auditoria).toMatchObject({
      tenantId: "ten-A",
      accion: "EXTRACTO_ELIMINADO",
      entidadId: ID,
    });
    expect(JSON.parse(auditoria.datosAnteriores)).toMatchObject({ movimientos: 7 });
    expect(JSON.parse(auditoria.datosNuevos)).toMatchObject({ motivo: motivo.motivo });
    expect(fs.existsSync(carpeta)).toBe(false);
  });

  it("con aplicaciones (en cualquier estado): 409, no borra nada y conserva el PDF", async () => {
    const { carpeta, fila } = extractoConArchivo();
    m.db.extractoBancario.findFirst.mockResolvedValue(fila);
    m.db.carteraConciliacionAplicacion.count.mockResolvedValue(2);

    const res = await request(app).delete(`/api/cc/extractos/${ID}`).send(motivo);

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/aplicaci/i);
    expect(m.db.extractoMovimiento.deleteMany).not.toHaveBeenCalled();
    expect(m.db.extractoBancario.deleteMany).not.toHaveBeenCalled();
    expect(m.db.auditoria.create).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(carpeta, "extracto.pdf"))).toBe(true);
  });

  it("un extracto de otro tenant (no aparece con el tenant de la sesión): 404 sin borrar", async () => {
    m.db.extractoBancario.findFirst.mockResolvedValue(null);
    const res = await request(app).delete(`/api/cc/extractos/${ID}`).send(motivo);
    expect(res.status).toBe(404);
    expect(m.db.extractoMovimiento.deleteMany).not.toHaveBeenCalled();
    expect(m.db.auditoria.create).not.toHaveBeenCalled();
  });

  it("si se relaciona un abono mientras se elimina (violación de FK): 409", async () => {
    const { fila } = extractoConArchivo();
    m.db.extractoBancario.findFirst.mockResolvedValue(fila);
    m.db.carteraConciliacionAplicacion.count.mockResolvedValue(0);
    const { Prisma } = await import("@prisma/client");
    m.db.extractoMovimiento.deleteMany.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("fk", { code: "P2003", clientVersion: "5.22.0" }),
    );
    const res = await request(app).delete(`/api/cc/extractos/${ID}`).send(motivo);
    expect(res.status).toBe(409);
  });

  it("DELETE /movimientos/:id: borra con tenant y audita con la foto del movimiento", async () => {
    m.db.extractoMovimiento.findFirst.mockResolvedValue({
      id: ID,
      extractoId: "e1",
      orden: 3,
      paginaPdf: 1,
      fecha: new Date("2026-12-01T00:00:00.000Z"),
      descripcion: "PAGO DE PROV FLEXIBLES TOCAN",
      valorAbs: d(500000),
      clasificacion: "ABONO_CIERTO",
      clasificacionOriginal: "ABONO_CIERTO",
    });
    m.db.carteraConciliacionAplicacion.count.mockResolvedValue(0);
    m.db.extractoMovimiento.deleteMany.mockResolvedValue({ count: 1 });

    const res = await request(app).delete(`/api/cc/movimientos/${ID}`).send(motivo);

    expect(res.status).toBe(200);
    expect(m.db.carteraConciliacionAplicacion.count.mock.calls[0][0].where).toEqual({
      tenantId: "ten-A",
      movimientoId: ID,
    });
    expect(m.db.extractoMovimiento.deleteMany.mock.calls[0][0].where).toEqual({
      id: ID,
      tenantId: "ten-A",
    });
    const auditoria = m.db.auditoria.create.mock.calls[0][0].data;
    expect(auditoria.accion).toBe("EXTRACTO_MOVIMIENTO_ELIMINADO");
    expect(JSON.parse(auditoria.datosAnteriores)).toMatchObject({
      descripcion: "PAGO DE PROV FLEXIBLES TOCAN",
      valorAbs: 500000,
    });
  });

  it("un movimiento con aplicaciones: 409 y no se borra ni se audita", async () => {
    m.db.extractoMovimiento.findFirst.mockResolvedValue({
      id: ID,
      valorAbs: d(100),
      descripcion: "X",
    });
    m.db.carteraConciliacionAplicacion.count.mockResolvedValue(1);
    const res = await request(app).delete(`/api/cc/movimientos/${ID}`).send(motivo);
    expect(res.status).toBe(409);
    expect(m.db.extractoMovimiento.deleteMany).not.toHaveBeenCalled();
    expect(m.db.auditoria.create).not.toHaveBeenCalled();
  });

  it("un movimiento de otro tenant: 404", async () => {
    m.db.extractoMovimiento.findFirst.mockResolvedValue(null);
    const res = await request(app).delete(`/api/cc/movimientos/${ID}`).send(motivo);
    expect(res.status).toBe(404);
    expect(m.db.extractoMovimiento.findFirst.mock.calls[0][0].where).toEqual({
      id: ID,
      tenantId: "ten-A",
    });
  });
});

// ---------------------------------------------------------------------------
// Confirmar (relacionar un abono con facturas)
// ---------------------------------------------------------------------------
describe("POST /movimientos/:id/confirmar", () => {
  const cuerpo = (aplicaciones: unknown[], origen = "MANUAL") => ({ origen, aplicaciones });
  const factura = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    tenantId: "ten-A",
    estadoSiesa: "ABIERTA",
    saldoSiesa: d(1000),
    terceroNombre: "ACME",
    tipoDocto: "FVE",
    consecutivo: 4500,
    ...extra,
  });

  beforeEach(() => {
    m.permisos = conAmbos();
    m.db.$queryRaw.mockResolvedValueOnce([{ id: ID }]).mockResolvedValueOnce([]);
    m.db.extractoMovimiento.findFirst.mockResolvedValue({
      id: ID,
      tenantId: "ten-A",
      clasificacion: "ABONO_CIERTO",
      valorAbs: d(1000),
    });
    m.db.carteraConciliacionAplicacion.aggregate.mockResolvedValue({
      _sum: { valorAplicado: null },
    });
    m.db.carteraConciliacionFactura.findMany.mockResolvedValue([factura(FACTURA_A)]);
    m.db.carteraConciliacionAplicacion.findMany.mockResolvedValue([]);
    m.db.carteraConciliacionAplicacion.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: "app-1",
        ...data,
        valorAplicado: d(Number(data.valorAplicado)),
      }),
    );
  });

  it("valida el cuerpo: origen, valor positivo con 2 decimales, facturas sin repetir", async () => {
    const malos: unknown[] = [
      { origen: "OTRO", aplicaciones: [{ facturaId: FACTURA_A, valor: 1, saldoVisto: 1 }] },
      cuerpo([]),
      cuerpo([{ facturaId: FACTURA_A, valor: 0, saldoVisto: 1000 }]),
      cuerpo([{ facturaId: FACTURA_A, valor: 1.005, saldoVisto: 1000 }]),
      cuerpo([{ facturaId: "no-uuid", valor: 1, saldoVisto: 1000 }]),
      cuerpo([
        { facturaId: FACTURA_A, valor: 1, saldoVisto: 1000 },
        { facturaId: FACTURA_A, valor: 1, saldoVisto: 1000 },
      ]),
    ];
    for (const b of malos) {
      const res = await request(app)
        .post(`/api/cc/movimientos/${ID}/confirmar`)
        .send(b as object);
      expect(res.status, JSON.stringify(b)).toBe(400);
    }
    expect(m.db.$transaction).not.toHaveBeenCalled();
  });

  it("crea la aplicación LISTA_PARA_SIESA con el tenant y el actor de la sesión, y audita en la MISMA transacción", async () => {
    const res = await request(app)
      .post(`/api/cc/movimientos/${ID}/confirmar`)
      .send(cuerpo([{ facturaId: FACTURA_A, valor: 600, saldoVisto: 1000 }]));
    expect(res.status).toBe(201);
    expect(res.body.valorPendiente).toBe(400); // el sobrante del abono queda pendiente
    const datos = m.db.carteraConciliacionAplicacion.create.mock.calls[0][0].data;
    expect(datos).toMatchObject({
      tenantId: "ten-A",
      movimientoId: ID,
      facturaId: FACTURA_A,
      valorAplicado: 600,
      origen: "MANUAL",
      estado: "LISTA_PARA_SIESA",
      confirmadaPorNombre: "Usuario A",
    });
    expect(m.db.$transaction).toHaveBeenCalledTimes(1);
    expect(m.db.auditoria.create.mock.calls[0][0].data).toMatchObject({
      tenantId: "ten-A",
      accion: "CONCILIACION_APLICACION_CONFIRMADA",
      entidadId: ID,
    });
    // Bloqueos: el movimiento y luego las facturas en orden fijo.
    expect(m.db.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it("reparte un abono entre varias facturas", async () => {
    m.db.carteraConciliacionFactura.findMany.mockResolvedValue([
      factura(FACTURA_A),
      factura(FACTURA_B),
    ]);
    const res = await request(app)
      .post(`/api/cc/movimientos/${ID}/confirmar`)
      .send(
        cuerpo([
          { facturaId: FACTURA_B, valor: 400, saldoVisto: 1000 },
          { facturaId: FACTURA_A, valor: 600, saldoVisto: 1000 },
        ]),
      );
    expect(res.status).toBe(201);
    expect(res.body.valorPendiente).toBe(0);
    expect(m.db.carteraConciliacionAplicacion.create).toHaveBeenCalledTimes(2);
  });

  it("un abono NO verificado (no clasificable) no se puede aplicar: 409", async () => {
    m.db.extractoMovimiento.findFirst.mockResolvedValue({
      id: ID,
      tenantId: "ten-A",
      clasificacion: "NO_CLASIFICABLE",
      valorAbs: d(1000),
    });
    const res = await request(app)
      .post(`/api/cc/movimientos/${ID}/confirmar`)
      .send(cuerpo([{ facturaId: FACTURA_A, valor: 100, saldoVisto: 1000 }]));
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/verific/i);
    expect(m.db.carteraConciliacionAplicacion.create).not.toHaveBeenCalled();
  });

  it("el reparto no puede superar el valor pendiente del abono", async () => {
    m.db.carteraConciliacionAplicacion.aggregate.mockResolvedValue({
      _sum: { valorAplicado: d(700) },
    });
    const res = await request(app)
      .post(`/api/cc/movimientos/${ID}/confirmar`)
      .send(cuerpo([{ facturaId: FACTURA_A, valor: 400, saldoVisto: 1000 }]));
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/pendiente del abono/);
    expect(m.db.carteraConciliacionAplicacion.create).not.toHaveBeenCalled();
  });

  it("si el saldo de la factura cambió desde que la persona lo vio: 409", async () => {
    const res = await request(app)
      .post(`/api/cc/movimientos/${ID}/confirmar`)
      .send(cuerpo([{ facturaId: FACTURA_A, valor: 100, saldoVisto: 900 }]));
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/cambió/);
    expect(m.db.carteraConciliacionAplicacion.create).not.toHaveBeenCalled();
  });

  it("no se puede aplicar más que el saldo POR CONCILIAR de la factura (lo ya aplicado descuenta)", async () => {
    m.db.carteraConciliacionAplicacion.findMany.mockResolvedValue([
      {
        facturaId: FACTURA_A,
        estado: "LISTA_PARA_SIESA",
        valorAplicado: d(700),
        saldoSiesaAlMarcar: null,
      },
    ]);
    const res = await request(app)
      .post(`/api/cc/movimientos/${ID}/confirmar`)
      .send(cuerpo([{ facturaId: FACTURA_A, valor: 400, saldoVisto: 1000 }]));
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/saldo por conciliar/);
  });

  it("una factura que ya no está abierta en SIESA (cancelada) no admite aplicaciones nuevas", async () => {
    m.db.carteraConciliacionFactura.findMany.mockResolvedValue([
      factura(FACTURA_A, { estadoSiesa: "CANCELADA" }),
    ]);
    const res = await request(app)
      .post(`/api/cc/movimientos/${ID}/confirmar`)
      .send(cuerpo([{ facturaId: FACTURA_A, valor: 100, saldoVisto: 1000 }]));
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/ya no está abierta/);
  });

  it("una factura que no es del tenant (no la encuentra al filtrar por tenant): 404", async () => {
    m.db.carteraConciliacionFactura.findMany.mockResolvedValue([]);
    const res = await request(app)
      .post(`/api/cc/movimientos/${ID}/confirmar`)
      .send(cuerpo([{ facturaId: FACTURA_A, valor: 100, saldoVisto: 1000 }]));
    expect(res.status).toBe(404);
    expect(m.db.carteraConciliacionFactura.findMany.mock.calls[0][0].where.tenantId).toBe("ten-A");
  });

  it("un movimiento de otro tenant (el bloqueo filtrado por tenant no lo encuentra): 404", async () => {
    m.db.$queryRaw.mockReset();
    m.db.$queryRaw.mockResolvedValueOnce([]);
    const res = await request(app)
      .post(`/api/cc/movimientos/${ID}/confirmar`)
      .send(cuerpo([{ facturaId: FACTURA_A, valor: 100, saldoVisto: 1000 }]));
    expect(res.status).toBe(404);
    expect(m.db.carteraConciliacionAplicacion.create).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Ciclo de vida de una aplicación
// ---------------------------------------------------------------------------
describe("ciclo de vida de una aplicación", () => {
  const aplicacion = (extra: Record<string, unknown> = {}) => ({
    id: ID,
    tenantId: "ten-A",
    movimientoId: "mov-1",
    facturaId: FACTURA_A,
    valorAplicado: d(500),
    origen: "MANUAL",
    estado: "LISTA_PARA_SIESA",
    primeraMarcaEn: null,
    confirmadaPorId: "u",
    confirmadaPorNombre: "Otra Persona",
    createdAt: new Date("2026-12-01T10:00:00.000Z"),
    factura: {
      saldoSiesa: d(1000),
      estadoSiesa: "ABIERTA",
      terceroNombre: "ACME",
      tipoDocto: "FVE",
      prefijo: null,
      consecutivo: 4500,
    },
    movimiento: {
      descripcion: "TRANSFERENCIA ACME",
      valorAbs: d(500),
      fecha: new Date("2026-12-01"),
    },
    ...extra,
  });

  beforeEach(() => {
    m.permisos = conAmbos();
    m.db.carteraConciliacionAplicacion.updateMany.mockResolvedValue({ count: 1 });
    m.db.carteraConciliacionAplicacion.deleteMany.mockResolvedValue({ count: 1 });
    m.db.carteraConciliacionAplicacion.findFirst.mockResolvedValue(aplicacion());
  });

  const marcar = () => request(app).post(`/api/cc/aplicaciones/${ID}/marcar-aplicada-siesa`);
  const devolver = () => request(app).post(`/api/cc/aplicaciones/${ID}/devolver-a-lista`);
  const verificar = (cuerpo: object = {}) =>
    request(app).post(`/api/cc/aplicaciones/${ID}/verificar-reflejo`).send(cuerpo);
  const anular = (cuerpo: object = { motivo: "se registró mal en SIESA" }) =>
    request(app).post(`/api/cc/aplicaciones/${ID}/anular`).send(cuerpo);
  const eliminar = (cuerpo: object = { motivo: "prueba de conciliación" }) =>
    request(app).delete(`/api/cc/aplicaciones/${ID}`).send(cuerpo);

  it("toda lectura de la aplicación va filtrada por el tenant de la sesión", async () => {
    await marcar();
    expect(m.db.carteraConciliacionAplicacion.findFirst.mock.calls[0][0].where).toEqual({
      id: ID,
      tenantId: "ten-A",
    });
  });

  it("una aplicación de otro tenant (no se encuentra) da 404 en todas las acciones", async () => {
    m.db.carteraConciliacionAplicacion.findFirst.mockResolvedValue(null);
    for (const r of [
      await marcar(),
      await devolver(),
      await verificar(),
      await anular(),
      await eliminar(),
    ]) {
      expect(r.status).toBe(404);
    }
    expect(m.db.auditoria.create).not.toHaveBeenCalled();
  });

  describe("marcar como aplicada en SIESA", () => {
    it("guarda el saldo de SIESA visto, fija la primera marca y audita", async () => {
      const res = await marcar();
      expect(res.status).toBe(200);
      const llamada = m.db.carteraConciliacionAplicacion.updateMany.mock.calls[0][0];
      expect(llamada.where).toEqual({ id: ID, tenantId: "ten-A", estado: "LISTA_PARA_SIESA" });
      expect(llamada.data).toMatchObject({
        estado: "MARCADA_EN_SIESA",
        marcadaPorNombre: "Usuario A",
        saldoSiesaAlMarcar: expect.anything(),
      });
      expect(llamada.data.primeraMarcaEn).toBeInstanceOf(Date);
      expect(m.db.auditoria.create.mock.calls[0][0].data.accion).toBe(
        "CONCILIACION_APLICACION_MARCADA_SIESA",
      );
    });

    it("no sobrescribe la primera marca si ya existía", async () => {
      const antes = new Date("2026-11-01T00:00:00.000Z");
      m.db.carteraConciliacionAplicacion.findFirst.mockResolvedValue(
        aplicacion({ primeraMarcaEn: antes }),
      );
      await marcar();
      expect(
        m.db.carteraConciliacionAplicacion.updateMany.mock.calls[0][0].data.primeraMarcaEn,
      ).toEqual(antes);
    });

    it("solo desde LISTA_PARA_SIESA, y no si la factura ya no está abierta en SIESA", async () => {
      m.db.carteraConciliacionAplicacion.findFirst.mockResolvedValue(
        aplicacion({ estado: "MARCADA_EN_SIESA" }),
      );
      expect((await marcar()).status).toBe(409);
      m.db.carteraConciliacionAplicacion.findFirst.mockResolvedValue(
        aplicacion({ factura: { ...aplicacion().factura, estadoSiesa: "CANCELADA" } }),
      );
      expect((await marcar()).status).toBe(409);
      expect(m.db.carteraConciliacionAplicacion.updateMany).not.toHaveBeenCalled();
    });

    it("si cambió de estado entre la lectura y la escritura (carrera): 409 y no se audita", async () => {
      m.db.carteraConciliacionAplicacion.updateMany.mockResolvedValue({ count: 0 });
      const res = await marcar();
      expect(res.status).toBe(409);
      expect(m.db.auditoria.create).not.toHaveBeenCalled();
    });
  });

  describe("marcar como enviadas al descargar el archivo", () => {
    const enviar = (aplicacionIds: string[] = [ID]) =>
      request(app).post("/api/cc/aplicaciones/marcar-enviadas").send({ aplicacionIds });

    beforeEach(() => {
      m.db.carteraConciliacionAplicacion.findMany.mockResolvedValue([
        { id: ID, factura: { siesaRowId: 7 } },
      ]);
      vi.mocked(leerEstadoFilasSiesa).mockResolvedValue(
        new Map([[7, { canceladaEn: null, saldo: 900 }]]),
      );
    });

    it("las marca con el saldo leído de SIESA en ese momento, filtrando por tenant", async () => {
      const res = await enviar();
      expect(res.status).toBe(200);
      expect(res.body.enviadas).toBe(1);
      expect(m.db.carteraConciliacionAplicacion.findMany.mock.calls[0][0].where.tenantId).toBe(
        "ten-A",
      );
      expect(m.db.carteraConciliacionAplicacion.updateMany.mock.calls[0][0].data).toMatchObject({
        estado: "MARCADA_EN_SIESA",
        saldoSiesaAlMarcar: 900,
      });
    });

    it("404 y no cambia nada si algún pago no es del tenant o ya no existe", async () => {
      m.db.carteraConciliacionAplicacion.findMany.mockResolvedValue([]);
      expect((await enviar()).status).toBe(404);
      expect(m.db.carteraConciliacionAplicacion.updateMany).not.toHaveBeenCalled();
    });

    it("409 si alguno ya había salido en otro archivo", async () => {
      m.db.carteraConciliacionAplicacion.findFirst.mockResolvedValue(
        aplicacion({ estado: "MARCADA_EN_SIESA" }),
      );
      expect((await enviar()).status).toBe(409);
      expect(m.db.carteraConciliacionAplicacion.updateMany).not.toHaveBeenCalled();
    });

    it("rechaza un cuerpo sin pagos", async () => {
      expect((await enviar([])).status).toBe(400);
    });
  });

  describe("devolver a lista", () => {
    it("solo desde MARCADA y CONSERVA la primera marca (no la borra)", async () => {
      m.db.carteraConciliacionAplicacion.findFirst.mockResolvedValue(
        aplicacion({ estado: "MARCADA_EN_SIESA", primeraMarcaEn: new Date() }),
      );
      const res = await devolver();
      expect(res.status).toBe(200);
      const data = m.db.carteraConciliacionAplicacion.updateMany.mock.calls[0][0].data;
      expect(data.estado).toBe("LISTA_PARA_SIESA");
      expect(data).not.toHaveProperty("primeraMarcaEn");
    });
    it("desde otro estado: 409", async () => {
      expect((await devolver()).status).toBe(409);
    });
  });

  describe("verificar el reflejo (lo hace una persona; libera el descuento)", () => {
    const marcada = (saldoActual: number, baseMarca = 1000) =>
      aplicacion({
        estado: "MARCADA_EN_SIESA",
        primeraMarcaEn: new Date(),
        saldoSiesaAlMarcar: d(baseMarca),
        factura: { ...aplicacion().factura, saldoSiesa: d(saldoActual) },
      });
    beforeEach(() => {
      m.db.carteraConciliacionAplicacion.findMany.mockResolvedValue([
        { estado: "MARCADA_EN_SIESA", valorAplicado: d(500), saldoSiesaAlMarcar: d(1000) },
      ]);
    });

    it("si el saldo bajó exactamente lo marcado (COINCIDE) no exige nota, pero lo confirma una persona", async () => {
      m.db.carteraConciliacionAplicacion.findFirst.mockResolvedValue(marcada(500));
      const res = await verificar();
      expect(res.status).toBe(200);
      const llamada = m.db.carteraConciliacionAplicacion.updateMany.mock.calls[0][0];
      expect(llamada.data).toMatchObject({
        estado: "REFLEJADA",
        reflejoVerificadoPorNombre: "Usuario A",
      });
      expect(llamada.where).toEqual({ id: ID, tenantId: "ten-A", estado: "MARCADA_EN_SIESA" });
    });

    it("si NO coincide, la nota es obligatoria: sin ella 400 y nada cambia", async () => {
      m.db.carteraConciliacionAplicacion.findFirst.mockResolvedValue(marcada(1000)); // SIN_BAJA
      const sinNota = await verificar();
      expect(sinNota.status).toBe(400);
      expect(m.db.carteraConciliacionAplicacion.updateMany).not.toHaveBeenCalled();
      const conNota = await verificar({ nota: "Pagó con retención distinta" });
      expect(conNota.status).toBe(200);
      expect(m.db.carteraConciliacionAplicacion.updateMany.mock.calls[0][0].data.notaReflejo).toBe(
        "Pagó con retención distinta",
      );
    });

    it("solo desde MARCADA", async () => {
      expect((await verificar({ nota: "x" })).status).toBe(409);
    });
  });

  describe("anular (solo si alguna vez se marcó; conserva la fila)", () => {
    it("exige un motivo (400 sin él)", async () => {
      expect((await anular({})).status).toBe(400);
      expect((await anular({ motivo: "no" })).status).toBe(400);
    });
    it("una que NUNCA se marcó no se anula: se elimina (409)", async () => {
      const res = await anular();
      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/Eliminar/);
      expect(m.db.carteraConciliacionAplicacion.updateMany).not.toHaveBeenCalled();
    });
    it("una MARCADA debe devolverse primero (409)", async () => {
      m.db.carteraConciliacionAplicacion.findFirst.mockResolvedValue(
        aplicacion({ estado: "MARCADA_EN_SIESA", primeraMarcaEn: new Date() }),
      );
      const res = await anular();
      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/Devuelve/);
    });
    it("una REFLEJADA no se anula", async () => {
      m.db.carteraConciliacionAplicacion.findFirst.mockResolvedValue(
        aplicacion({ estado: "REFLEJADA", primeraMarcaEn: new Date() }),
      );
      expect((await anular()).status).toBe(409);
    });
    it("una que se marcó y se devolvió se anula: la fila se CONSERVA (updateMany, no delete) y se audita", async () => {
      m.db.carteraConciliacionAplicacion.findFirst.mockResolvedValue(
        aplicacion({ primeraMarcaEn: new Date() }),
      );
      const res = await anular();
      expect(res.status).toBe(200);
      expect(m.db.carteraConciliacionAplicacion.deleteMany).not.toHaveBeenCalled();
      const data = m.db.carteraConciliacionAplicacion.updateMany.mock.calls[0][0].data;
      expect(data).toMatchObject({
        estado: "ANULADA",
        motivoAnulacion: "se registró mal en SIESA",
      });
      expect(m.db.auditoria.create.mock.calls[0][0].data.accion).toBe(
        "CONCILIACION_APLICACION_ANULADA",
      );
    });
  });

  describe("eliminar (definitivo, solo si NUNCA se marcó, con auditoría)", () => {
    it("exige un motivo", async () => {
      expect((await eliminar({})).status).toBe(400);
    });

    it("borra de forma CONDICIONAL y deja en la MISMA transacción una auditoría con la foto de lo borrado y el motivo", async () => {
      const res = await eliminar();
      expect(res.status).toBe(200);
      expect(m.db.carteraConciliacionAplicacion.deleteMany.mock.calls[0][0].where).toEqual({
        id: ID,
        tenantId: "ten-A",
        estado: "LISTA_PARA_SIESA",
        primeraMarcaEn: null,
      });
      expect(m.db.$transaction).toHaveBeenCalledTimes(1);
      const auditoria = m.db.auditoria.create.mock.calls[0][0].data;
      expect(auditoria).toMatchObject({
        tenantId: "ten-A",
        accion: "CONCILIACION_APLICACION_ELIMINADA",
        entidadId: ID,
      });
      expect(auditoria.detalle).toMatch(/prueba de conciliación/);
      const foto = JSON.parse(auditoria.datosAnteriores);
      expect(foto).toMatchObject({
        id: ID,
        movimientoId: "mov-1",
        facturaId: FACTURA_A,
        valorAplicado: 500,
        origen: "MANUAL",
        confirmadaPorNombre: "Otra Persona",
        movimiento: { descripcion: "TRANSFERENCIA ACME", valorAbs: 500 },
      });
    });

    it("una que alguna vez se marcó NO se elimina, aunque esté devuelta: solo anular", async () => {
      m.db.carteraConciliacionAplicacion.findFirst.mockResolvedValue(
        aplicacion({ primeraMarcaEn: new Date() }),
      );
      const res = await eliminar();
      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/solo anular/);
      expect(m.db.carteraConciliacionAplicacion.deleteMany).not.toHaveBeenCalled();
      expect(m.db.auditoria.create).not.toHaveBeenCalled();
    });

    it("una MARCADA o REFLEJADA no se elimina", async () => {
      for (const estado of ["MARCADA_EN_SIESA", "REFLEJADA", "ANULADA"]) {
        m.db.carteraConciliacionAplicacion.findFirst.mockResolvedValue(aplicacion({ estado }));
        expect((await eliminar()).status).toBe(409);
      }
      expect(m.db.carteraConciliacionAplicacion.deleteMany).not.toHaveBeenCalled();
    });

    it("si otra persona la marcó entre la lectura y el borrado (carrera) NO se borra: 409 y sin auditoría", async () => {
      m.db.carteraConciliacionAplicacion.deleteMany.mockResolvedValue({ count: 0 });
      const res = await eliminar();
      expect(res.status).toBe(409);
      expect(m.db.auditoria.create).not.toHaveBeenCalled();
    });

    it("si la auditoría falla, la operación falla completa (todo o nada): 500", async () => {
      m.db.auditoria.create.mockRejectedValueOnce(new Error("fallo de auditoría"));
      m.db.$transaction.mockImplementationOnce(async (fn: (tx: typeof m.db) => unknown) =>
        fn(m.db),
      );
      const res = await eliminar();
      expect(res.status).toBe(500);
    });
  });

  it("un conflicto transitorio de bloqueos (P2034) se reintenta y termina bien", async () => {
    const { Prisma } = await import("@prisma/client");
    const conflicto = new Prisma.PrismaClientKnownRequestError("write conflict", {
      code: "P2034",
      clientVersion: "test",
    });
    m.db.$transaction.mockRejectedValueOnce(conflicto);
    const res = await marcar();
    expect(res.status).toBe(200);
    expect(m.db.$transaction).toHaveBeenCalledTimes(2);
  });
});
