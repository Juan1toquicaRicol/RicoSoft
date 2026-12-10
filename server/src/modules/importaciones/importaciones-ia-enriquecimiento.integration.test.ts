import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import fs from "fs";
import os from "os";
import path from "path";
import { randomUUID } from "crypto";
import { createApp } from "../../app";
import { prisma } from "../../config/prisma";
import {
  enriquecerDocumentosConIa,
  ACCION_IA_EXTRACCION_FALLIDA,
} from "./importaciones-ia-enriquecimiento";
import {
  ExtractorIaError,
  type ExtraccionIa,
  type ExtractorIa,
} from "../../integrations/document-extraction/extractor-ia-schema";

/**
 * Enriquecimiento con IA — BD real, extractor FALSO (sin llamadas a Google) y archivos
 * reales en un directorio temporal. Verifica que solo se escribe `extraccion_ia`,
 * que los datos previos quedan intactos y que no cruza tenants.
 */
const RUN = process.env.RUN_DB_INTEGRATION_TESTS === "true";

describe.skipIf(!RUN)("Importaciones — enriquecimiento con IA (integración)", () => {
  const app = createApp();
  const PASSWORD = "TestPassword123";
  const sufijo = randomUUID().slice(0, 8);
  const directorio = fs.mkdtempSync(path.join(os.tmpdir(), "ia-integ-"));

  let tenantAId: string;
  let tenantBId: string;
  let ordenAId: string;
  let ordenBId: string;
  let docAId: string;
  let docBId: string;
  let tokenA: string;
  let tokenB: string;

  const extraccion: ExtraccionIa = {
    clasificacion: "documento",
    referencia_operacion: { orden_o_po: null, bl: "MAEU123456", contenedor: null },
    datos_extraidos: {
      bl: "MAEU123456",
      contenedores: null,
      naviera: null,
      fletes: null,
      dim: null,
      pagos: null,
      ubicacion_o_etapa: null,
      fecha_hito_real: null,
      tipo_documento_transporte: null,
      tipo_documento_soporte: null,
      fecha_documento: null,
      fecha_comprometida: null,
      quien_tenia_el_turno: null,
      insumo_nuestro_a_tiempo: null,
      fecha_entrega_insumo_interno: null,
      pendientes: null,
      costos: null,
    },
    evidencia_y_confianza: {
      confianza: 0.9,
      requiere_revision_humana: false,
      motivo_revision: null,
    },
  };
  const extractorOk: ExtractorIa = { modelo: "falso", extraer: async () => extraccion };
  const extractorFalla: ExtractorIa = {
    modelo: "falso",
    extraer: async () => {
      throw new ExtractorIaError("api");
    },
  };
  const opciones = (extractor: ExtractorIa, maxIntentos = 3) => ({
    extractor,
    maxIntentos,
    presupuesto: { restantes: 10 },
    directorio,
  });

  const login = async (email: string): Promise<string> => {
    const res = await request(app).post("/api/auth/login").send({ email, password: PASSWORD });
    if (res.status !== 200 || !res.body.token) throw new Error(`Login falló: ${res.status}`);
    return res.body.token as string;
  };

  const crearOrden = async (token: string): Promise<string> => {
    const res = await request(app)
      .post("/api/importaciones")
      .set("Authorization", `Bearer ${token}`)
      .send({
        incoterm: "FOB",
        proveedorExtranjero: "Proveedor IA",
        paisOrigen: "China",
        moneda: "USD",
        trmPactada: 4000,
        items: [{ descripcion: "Ítem IA", cantidad: 1, valorUnitarioFob: 10 }],
      });
    if (res.status !== 201) throw new Error(`No se pudo crear la orden: ${res.status}`);
    return res.body.id as string;
  };

  const crearDocumento = async (tenantId: string, ordenId: string): Promise<string> => {
    const nombre = `${randomUUID()}.pdf`;
    const ruta = path.join(ordenId, nombre);
    fs.mkdirSync(path.join(directorio, ordenId), { recursive: true });
    fs.writeFileSync(path.join(directorio, ruta), "%PDF-1.4 prueba");
    const doc = await prisma.ordenCompraIntlDocumento.create({
      data: {
        tenantId,
        ordenCompraId: ordenId,
        tipo: "Otros",
        nombreOriginal: "certificado.pdf",
        mime: "application/pdf",
        tamano: 15,
        ruta,
        subidoPorNombre: "Sistema",
        hashSha256: randomUUID().replace(/-/g, "").padEnd(64, "0").slice(0, 64),
        origen: "correo",
        datosExtraidos: JSON.stringify({
          clasificacion: "Certificado de fletes",
          legible: true,
          datos: { BL: "MAEU123456" },
          destinos: ["Embarque"],
        }),
      },
    });
    return doc.id;
  };

  const leer = async (id: string) => {
    const d = await prisma.ordenCompraIntlDocumento.findUnique({ where: { id } });
    return JSON.parse(d!.datosExtraidos as string);
  };

  // Hermético: aunque el entorno tenga clave real, estas pruebas nunca llaman a Gemini.
  const envAnterior = {
    flag: process.env.IMPORTACIONES_IA_EXTRACTOR_ENABLED,
    clave: process.env.GEMINI_API_KEY,
  };

  beforeAll(async () => {
    process.env.IMPORTACIONES_IA_EXTRACTOR_ENABLED = "false";
    process.env.GEMINI_API_KEY = "";
    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const a = await prisma.tenant.create({
      data: { nombre: `IA Tenant A ${sufijo}`, subdomain: `test-ia-a-${sufijo}` },
    });
    const b = await prisma.tenant.create({
      data: { nombre: `IA Tenant B ${sufijo}`, subdomain: `test-ia-b-${sufijo}` },
    });
    tenantAId = a.id;
    tenantBId = b.id;
    for (const [t, tag] of [
      [tenantAId, "a"],
      [tenantBId, "b"],
    ] as const) {
      await prisma.user.create({
        data: {
          tenantId: t,
          email: `ia-admin-${tag}-${sufijo}@test.ricosoft.local`,
          passwordHash,
          nombre: `Admin ${tag}`,
          isSuperadmin: true,
          activo: true,
        },
      });
    }
    tokenA = await login(`ia-admin-a-${sufijo}@test.ricosoft.local`);
    tokenB = await login(`ia-admin-b-${sufijo}@test.ricosoft.local`);
    ordenAId = await crearOrden(tokenA);
    ordenBId = await crearOrden(tokenB);
    docAId = await crearDocumento(tenantAId, ordenAId);
    docBId = await crearDocumento(tenantBId, ordenBId);
  });

  afterAll(async () => {
    if (envAnterior.flag === undefined) delete process.env.IMPORTACIONES_IA_EXTRACTOR_ENABLED;
    else process.env.IMPORTACIONES_IA_EXTRACTOR_ENABLED = envAnterior.flag;
    if (envAnterior.clave === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = envAnterior.clave;
    const tenantIds = [tenantAId, tenantBId];
    await prisma.ordenCompraIntlDocumento.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await prisma.importacionHistorial.deleteMany({
      where: { ordenCompraId: { in: [ordenAId, ordenBId] } },
    });
    await prisma.ordenCompraIntl.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await prisma.auditoria.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await prisma.user.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    fs.rmSync(directorio, { recursive: true, force: true });
    await prisma.$disconnect();
  });

  describe("POST /importaciones/:id/refrescar-datos", () => {
    it("exige autenticación", async () => {
      const r = await request(app).post(`/api/importaciones/${ordenAId}/refrescar-datos`);
      expect(r.status).toBe(401);
    });

    it("no permite refrescar la orden de otro tenant (IDOR)", async () => {
      const r = await request(app)
        .post(`/api/importaciones/${ordenAId}/refrescar-datos`)
        .set("Authorization", `Bearer ${tokenB}`);
      expect(r.status).toBe(404);
    });

    it("responde el estado de IA y tracking para la orden propia", async () => {
      const r = await request(app)
        .post(`/api/importaciones/${ordenAId}/refrescar-datos`)
        .set("Authorization", `Bearer ${tokenA}`);
      expect(r.status).toBe(200);
      expect(r.body.ia.estado).toBe("apagada");
      expect(r.body.tracking.estado).toBe("sin_embarques");
    });
  });

  describe("POST /importaciones/:id/documentos-correo/:docId/asociar-embarque", () => {
    const ruta = () =>
      `/api/importaciones/${ordenAId}/documentos-correo/${docAId}/asociar-embarque`;

    it("exige autenticación", async () => {
      expect((await request(app).post(ruta())).status).toBe(401);
    });

    it("no permite operar sobre la orden de otro tenant (IDOR)", async () => {
      const r = await request(app)
        .post(ruta())
        .set("Authorization", `Bearer ${tokenB}`)
        .send({ tipo: "otros" });
      expect(r.status).toBe(404);
    });

    it("rechaza un tipo que no está en el catálogo de documentos del embarque", async () => {
      const r = await request(app)
        .post(ruta())
        .set("Authorization", `Bearer ${tokenA}`)
        .send({ tipo: "inventado" });
      expect(r.status).toBe(400);
    });

    it("sin lectura IA del documento no asocia ni escribe nada", async () => {
      const antes = await leer(docAId);
      const r = await request(app)
        .post(ruta())
        .set("Authorization", `Bearer ${tokenA}`)
        .send({ tipo: "otros" });
      // 200 con estado informativo, o 403 si el usuario de prueba no tiene permiso de tránsito.
      expect([200, 403]).toContain(r.status);
      if (r.status === 200)
        expect(["sin_lectura_ia", "sin_embarque", "no_asociable"]).toContain(r.body.estado);
      expect(await leer(docAId)).toEqual(antes);
    });
  });

  describe("GET /importaciones/:id/documentos-correo/:docId/correo", () => {
    const ruta = (orden = ordenAId, doc = docAId) =>
      `/api/importaciones/${orden}/documentos-correo/${doc}/correo`;

    it("exige autenticación", async () => {
      expect((await request(app).get(ruta())).status).toBe(401);
    });

    it("no permite abrir el correo de un documento de otro tenant (IDOR)", async () => {
      const r = await request(app).get(ruta()).set("Authorization", `Bearer ${tokenB}`);
      expect(r.status).toBe(404);
      // Tampoco con la orden propia y el documento ajeno.
      const r2 = await request(app)
        .get(ruta(ordenBId, docAId))
        .set("Authorization", `Bearer ${tokenB}`);
      expect(r2.status).toBe(404);
    });

    it("un documento sin correo de origen registrado responde 404 y no audita nada", async () => {
      const r = await request(app).get(ruta()).set("Authorization", `Bearer ${tokenA}`);
      expect(r.status).toBe(404);
      expect(r.body.message).toMatch(/correo de origen/);
      expect(r.headers["cache-control"]).toBe("no-store");
      const aud = await prisma.auditoria.count({
        where: { tenantId: tenantAId, accion: "IMPORTACION_CORREO_CONSULTADO" },
      });
      expect(aud).toBe(0);
    });
  });

  describe("POST /importaciones/:id/consulta-ia", () => {
    const ruta = () => `/api/importaciones/${ordenAId}/consulta-ia`;
    const pregunta = { pregunta: "¿Qué ha pasado con esta importación?" };

    it("exige autenticación", async () => {
      expect((await request(app).post(ruta()).send(pregunta)).status).toBe(401);
    });

    it("no permite consultar la orden de otro tenant (IDOR)", async () => {
      const r = await request(app)
        .post(ruta())
        .set("Authorization", `Bearer ${tokenB}`)
        .send(pregunta);
      expect(r.status).toBe(404);
    });

    it("rechaza una pregunta vacía, demasiado corta o demasiado larga", async () => {
      for (const p of ["", "ab", "x".repeat(1001)]) {
        const r = await request(app)
          .post(ruta())
          .set("Authorization", `Bearer ${tokenA}`)
          .send({ pregunta: p });
        expect(r.status).toBe(400);
      }
    });

    it("rechaza un historial con roles inventados", async () => {
      const r = await request(app)
        .post(ruta())
        .set("Authorization", `Bearer ${tokenA}`)
        .send({ ...pregunta, historial: [{ rol: "sistema", texto: "x" }] });
      expect(r.status).toBe(400);
    });

    it("con la IA apagada en el servidor responde 503 y no audita ninguna consulta", async () => {
      const antes = await prisma.auditoria.count({
        where: { accion: "IMPORTACION_CONSULTA_IA", entidadId: ordenAId },
      });
      const r = await request(app)
        .post(ruta())
        .set("Authorization", `Bearer ${tokenA}`)
        .send(pregunta);
      expect(r.status).toBe(503);
      expect(r.body.message).toContain("no está habilitada");
      expect(
        await prisma.auditoria.count({
          where: { accion: "IMPORTACION_CONSULTA_IA", entidadId: ordenAId },
        }),
      ).toBe(antes);
    });
  });

  it("no cruza tenants: pedir la orden de A con el tenant B no toca nada", async () => {
    const r = await enriquecerDocumentosConIa(tenantBId, ordenAId, opciones(extractorOk));
    expect(r.procesados).toBe(0);
    expect((await leer(docAId)).extraccion_ia).toBeUndefined();
  });

  it("guarda solo extraccion_ia y conserva clasificación, datos y destinos; no toca al otro tenant", async () => {
    const r = await enriquecerDocumentosConIa(tenantAId, ordenAId, opciones(extractorOk));
    expect(r).toMatchObject({ procesados: 1, ok: 1, errores: 0 });

    const a = await leer(docAId);
    expect(a.clasificacion).toBe("Certificado de fletes");
    expect(a.datos).toEqual({ BL: "MAEU123456" });
    expect(a.destinos).toEqual(["Embarque"]);
    expect(a.extraccion_ia).toMatchObject({ estado: "ok", origen: "ia", modelo: "falso" });
    expect(a.extraccion_ia.discrepancias).toEqual([]);

    expect((await leer(docBId)).extraccion_ia).toBeUndefined();
  });

  it("es idempotente: un documento ya leído no se vuelve a enviar", async () => {
    const r = await enriquecerDocumentosConIa(tenantAId, ordenAId, opciones(extractorOk));
    expect(r.procesados).toBe(0);
  });

  it("un fallo deja los datos previos intactos y, al agotar intentos, crea auditoría sin usuario", async () => {
    for (let i = 0; i < 3; i++) {
      await enriquecerDocumentosConIa(tenantBId, ordenBId, opciones(extractorFalla, 3));
    }
    const b = await leer(docBId);
    expect(b.datos).toEqual({ BL: "MAEU123456" });
    expect(b.extraccion_ia).toMatchObject({ estado: "error", codigo: "api", intentos: 3 });

    const aud = await prisma.auditoria.findMany({
      where: { tenantId: tenantBId, accion: ACCION_IA_EXTRACCION_FALLIDA },
    });
    expect(aud).toHaveLength(1);
    expect(aud[0].usuarioId).toBeNull();

    // Cuarto ciclo: ya no reintenta.
    const r = await enriquecerDocumentosConIa(tenantBId, ordenBId, opciones(extractorFalla, 3));
    expect(r.procesados).toBe(0);
  });
});
