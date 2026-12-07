import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { randomUUID } from "crypto";
import { createApp } from "../../app";
import { prisma } from "../../config/prisma";

/**
 * Control de Despachos — multi-tenant real, máquina de estados, novedades y
 * aislamiento. `crearDespacho` en sí depende de un documento de venta REAL
 * de Siesa y de un `siesaCiaId` único por tenant (no se puede usar la
 * misma compañía real que ya tiene el tenant de producción) — por eso esta
 * suite inserta los despachos de prueba directamente vía Prisma (mismo
 * patrón ya usado en plan-produccion/gestion-liquidacion.integration.test.ts)
 * y ejercita las transiciones/novedades/aislamiento contra la API real. El
 * flujo "disponible:false sin siesaCiaId" de crearDespacho sí se prueba
 * end-to-end, porque no depende de datos reales de Siesa.
 */
const RUN = process.env.RUN_DB_INTEGRATION_TESTS === "true";

describe.skipIf(!RUN)("Despachos — multi-tenant real", () => {
  const app = createApp();
  const PASSWORD = "TestPassword123";
  const sufijo = randomUUID().slice(0, 8);

  let tenantAId: string;
  let tenantBId: string;
  let tokenAdminA: string;
  let tokenSinPermisoA: string;
  let tokenAdminB: string;
  let despachoAId: string;
  let despachoBId: string;

  const login = async (email: string): Promise<string> => {
    const res = await request(app).post("/api/auth/login").send({ email, password: PASSWORD });
    if (res.status !== 200 || !res.body.token) {
      throw new Error(
        `Login de prueba falló para ${email}: ${res.status} ${JSON.stringify(res.body)}`,
      );
    }
    return res.body.token as string;
  };

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const tenantA = await prisma.tenant.create({
      data: { nombre: `Despachos Tenant A ${sufijo}`, subdomain: `test-despachos-a-${sufijo}` },
    });
    const tenantB = await prisma.tenant.create({
      data: { nombre: `Despachos Tenant B ${sufijo}`, subdomain: `test-despachos-b-${sufijo}` },
    });
    tenantAId = tenantA.id;
    tenantBId = tenantB.id;

    const adminA = await prisma.user.create({
      data: {
        tenantId: tenantAId,
        email: `desp-admin-a-${sufijo}@test.ricosoft.local`,
        passwordHash,
        nombre: "Admin A",
        isSuperadmin: true,
        activo: true,
      },
    });
    await prisma.user.create({
      data: {
        tenantId: tenantAId,
        email: `desp-sinpermiso-a-${sufijo}@test.ricosoft.local`,
        passwordHash,
        nombre: "Sin Permiso A",
        isSuperadmin: false,
        activo: true,
      },
    });
    const adminB = await prisma.user.create({
      data: {
        tenantId: tenantBId,
        email: `desp-admin-b-${sufijo}@test.ricosoft.local`,
        passwordHash,
        nombre: "Admin B",
        isSuperadmin: true,
        activo: true,
      },
    });

    tokenAdminA = await login(`desp-admin-a-${sufijo}@test.ricosoft.local`);
    tokenSinPermisoA = await login(`desp-sinpermiso-a-${sufijo}@test.ricosoft.local`);
    tokenAdminB = await login(`desp-admin-b-${sufijo}@test.ricosoft.local`);

    const despachoA = await prisma.despacho.create({
      data: {
        tenantId: tenantAId,
        siesaDocRowId: 900001,
        siesaDocReferencia: `TEST-A-${sufijo}`,
        clienteNombre: "Cliente de prueba A",
        valorPedido: 1_000_000,
        responsableId: adminA.id,
        responsable: "Admin A",
        lineas: {
          create: [
            {
              itemRowId: 1,
              descripcion: "Producto X",
              cantidadSolicitada: 100,
              unidadMedida: "KG",
            },
          ],
        },
      },
    });
    despachoAId = despachoA.id;

    const despachoB = await prisma.despacho.create({
      data: {
        tenantId: tenantBId,
        siesaDocRowId: 900002,
        siesaDocReferencia: `TEST-B-${sufijo}`,
        clienteNombre: "Cliente de prueba B",
        valorPedido: 500_000,
        responsableId: adminB.id,
        responsable: "Admin B",
        lineas: {
          create: [
            {
              itemRowId: 2,
              descripcion: "Producto Y",
              cantidadSolicitada: 50,
              unidadMedida: "UNID",
            },
          ],
        },
      },
    });
    despachoBId = despachoB.id;
  });

  afterAll(async () => {
    const tenantIds = [tenantAId, tenantBId];
    await prisma.despachoNovedad.deleteMany({
      where: { despacho: { tenantId: { in: tenantIds } } },
    });
    await prisma.despachoLinea.deleteMany({ where: { despacho: { tenantId: { in: tenantIds } } } });
    await prisma.despacho.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await prisma.auditoria.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await prisma.user.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    await prisma.$disconnect();
  });

  it("POST /despachos responde 400 (no 500) cuando el tenant no tiene siesaCiaId configurado", async () => {
    const res = await request(app)
      .post("/api/despachos")
      .set("Authorization", `Bearer ${tokenAdminA}`)
      .send({ siesaDocRowId: 123456 });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain("siesaCiaId");
  });

  it("un usuario sin permiso despachos.gestionar no puede crear un despacho ni cambiar su estado", async () => {
    const crear = await request(app)
      .post("/api/despachos")
      .set("Authorization", `Bearer ${tokenSinPermisoA}`)
      .send({ siesaDocRowId: 1 });
    expect(crear.status).toBe(403);

    const estado = await request(app)
      .patch(`/api/despachos/${despachoAId}/estado`)
      .set("Authorization", `Bearer ${tokenSinPermisoA}`)
      .send({ estado: "PREPARANDO" });
    expect(estado.status).toBe(403);
  });

  it("respeta la máquina de estados: RECIBIDO -> PREPARANDO es válido; RECIBIDO -> ENTREGADO no", async () => {
    const invalido = await request(app)
      .patch(`/api/despachos/${despachoAId}/estado`)
      .set("Authorization", `Bearer ${tokenAdminA}`)
      .send({ estado: "ENTREGADO", recibidoPor: "Juan" });
    expect(invalido.status).toBe(400);

    const valido = await request(app)
      .patch(`/api/despachos/${despachoAId}/estado`)
      .set("Authorization", `Bearer ${tokenAdminA}`)
      .send({ estado: "PREPARANDO" });
    expect(valido.status).toBe(200);
    expect(valido.body.estado).toBe("PREPARANDO");
  });

  it("exige los campos requeridos por la transición (CARGANDO sin vehículo/conductor se rechaza)", async () => {
    // Avanza hasta PENDIENTE_CARGUE primero (PREPARADO exige lo preparado de cada línea).
    await prisma.despachoLinea.updateMany({
      where: { despachoId: despachoAId },
      data: { cantidadPreparada: 100 },
    });
    await request(app)
      .patch(`/api/despachos/${despachoAId}/estado`)
      .set("Authorization", `Bearer ${tokenAdminA}`)
      .send({ estado: "PREPARADO" });
    await request(app)
      .patch(`/api/despachos/${despachoAId}/estado`)
      .set("Authorization", `Bearer ${tokenAdminA}`)
      .send({ estado: "PENDIENTE_CARGUE" });

    const sinDatos = await request(app)
      .patch(`/api/despachos/${despachoAId}/estado`)
      .set("Authorization", `Bearer ${tokenAdminA}`)
      .send({ estado: "CARGANDO" });
    expect(sinDatos.status).toBe(400);

    const conDatos = await request(app)
      .patch(`/api/despachos/${despachoAId}/estado`)
      .set("Authorization", `Bearer ${tokenAdminA}`)
      .send({ estado: "CARGANDO", vehiculoPlaca: "ABC123", conductorNombre: "Pedro Pérez" });
    expect(conDatos.status).toBe(200);
    expect(conDatos.body.vehiculoPlaca).toBe("ABC123");
    expect(conDatos.body.fechaCargue).toBeTruthy();
  });

  it("registra el historial de transiciones vía Auditoria — visible en el detalle del despacho", async () => {
    const detalle = await request(app)
      .get(`/api/despachos/${despachoAId}`)
      .set("Authorization", `Bearer ${tokenAdminA}`);
    expect(detalle.status).toBe(200);
    expect(detalle.body.eventos.length).toBeGreaterThanOrEqual(3); // PREPARANDO, PREPARADO, PENDIENTE_CARGUE, CARGANDO
    expect(
      detalle.body.eventos.some((e: { accion: string }) => e.accion === "ESTADO_CARGANDO"),
    ).toBe(true);
  });

  it("registra y resuelve una novedad", async () => {
    const creada = await request(app)
      .post(`/api/despachos/${despachoAId}/novedades`)
      .set("Authorization", `Bearer ${tokenAdminA}`)
      .send({ tipo: "PRODUCTO_FALTANTE", descripcion: "Faltan 5kg del producto X" });
    expect(creada.status).toBe(201);
    expect(creada.body.estado).toBe("ABIERTA");

    const resuelta = await request(app)
      .patch(`/api/despachos/${despachoAId}/novedades/${creada.body.id}/resolver`)
      .set("Authorization", `Bearer ${tokenAdminA}`)
      .send({ observacionResolucion: "Se completó con otro lote." });
    expect(resuelta.status).toBe(200);
    expect(resuelta.body.estado).toBe("RESUELTA");

    // No se puede resolver dos veces.
    const denuevo = await request(app)
      .patch(`/api/despachos/${despachoAId}/novedades/${creada.body.id}/resolver`)
      .set("Authorization", `Bearer ${tokenAdminA}`)
      .send({});
    expect(denuevo.status).toBe(400);
  });

  it("Tenant A NUNCA puede ver ni modificar el despacho de Tenant B (aislamiento verificado también contra Prisma base)", async () => {
    const detalle = await request(app)
      .get(`/api/despachos/${despachoBId}`)
      .set("Authorization", `Bearer ${tokenAdminA}`);
    expect(detalle.status).toBe(404);

    const cambioEstado = await request(app)
      .patch(`/api/despachos/${despachoBId}/estado`)
      .set("Authorization", `Bearer ${tokenAdminA}`)
      .send({ estado: "PREPARANDO" });
    expect(cambioEstado.status).toBe(404);

    const novedad = await request(app)
      .post(`/api/despachos/${despachoBId}/novedades`)
      .set("Authorization", `Bearer ${tokenAdminA}`)
      .send({ tipo: "OTRA", descripcion: "intento cross-tenant" });
    expect(novedad.status).toBe(404);

    const listado = await request(app)
      .get("/api/despachos")
      .set("Authorization", `Bearer ${tokenAdminA}`);
    expect(listado.status).toBe(200);
    expect(listado.body.items.some((d: { id: string }) => d.id === despachoBId)).toBe(false);

    // Confirmación independiente contra el cliente Prisma base — el despacho de B sigue intacto.
    const enDb = await prisma.despacho.findUnique({ where: { id: despachoBId } });
    expect(enDb?.estado).toBe("RECIBIDO");
    expect(enDb?.tenantId).toBe(tenantBId);
  });

  it("Tenant B sigue viendo y operando correctamente sobre su propio despacho", async () => {
    const res = await request(app)
      .patch(`/api/despachos/${despachoBId}/estado`)
      .set("Authorization", `Bearer ${tokenAdminB}`)
      .send({ estado: "PREPARANDO" });
    expect(res.status).toBe(200);
    expect(res.body.estado).toBe("PREPARANDO");
  });

  it("no permite marcar ENTREGADO sin confirmar la cantidad entregada de todas las líneas (hallazgo QA)", async () => {
    const avanzar = async (estado: string, extra: Record<string, string> = {}) => {
      const res = await request(app)
        .patch(`/api/despachos/${despachoBId}/estado`)
        .set("Authorization", `Bearer ${tokenAdminB}`)
        .send({ estado, ...extra });
      expect(res.status).toBe(200);
      return res;
    };

    await prisma.despachoLinea.updateMany({
      where: { despachoId: despachoBId },
      data: { cantidadPreparada: 50 },
    });
    await avanzar("PREPARADO");
    await avanzar("PENDIENTE_CARGUE");
    await avanzar("CARGANDO", { vehiculoPlaca: "XYZ789", conductorNombre: "María Gómez" });
    await avanzar("CARGADO");
    await avanzar("DESPACHADO");
    await avanzar("EN_TRANSITO");

    const sinCantidad = await request(app)
      .patch(`/api/despachos/${despachoBId}/estado`)
      .set("Authorization", `Bearer ${tokenAdminB}`)
      .send({ estado: "ENTREGADO", recibidoPor: "Recepcionista" });
    expect(sinCantidad.status).toBe(409);
    expect(sinCantidad.body.message).toMatch(/cantidad entregada/i);

    const detalle = await request(app)
      .get(`/api/despachos/${despachoBId}`)
      .set("Authorization", `Bearer ${tokenAdminB}`);
    const lineaId = detalle.body.lineas[0].id as string;

    const confirmarCantidad = await request(app)
      .patch(`/api/despachos/${despachoBId}/lineas/${lineaId}`)
      .set("Authorization", `Bearer ${tokenAdminB}`)
      .send({ cantidadEntregada: 50 });
    expect(confirmarCantidad.status).toBe(200);

    const conCantidad = await request(app)
      .patch(`/api/despachos/${despachoBId}/estado`)
      .set("Authorization", `Bearer ${tokenAdminB}`)
      .send({ estado: "ENTREGADO", recibidoPor: "Recepcionista" });
    expect(conCantidad.status).toBe(200);
    expect(conCantidad.body.estado).toBe("ENTREGADO");
  });

  describe("Fase 1: controles de línea, encabezado y pedido", () => {
    const crearDespachoPrueba = async (tenantId: string, doc: number, estado = "RECIBIDO") => {
      const responsable = await prisma.user.findFirstOrThrow({ where: { tenantId } });
      return prisma.despacho.create({
        data: {
          tenantId,
          siesaDocRowId: doc,
          clienteNombre: "Cliente fase 1",
          valorPedido: 10,
          estado,
          responsableId: responsable.id,
          responsable: responsable.nombre,
          lineas: { create: [{ itemRowId: 7, descripcion: "P", cantidadSolicitada: 10 }] },
        },
        include: { lineas: true },
      });
    };
    const patchLinea = (token: string, d: string, l: string, body: object) =>
      request(app)
        .patch(`/api/despachos/${d}/lineas/${l}`)
        .set("Authorization", `Bearer ${token}`)
        .send(body);

    it("nunca se prepara/entrega más de lo solicitado, pero sí menos", async () => {
      const d = await crearDespachoPrueba(tenantAId, 910001);
      const l = d.lineas[0].id;
      const demasiado = await patchLinea(tokenAdminA, d.id, l, { cantidadPreparada: 11 });
      expect(demasiado.status).toBe(400);
      const menos = await patchLinea(tokenAdminA, d.id, l, { cantidadPreparada: 6 });
      expect(menos.status).toBe(200);
      const auditoria = await prisma.auditoria.count({
        where: { entidadId: d.id, accion: "LINEA_ACTUALIZADA" },
      });
      expect(auditoria).toBe(1);
    });

    it("un despacho CANCELADO no admite cambios; uno ENTREGADO exige motivo y deja LINEA_CORREGIDA", async () => {
      const cancelado = await crearDespachoPrueba(tenantAId, 910002, "CANCELADO");
      const r1 = await patchLinea(tokenAdminA, cancelado.id, cancelado.lineas[0].id, {
        cantidadPreparada: 1,
      });
      expect(r1.status).toBe(409);
      const r1b = await request(app)
        .patch(`/api/despachos/${cancelado.id}`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ direccionEntrega: "x" });
      expect(r1b.status).toBe(409);

      const entregado = await crearDespachoPrueba(tenantAId, 910003, "ENTREGADO");
      const l = entregado.lineas[0].id;
      const sinMotivo = await patchLinea(tokenAdminA, entregado.id, l, { cantidadEntregada: 8 });
      expect(sinMotivo.status).toBe(400);
      const conMotivo = await patchLinea(tokenAdminA, entregado.id, l, {
        cantidadEntregada: 8,
        motivo: "Conteo en destino",
      });
      expect(conMotivo.status).toBe(200);
      expect(
        await prisma.auditoria.count({
          where: { entidadId: entregado.id, accion: "LINEA_CORREGIDA" },
        }),
      ).toBe(1);
    });

    it("PREPARADO exige lo preparado de cada línea; con faltantes se permite y queda en la auditoría", async () => {
      const d = await crearDespachoPrueba(tenantAId, 910004, "PREPARANDO");
      const sin = await request(app)
        .patch(`/api/despachos/${d.id}/estado`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ estado: "PREPARADO" });
      expect(sin.status).toBe(409);
      await patchLinea(tokenAdminA, d.id, d.lineas[0].id, { cantidadPreparada: 4 });
      const ok = await request(app)
        .patch(`/api/despachos/${d.id}/estado`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ estado: "PREPARADO" });
      expect(ok.status).toBe(200);
      const evento = await prisma.auditoria.findFirstOrThrow({
        where: { entidadId: d.id, accion: "ESTADO_PREPARADO" },
      });
      expect(evento.detalle).toMatch(/faltantes/);
    });

    it("PATCH /despachos/:id corrige el encabezado con auditoría y no cruza tenants", async () => {
      const d = await crearDespachoPrueba(tenantAId, 910005);
      const ok = await request(app)
        .patch(`/api/despachos/${d.id}`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ direccionEntrega: "Calle 1 # 2-3", conductorNombre: "Pedro" });
      expect(ok.status).toBe(200);
      expect(ok.body.direccionEntrega).toBe("Calle 1 # 2-3");
      expect(
        await prisma.auditoria.count({
          where: { entidadId: d.id, accion: "ENCABEZADO_ACTUALIZADO" },
        }),
      ).toBe(1);

      const ajeno = await request(app)
        .patch(`/api/despachos/${d.id}`)
        .set("Authorization", `Bearer ${tokenAdminB}`)
        .send({ direccionEntrega: "hack" });
      expect(ajeno.status).toBe(404);

      const extra = await request(app)
        .patch(`/api/despachos/${d.id}`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ estado: "ENTREGADO" });
      expect(extra.status).toBe(400);
    });

    it("desde-remision: pedido de otro tenant -> 404; pedido sin vínculo ERP -> 400", async () => {
      const usuarioB = await prisma.user.findFirstOrThrow({ where: { tenantId: tenantBId } });
      const pedidoB = await prisma.pedidoComercial.create({
        data: {
          tenantId: tenantBId,
          numero: 1,
          clienteRowId: 1,
          clienteNombre: "Cliente B",
          creadoPorNombre: usuarioB.nombre,
        },
      });
      const ajeno = await request(app)
        .post("/api/despachos/desde-remision")
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ pedidoId: pedidoB.id, remisionRowId: 1 });
      expect(ajeno.status).toBe(404);

      const sinVinculo = await request(app)
        .post("/api/despachos/desde-remision")
        .set("Authorization", `Bearer ${tokenAdminB}`)
        .send({ pedidoId: pedidoB.id, remisionRowId: 1 });
      expect(sinVinculo.status).toBe(400);
      await prisma.pedidoComercial.delete({ where: { id: pedidoB.id } });
    });

    it("el listado filtra por pedido y por atrasados; el resumen cuenta atrasados", async () => {
      const ayer = new Date(Date.now() - 86_400_000);
      const d = await crearDespachoPrueba(tenantAId, 910006);
      await prisma.despacho.update({ where: { id: d.id }, data: { fechaEntregaEstimada: ayer } });
      const lista = await request(app)
        .get("/api/despachos?atrasados=true&pageSize=100")
        .set("Authorization", `Bearer ${tokenAdminA}`);
      expect(lista.status).toBe(200);
      expect(lista.body.items.some((x: { id: string }) => x.id === d.id)).toBe(true);
      const resumen = await request(app)
        .get("/api/despachos/resumen")
        .set("Authorization", `Bearer ${tokenAdminA}`);
      expect(resumen.body.atrasados).toBeGreaterThanOrEqual(1);
      const ajena = await request(app)
        .get("/api/despachos?atrasados=true&pageSize=100")
        .set("Authorization", `Bearer ${tokenAdminB}`);
      expect(ajena.body.items.some((x: { id: string }) => x.id === d.id)).toBe(false);
    });

    it("DELETE /despachos/:id elimina con motivo, conserva el historial y libera el documento", async () => {
      const d = await crearDespachoPrueba(tenantAId, 910007);
      const ajeno = await request(app)
        .delete(`/api/despachos/${d.id}`)
        .set("Authorization", `Bearer ${tokenAdminB}`)
        .send({ motivo: "intento ajeno" });
      expect(ajeno.status).toBe(404);
      const sinMotivo = await request(app)
        .delete(`/api/despachos/${d.id}`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({});
      expect(sinMotivo.status).toBe(400);

      const ok = await request(app)
        .delete(`/api/despachos/${d.id}`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ motivo: "Creado por error" });
      expect(ok.status).toBe(200);
      expect(await prisma.despacho.count({ where: { id: d.id } })).toBe(0);
      expect(await prisma.despachoLinea.count({ where: { despachoId: d.id } })).toBe(0);
      expect(
        await prisma.auditoria.count({ where: { entidadId: d.id, accion: "DESPACHO_ELIMINADO" } }),
      ).toBe(1);
      // el documento queda libre para crear otro despacho
      const otro = await crearDespachoPrueba(tenantAId, 910007);
      expect(otro.id).not.toBe(d.id);
    });
  });
});
