import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { randomUUID } from "crypto";
import { createApp } from "../../app";
import { prisma } from "../../config/prisma";

/**
 * Búsqueda, filtros, orden y paginación de la lista de la Bandeja (BD real).
 * Tenants y usuarios propios (no se comparte estado con la otra prueba de la
 * Bandeja). Ningún correo se crea sin empresa: así no interfiere con las
 * pruebas que limpian los correos sin tenant.
 */
const RUN = process.env.RUN_DB_INTEGRATION_TESTS === "true";

describe.skipIf(!RUN)("Bandeja — búsqueda y paginación de la lista (BD real)", () => {
  const app = createApp();
  const sufijo = randomUUID().slice(0, 8);
  const PASSWORD = "TestPassword123";
  const URL_LISTA = "/api/importaciones/bandeja/correos";

  let tenantAId: string;
  let tenantBId: string;
  let tokenA: string;
  let tokenB: string;
  let proveedorAId: string;
  let ordenAId: string;
  let responsableAId: string;

  const login = async (email: string) => {
    const res = await request(app).post("/api/auth/login").send({ email, password: PASSWORD });
    return res.body.token as string;
  };

  const crearCorreo = (
    tenantId: string,
    datos: {
      asunto: string;
      remitente?: string;
      fecha?: Date;
      estado?: string;
      leido?: boolean | null;
      proveedorId?: string;
      ordenCompraId?: string;
      responsableUsuarioId?: string;
      adjunto?: string;
    },
  ) =>
    prisma.importacionCorreo.create({
      data: {
        tenantId,
        messageId: `<busq-${randomUUID()}@test.local>`,
        remitente: datos.remitente ?? `envio-${sufijo}@test.local`,
        destinatarios: "destino@test.local",
        asunto: datos.asunto,
        fechaRecibido: datos.fecha ?? new Date(),
        estadoProcesamiento: datos.estado ?? "PENDIENTE",
        leidoEnGmail: datos.leido ?? null,
        proveedorId: datos.proveedorId ?? null,
        ordenCompraId: datos.ordenCompraId ?? null,
        responsableUsuarioId: datos.responsableUsuarioId ?? null,
        ...(datos.adjunto
          ? {
              adjuntos: {
                create: {
                  nombreOriginal: datos.adjunto,
                  mimeType: "application/pdf",
                  tamano: 10,
                  ruta: "n/a",
                  hashSha256: randomUUID().replace(/-/g, "").padEnd(64, "0").slice(0, 64),
                },
              },
            }
          : {}),
      },
    });

  const listar = (token: string, query: string) =>
    request(app).get(`${URL_LISTA}${query}`).set("Authorization", `Bearer ${token}`);

  const ids = (body: { items: { id: string }[] }) => body.items.map((c) => c.id);

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    tenantAId = (
      await prisma.tenant.create({
        data: { nombre: `Busq A ${sufijo}`, subdomain: `test-busq-a-${sufijo}` },
      })
    ).id;
    tenantBId = (
      await prisma.tenant.create({
        data: { nombre: `Busq B ${sufijo}`, subdomain: `test-busq-b-${sufijo}` },
      })
    ).id;

    for (const [tenantId, etiqueta] of [
      [tenantAId, "a"],
      [tenantBId, "b"],
    ] as const) {
      const rol = await prisma.rol.create({
        data: {
          tenantId,
          nombre: `Correos ${etiqueta} ${sufijo}`,
          permisos: JSON.stringify(["importaciones.correos_ver"]),
        },
      });
      const usuario = await prisma.user.create({
        data: {
          tenantId,
          email: `busq-${etiqueta}-${sufijo}@test.ricosoft.local`,
          passwordHash,
          nombre: `Usuario ${etiqueta.toUpperCase()} ${sufijo}`,
          rolId: rol.id,
          isSuperadmin: false,
          activo: true,
        },
      });
      if (etiqueta === "a") responsableAId = usuario.id;
    }

    proveedorAId = (
      await prisma.proveedor.create({
        data: {
          tenantId: tenantAId,
          nombre: `Zafiro Proveedor ${sufijo}`,
          nit: `NIT-${sufijo}`,
        },
      })
    ).id;
    ordenAId = (
      await prisma.ordenCompraIntl.create({
        data: {
          tenantId: tenantAId,
          numeroOrden: `PO-BUSQ-${sufijo}`,
          incoterm: "FOB",
          proveedorId: proveedorAId,
          proveedorExtranjero: "Proveedor Extranjero",
          paisOrigen: "China",
          moneda: "USD",
          trmPactada: 4000,
          valorEstimadoTotal: 1000,
          estado: "Confirmada",
        },
      })
    ).id;

    tokenA = await login(`busq-a-${sufijo}@test.ricosoft.local`);
    tokenB = await login(`busq-b-${sufijo}@test.ricosoft.local`);
  });

  afterAll(async () => {
    const tenantIds = [tenantAId, tenantBId];
    await prisma.importacionCorreoAdjunto.deleteMany({
      where: { correo: { tenantId: { in: tenantIds } } },
    });
    await prisma.importacionCorreo.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await prisma.ordenCompraIntl.deleteMany({ where: { tenantId: { in: tenantIds } } });
    // El login deja filas de auditoría que referencian al tenant.
    await prisma.auditoria.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await prisma.proveedor.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await prisma.user.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await prisma.rol.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    await prisma.$disconnect();
  });

  it("la lista responde con { items, total, page, pageSize }", async () => {
    await crearCorreo(tenantAId, { asunto: `Forma de respuesta ${sufijo}` });
    const res = await listar(tokenA, `?q=${encodeURIComponent(`respuesta ${sufijo}`)}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 1, page: 1, pageSize: 25 });
    expect(res.body.items).toHaveLength(1);
  });

  it("busca de forma parcial en asunto, remitente, proveedor (nombre y NIT), orden, adjunto y responsable", async () => {
    const porAsunto = await crearCorreo(tenantAId, { asunto: `Cotizacion-${sufijo}-asunto` });
    const porRemitente = await crearCorreo(tenantAId, {
      asunto: "Sin pista 1",
      remitente: `ventas-remitente-${sufijo}@proveedor.test`,
    });
    const porProveedor = await crearCorreo(tenantAId, {
      asunto: "Sin pista 2",
      proveedorId: proveedorAId,
    });
    const porOrden = await crearCorreo(tenantAId, {
      asunto: "Sin pista 3",
      ordenCompraId: ordenAId,
    });
    const porAdjunto = await crearCorreo(tenantAId, {
      asunto: "Sin pista 4",
      adjunto: `packing-list-${sufijo}.pdf`,
    });
    const porResponsable = await crearCorreo(tenantAId, {
      asunto: "Sin pista 5",
      responsableUsuarioId: responsableAId,
    });

    const casos: [string, string][] = [
      [`Cotizacion-${sufijo}`, porAsunto.id],
      [`ventas-remitente-${sufijo}`, porRemitente.id],
      [`Zafiro Proveedor ${sufijo}`, porProveedor.id],
      [`NIT-${sufijo}`, porProveedor.id],
      [`PO-BUSQ-${sufijo}`, porOrden.id],
      [`packing-list-${sufijo}`, porAdjunto.id],
      [`Usuario A ${sufijo}`, porResponsable.id],
    ];
    for (const [q, esperado] of casos) {
      const res = await listar(tokenA, `?q=${encodeURIComponent(q)}`);
      expect(res.status, q).toBe(200);
      expect(ids(res.body), q).toContain(esperado);
    }

    // Parcial y sin distinguir mayúsculas.
    const parcial = await listar(
      tokenA,
      `?q=${encodeURIComponent(`COTIZACION-${sufijo.slice(0, 5)}`)}`,
    );
    expect(ids(parcial.body)).toContain(porAsunto.id);
  });

  it("el cuerpo del correo NO se busca (fuera del MVP)", async () => {
    await prisma.importacionCorreo.create({
      data: {
        tenantId: tenantAId,
        messageId: `<busq-cuerpo-${randomUUID()}@test.local>`,
        remitente: "x@test.local",
        destinatarios: "d@test.local",
        asunto: "Asunto neutro",
        cuerpoTexto: `texto-solo-en-el-cuerpo-${sufijo}`,
        fechaRecibido: new Date(),
      },
    });
    const res = await listar(tokenA, `?q=${encodeURIComponent(`solo-en-el-cuerpo-${sufijo}`)}`);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
  });

  it("multi-tenant: la búsqueda nunca cruza empresas, ni siquiera con el mismo texto", async () => {
    const marca = `CRUCE-${sufijo}`;
    const deA = await crearCorreo(tenantAId, { asunto: `${marca} de A` });
    const deB = await crearCorreo(tenantBId, { asunto: `${marca} de B` });

    const resA = await listar(tokenA, `?q=${marca}`);
    const resB = await listar(tokenB, `?q=${marca}`);
    expect(ids(resA.body)).toEqual([deA.id]);
    expect(ids(resB.body)).toEqual([deB.id]);
    expect(resA.body.total).toBe(1);
    expect(resB.body.total).toBe(1);

    // Un tenantId enviado por el cliente se ignora.
    const forzado = await listar(tokenA, `?q=${marca}&tenantId=${tenantBId}`);
    expect(ids(forzado.body)).toEqual([deA.id]);
  });

  it("la búsqueda combina con los filtros existentes (estado, lectura)", async () => {
    const marca = `COMBI-${sufijo}`;
    const errorLeido = await crearCorreo(tenantAId, {
      asunto: `${marca} uno`,
      estado: "ERROR",
      leido: true,
    });
    await crearCorreo(tenantAId, { asunto: `${marca} dos`, estado: "RESUELTO", leido: false });
    await crearCorreo(tenantAId, { asunto: `${marca} tres`, estado: "ERROR", leido: false });

    const soloError = await listar(tokenA, `?q=${marca}&estado=ERROR`);
    expect(soloError.body.total).toBe(2);
    const errorYLeido = await listar(tokenA, `?q=${marca}&estado=ERROR&leido=true`);
    expect(ids(errorYLeido.body)).toEqual([errorLeido.id]);
  });

  it("paginación: 25 por defecto, sin repetir ni omitir filas, con total correcto", async () => {
    const marca = `PAG-${sufijo}`;
    const base = Date.UTC(2026, 0, 1);
    for (let i = 0; i < 30; i++) {
      await crearCorreo(tenantAId, {
        asunto: `${marca}-${String(i).padStart(2, "0")}`,
        // Mismo instante en todas: el desempate por id debe mantener estable el orden.
        fecha: new Date(base),
      });
    }
    const p1 = await listar(tokenA, `?q=${marca}`);
    const p2 = await listar(tokenA, `?q=${marca}&page=2`);
    expect(p1.body).toMatchObject({ total: 30, page: 1, pageSize: 25 });
    expect(p1.body.items).toHaveLength(25);
    expect(p2.body).toMatchObject({ total: 30, page: 2 });
    expect(p2.body.items).toHaveLength(5);
    const todos = [...ids(p1.body), ...ids(p2.body)];
    expect(new Set(todos).size).toBe(30);

    const p3 = await listar(tokenA, `?q=${marca}&page=3`);
    expect(p3.status).toBe(200);
    expect(p3.body.items).toHaveLength(0);
    expect(p3.body.total).toBe(30);

    const grande = await listar(tokenA, `?q=${marca}&pageSize=50`);
    expect(grande.body.items).toHaveLength(30);
  });

  it("orden: por fecha ascendente/descendente y por remitente", async () => {
    const marca = `ORD-${sufijo}`;
    const antiguo = await crearCorreo(tenantAId, {
      asunto: `${marca} antiguo`,
      remitente: `zeta-${sufijo}@test.local`,
      fecha: new Date(Date.UTC(2026, 0, 1)),
    });
    const reciente = await crearCorreo(tenantAId, {
      asunto: `${marca} reciente`,
      remitente: `alfa-${sufijo}@test.local`,
      fecha: new Date(Date.UTC(2026, 5, 1)),
    });

    const porDefecto = await listar(tokenA, `?q=${marca}`);
    expect(ids(porDefecto.body)).toEqual([reciente.id, antiguo.id]);
    const ascendente = await listar(tokenA, `?q=${marca}&sort=fecha&order=asc`);
    expect(ids(ascendente.body)).toEqual([antiguo.id, reciente.id]);
    const porRemitente = await listar(tokenA, `?q=${marca}&sort=remitente&order=asc`);
    expect(ids(porRemitente.body)).toEqual([reciente.id, antiguo.id]);
  });

  it("parámetros inválidos responden 400 con mensaje claro y no consultan datos", async () => {
    const casos: [string, string][] = [
      ["?estado=MATCHEADO", "Estado no reconocido"],
      ["?estado=cualquiera", "Estado no reconocido"],
      ["?q=a", "al menos 2 caracteres"],
      ["?pageSize=10", "pageSize"],
      ["?page=0", "page"],
      ["?sort=tenantId", "sort"],
      ["?order=sideways", "order"],
      ["?leido=quizas", "leido"],
    ];
    for (const [query, fragmento] of casos) {
      const res = await listar(tokenA, query);
      expect(res.status, query).toBe(400);
      expect(res.body.message, query).toContain(fragmento);
    }
  });

  it("los comodines de LIKE se tratan como texto literal", async () => {
    const marca = `LIT-${sufijo}`;
    const conPorcentaje = await crearCorreo(tenantAId, { asunto: `${marca} descuento 10% hoy` });
    await crearCorreo(tenantAId, { asunto: `${marca} descuento 10 hoy` });

    const res = await listar(tokenA, `?q=${encodeURIComponent(`${marca} descuento 10%`)}`);
    expect(res.status).toBe(200);
    expect(ids(res.body)).toEqual([conPorcentaje.id]);

    const conCorchetes = await crearCorreo(tenantAId, { asunto: `${marca} Factura [BL] 123` });
    await crearCorreo(tenantAId, { asunto: `${marca} Factura BL 123` });
    const corchetes = await listar(tokenA, `?q=${encodeURIComponent(`${marca} Factura [BL]`)}`);
    expect(ids(corchetes.body)).toEqual([conCorchetes.id]);

    const guion = await listar(tokenA, `?q=${encodeURIComponent(`${marca}_descuento`)}`);
    expect(guion.body.total).toBe(0);
  });
});
