import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  ordenFindFirst: vi.fn(),
  ordenFindMany: vi.fn(),
  correoFindMany: vi.fn(),
  correoCount: vi.fn(),
  buzonFindMany: vi.fn(),
  buzonFindFirst: vi.fn(),
  auditoriaTop: vi.fn(),
  ordenUpdateMany: vi.fn(),
  loteFindMany: vi.fn(),
  loteUpdateMany: vi.fn(),
  auditoriaCreate: vi.fn(),
  bloquear: vi.fn(),
}));

vi.mock("../../config/prisma", () => {
  const tx = {
    loteImportacion: { updateMany: m.loteUpdateMany },
    ordenCompraIntl: { updateMany: m.ordenUpdateMany },
    auditoria: { create: m.auditoriaCreate },
  };
  return {
    prisma: {
      ordenCompraIntl: { findFirst: m.ordenFindFirst, findMany: m.ordenFindMany },
      buzonImportaciones: { findMany: m.buzonFindMany, findFirst: m.buzonFindFirst },
      auditoria: { create: m.auditoriaTop },
      importacionCorreo: { findMany: m.correoFindMany, count: m.correoCount },
      loteImportacion: { findMany: m.loteFindMany },
      $transaction: (fn: (t: unknown) => unknown) => fn(tx),
    },
  };
});
vi.mock("./importaciones-bandeja-vinculo", () => ({ bloquearOrdenVigente: m.bloquear }));

import {
  aplicarDocumentacionOrden,
  fijarCorreoSeguimiento,
  obtenerOpcionesCorreoSeguimiento,
  decidirDatosEmbarque,
  candidatosDeGrupos,
  proponerEmbarque,
  obtenerContextoDocumentacion,
  revisarCorreosImportaciones,
  type Hallazgo,
} from "./importaciones-documentacion-correo";

const lote = (
  extra: Partial<{
    id: string;
    blAwb: string;
    contenedor: string | null;
    naviera: string | null;
  }> = {},
) => ({
  id: "l1",
  blAwb: "MAEU123456",
  contenedor: null,
  naviera: null,
  ...extra,
});
const h = (
  campo: string,
  valor: string,
  evidencia: string | null = `evidencia ${valor}`,
): Hallazgo => ({
  campo,
  valor,
  evidencia,
});

describe("decidirDatosEmbarque", () => {
  it("aplica contenedor y naviera vacíos cuando el BL coincide con el embarque", () => {
    const d = decidirDatosEmbarque(
      [lote()],
      [h("bl", "MAEU 123456"), h("contenedor", "msku1234567"), h("naviera", "Maersk")],
    );
    expect(d.aplicar.map((a) => [a.campo, a.valor])).toEqual([
      ["contenedor", "MSKU1234567"],
      ["naviera", "Maersk"],
    ]);
    expect(d.revision).toEqual([]);
  });

  it("deja en revisión un BL que no corresponde a ningún embarque", () => {
    const d = decidirDatosEmbarque(
      [lote()],
      [h("bl", "OTRO999999"), h("contenedor", "MSKU1234567")],
    );
    expect(d.aplicar).toEqual([]);
    expect(d.revision[0]).toMatchObject({ campo: "bl" });
  });

  it("no sobrescribe un valor existente distinto; lo manda a revisión", () => {
    const d = decidirDatosEmbarque(
      [lote({ contenedor: "ABCD1234567" })],
      [h("contenedor", "MSKU1234567")],
    );
    expect(d.aplicar).toEqual([]);
    expect(d.revision[0]).toMatchObject({
      campo: "contenedor",
      valores: ["ABCD1234567", "MSKU1234567"],
    });
  });

  it("si el valor ya coincide no aplica ni pide revisión", () => {
    const d = decidirDatosEmbarque(
      [lote({ contenedor: "MSKU1234567" })],
      [h("contenedor", "msku1234567")],
    );
    expect(d.aplicar).toEqual([]);
    expect(d.revision).toEqual([]);
  });

  it("varios contenedores distintos van a revisión", () => {
    const d = decidirDatosEmbarque(
      [lote()],
      [h("contenedor", "MSKU1234567"), h("contenedor", "TEMU7654321")],
    );
    expect(d.aplicar).toEqual([]);
    expect(d.revision[0]).toMatchObject({
      campo: "contenedor",
      motivo: "Los documentos traen valores distintos.",
    });
  });

  it("rechaza un contenedor con formato inválido", () => {
    const d = decidirDatosEmbarque([lote()], [h("contenedor", "XX123")]);
    expect(d.aplicar).toEqual([]);
    expect(d.revision[0].campo).toBe("contenedor");
  });

  it("con varios embarques exige el BL para elegir y aplica solo al que coincide", () => {
    const lotes = [lote({ id: "a", blAwb: "AAA111111" }), lote({ id: "b", blAwb: "BBB222222" })];
    const sinBl = decidirDatosEmbarque(lotes, [h("contenedor", "MSKU1234567")]);
    expect(sinBl.aplicar).toEqual([]);
    expect(sinBl.revision[0].campo).toBe("bl");

    const conBl = decidirDatosEmbarque(lotes, [
      h("bl", "BBB222222"),
      h("contenedor", "MSKU1234567"),
    ]);
    expect(conBl.aplicar).toEqual([expect.objectContaining({ loteId: "b", campo: "contenedor" })]);
  });

  it("ETA, ETD y puertos son solo informativos y no se aplican", () => {
    const d = decidirDatosEmbarque(
      [lote()],
      [h("eta", "01/12/2026"), h("puertoOrigen", "Shanghai")],
    );
    expect(d.aplicar).toEqual([]);
    expect(d.informativos).toEqual([
      { campo: "eta", valores: ["01/12/2026"] },
      { campo: "puertoOrigen", valores: ["Shanghai"] },
    ]);
  });

  it("sin embarques lo indica y no aplica nada", () => {
    const d = decidirDatosEmbarque([], [h("contenedor", "MSKU1234567")]);
    expect(d.sinEmbarque).toBe(true);
    expect(d.aplicar).toEqual([]);
  });
});

function ordenConResponsable(email: string | null = "resp@ricol.com.co", estado = "Confirmada") {
  return {
    id: "o1",
    estado,
    responsableUsuario: email ? { nombre: "Ana", email } : null,
  };
}

describe("aplicarDocumentacionOrden", () => {
  beforeEach(() => {
    Object.values(m).forEach((f) => f.mockReset());
    m.bloquear.mockResolvedValue(true);
    m.loteUpdateMany.mockResolvedValue({ count: 1 });
    m.loteFindMany.mockResolvedValue([lote()]);
    m.correoFindMany.mockResolvedValue([
      {
        adjuntos: [
          {
            extracciones: [
              { campo: "bl", valorExtraido: "MAEU123456", evidencia: "B/L MAEU123456" },
              {
                campo: "contenedor",
                valorExtraido: "MSKU1234567",
                evidencia: "Container MSKU1234567",
              },
            ],
          },
        ],
      },
    ]);
  });

  it("aplica, audita y consulta correos solo de la orden y tenant de la sesión", async () => {
    m.ordenFindFirst.mockResolvedValue(ordenConResponsable());
    const r = await aplicarDocumentacionOrden("tenant-a", "o1", "u1", "RESP@ricol.com.co");

    expect(r).toMatchObject({ ok: true, correosRevisados: 1 });
    expect(m.ordenFindFirst.mock.calls[0][0].where).toEqual({
      id: "o1",
      tenantId: "tenant-a",
      eliminado: false,
    });
    const filtro = m.correoFindMany.mock.calls[0][0].where;
    expect(filtro).toMatchObject({ tenantId: "tenant-a", ordenCompraId: "o1" });
    expect(m.loteFindMany.mock.calls[0][0].where).toEqual({
      ordenCompraId: "o1",
      tenantId: "tenant-a",
    });
    expect(m.loteUpdateMany.mock.calls[0][0].where).toMatchObject({
      id: "l1",
      tenantId: "tenant-a",
    });
    expect(m.loteUpdateMany.mock.calls[0][0].data).toEqual({ contenedor: "MSKU1234567" });
    expect(m.auditoriaCreate).toHaveBeenCalledTimes(1);
    expect(m.auditoriaCreate.mock.calls[0][0].data).toMatchObject({
      tenantId: "tenant-a",
      usuarioId: "u1",
      accion: "IMPORTACION_LOTE_DATOS_CORREO_APLICADOS",
    });
  });

  it("404 si la orden no es del tenant", async () => {
    m.ordenFindFirst.mockResolvedValue(null);
    expect(
      await aplicarDocumentacionOrden("tenant-b", "o1", "u1", "resp@ricol.com.co"),
    ).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(m.correoFindMany).not.toHaveBeenCalled();
  });

  it("409 si el correo confirmado no es el del responsable, sin leer correos", async () => {
    m.ordenFindFirst.mockResolvedValue(ordenConResponsable());
    expect(await aplicarDocumentacionOrden("t", "o1", "u1", "otro@ricol.com.co")).toMatchObject({
      ok: false,
      status: 409,
    });
    expect(m.correoFindMany).not.toHaveBeenCalled();
    expect(m.loteUpdateMany).not.toHaveBeenCalled();
  });

  it("409 si la orden no tiene responsable con correo o está anulada", async () => {
    m.ordenFindFirst.mockResolvedValue(ordenConResponsable(null));
    expect(await aplicarDocumentacionOrden("t", "o1", "u1", "a@ricol.com.co")).toMatchObject({
      status: 409,
    });
    m.ordenFindFirst.mockResolvedValue(ordenConResponsable("resp@ricol.com.co", "Anulada"));
    expect(await aplicarDocumentacionOrden("t", "o1", "u1", "resp@ricol.com.co")).toMatchObject({
      status: 409,
    });
  });

  it("si el campo cambió entre lectura y escritura queda en revisión y no se audita", async () => {
    m.ordenFindFirst.mockResolvedValue(ordenConResponsable());
    m.loteUpdateMany.mockResolvedValue({ count: 0 });
    const r = await aplicarDocumentacionOrden("t", "o1", "u1", "resp@ricol.com.co");
    expect(r).toMatchObject({ ok: true, aplicados: [] });
    expect((r as { revision: unknown[] }).revision).toHaveLength(1);
    expect(m.auditoriaCreate).not.toHaveBeenCalled();
  });

  it("409 si la orden dejó de estar vigente al escribir", async () => {
    m.ordenFindFirst.mockResolvedValue(ordenConResponsable());
    m.bloquear.mockResolvedValue(false);
    expect(await aplicarDocumentacionOrden("t", "o1", "u1", "resp@ricol.com.co")).toMatchObject({
      ok: false,
      status: 409,
    });
  });
});

describe("obtenerContextoDocumentacion", () => {
  beforeEach(() => Object.values(m).forEach((f) => f.mockReset()));

  const correo = (id: string) => ({
    id,
    fechaRecibido: new Date("2026-12-01T10:00:00Z"),
    remitente: "proveedor@china.test",
    asunto: "Shipping docs",
    _count: { adjuntos: 2 },
  });

  it("sin permiso de correos devuelve solo conteos, sin asunto ni remitente", async () => {
    m.ordenFindFirst.mockResolvedValue(ordenConResponsable());
    m.correoCount.mockResolvedValueOnce(2).mockResolvedValueOnce(5);
    const r = await obtenerContextoDocumentacion("t", "o1", { verCorreos: false });
    expect(r).toEqual({
      responsable: { nombre: "Ana", email: "resp@ricol.com.co" },
      correosVinculados: 2,
      correos: null,
      busquedaGeneralDisponible: false,
      sinVincular: { total: 5, correos: null },
    });
    expect(m.correoFindMany).not.toHaveBeenCalled();
  });

  it("con permiso lista los vinculados y, aparte, los no vinculados, siempre dentro del tenant", async () => {
    m.ordenFindFirst.mockResolvedValue(ordenConResponsable());
    m.correoCount.mockResolvedValueOnce(1).mockResolvedValueOnce(1);
    m.correoFindMany.mockResolvedValueOnce([correo("c1")]).mockResolvedValueOnce([correo("c2")]);
    const r = await obtenerContextoDocumentacion("tenant-a", "o1", { verCorreos: true });
    expect(r!.correos).toEqual([
      {
        id: "c1",
        fecha: "2026-12-01T10:00:00.000Z",
        remitente: "proveedor@china.test",
        asunto: "Shipping docs",
        adjuntos: 2,
      },
    ]);
    expect(r!.sinVincular.correos?.[0].id).toBe("c2");
    expect(m.correoFindMany.mock.calls[0][0].where).toMatchObject({
      tenantId: "tenant-a",
      ordenCompraId: "o1",
    });
    expect(m.correoFindMany.mock.calls[1][0].where).toMatchObject({
      tenantId: "tenant-a",
      ordenCompraId: null,
    });
  });

  it("null si la orden no es del tenant", async () => {
    m.ordenFindFirst.mockResolvedValue(null);
    expect(await obtenerContextoDocumentacion("t", "o1")).toBeNull();
  });

  it("sin responsable con correo no consulta correos", async () => {
    m.ordenFindFirst.mockResolvedValue(ordenConResponsable(null));
    const r = await obtenerContextoDocumentacion("t", "o1", { verCorreos: true });
    expect(r!.responsable).toBeNull();
    expect(m.correoCount).not.toHaveBeenCalled();
  });
});

describe("correo de seguimiento de la orden", () => {
  beforeEach(() => {
    Object.values(m).forEach((f) => f.mockReset());
    m.bloquear.mockResolvedValue(true);
    m.ordenUpdateMany.mockResolvedValue({ count: 1 });
    m.buzonFindMany.mockResolvedValue([
      { direccion: "logistica@ricol.com.co" },
      { direccion: "resp@ricol.com.co" },
    ]);
  });

  it("lista al responsable y a los buzones del tenant sin duplicar", async () => {
    m.ordenFindFirst.mockResolvedValue({ ...ordenConResponsable(), correoSeguimiento: null });
    const r = await obtenerOpcionesCorreoSeguimiento("tenant-a", "o1");
    expect(m.buzonFindMany.mock.calls[0][0].where).toMatchObject({ tenantId: "tenant-a" });
    expect(r).toEqual({
      seleccionado: null,
      efectivo: "resp@ricol.com.co",
      opciones: [
        { correo: "resp@ricol.com.co", etiqueta: "Responsable: Ana" },
        { correo: "logistica@ricol.com.co", etiqueta: "Buzón de Importaciones" },
      ],
    });
  });

  it("guarda un correo de la lista, dentro del tenant y con auditoría", async () => {
    m.ordenFindFirst.mockResolvedValue({ ...ordenConResponsable(), correoSeguimiento: null });
    const r = await fijarCorreoSeguimiento("tenant-a", "o1", "u1", "LOGISTICA@ricol.com.co");
    expect(r).toEqual({ ok: true });
    expect(m.ordenUpdateMany).toHaveBeenCalledWith({
      where: { id: "o1", tenantId: "tenant-a" },
      data: { correoSeguimiento: "logistica@ricol.com.co" },
    });
    expect(m.auditoriaCreate.mock.calls[0][0].data).toMatchObject({
      tenantId: "tenant-a",
      usuarioId: "u1",
      accion: "IMPORTACION_ORDEN_CORREO_SEGUIMIENTO",
    });
  });

  it("rechaza un correo que no es el del responsable ni un buzón registrado", async () => {
    m.ordenFindFirst.mockResolvedValue({ ...ordenConResponsable(), correoSeguimiento: null });
    expect(await fijarCorreoSeguimiento("t", "o1", "u1", "intruso@otra.com")).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(m.ordenUpdateMany).not.toHaveBeenCalled();
  });

  it("null retira el correo; 404 si la orden no es del tenant; 409 si está anulada", async () => {
    m.ordenFindFirst.mockResolvedValue({
      ...ordenConResponsable(),
      correoSeguimiento: "logistica@ricol.com.co",
    });
    expect(await fijarCorreoSeguimiento("t", "o1", "u1", null)).toEqual({ ok: true });
    expect(m.ordenUpdateMany.mock.calls[0][0].data).toEqual({ correoSeguimiento: null });

    m.ordenFindFirst.mockResolvedValue(null);
    expect(await fijarCorreoSeguimiento("t", "o1", "u1", null)).toMatchObject({ status: 404 });

    m.ordenFindFirst.mockResolvedValue(ordenConResponsable("resp@ricol.com.co", "Anulada"));
    expect(await fijarCorreoSeguimiento("t", "o1", "u1", null)).toMatchObject({ status: 409 });
  });

  it("la búsqueda de documentación usa el correo elegido y exige confirmarlo", async () => {
    m.ordenFindFirst.mockResolvedValue({
      ...ordenConResponsable(),
      correoSeguimiento: "logistica@ricol.com.co",
    });
    m.loteFindMany.mockResolvedValue([]);
    m.correoFindMany.mockResolvedValue([]);

    expect(await aplicarDocumentacionOrden("t", "o1", "u1", "resp@ricol.com.co")).toMatchObject({
      ok: false,
      status: 409,
    });
    const ok = await aplicarDocumentacionOrden("t", "o1", "u1", "logistica@ricol.com.co");
    expect(ok).toMatchObject({ ok: true });
    expect(JSON.stringify(m.correoFindMany.mock.calls[0][0].where)).toContain(
      "logistica@ricol.com.co",
    );
  });
});

describe("búsqueda general en el buzón elegido", () => {
  const encontrado = {
    consulta: "(...)",
    mensajes: [
      {
        fecha: "2026-12-01T10:00:00.000Z",
        remitente: "a@b.test",
        asunto: "Docs",
        adjuntos: 1,
        concuerda: true,
      },
    ],
    hallazgos: [
      { campo: "bl", valor: "MAEU123456", evidencia: "B/L MAEU123456" },
      { campo: "contenedor", valor: "MSKU1234567", evidencia: "Container: MSKU1234567" },
    ],
  };

  beforeEach(() => {
    Object.values(m).forEach((f) => f.mockReset());
    m.bloquear.mockResolvedValue(true);
    m.loteUpdateMany.mockResolvedValue({ count: 1 });
    m.loteFindMany.mockResolvedValue([lote()]);
    m.correoFindMany.mockResolvedValue([]);
    m.ordenFindFirst.mockResolvedValue(ordenConResponsable());
  });

  it("con buzón aprobado busca en todo el buzón, aplica lo que concuerda y audita el acceso", async () => {
    m.buzonFindFirst.mockResolvedValue({ direccion: "resp@ricol.com.co" });
    const buscar = vi.fn().mockResolvedValue(encontrado);
    const r = await aplicarDocumentacionOrden("tenant-a", "o1", "u1", "resp@ricol.com.co", {
      buscarEnGmail: buscar,
    });

    expect(m.buzonFindFirst.mock.calls[0][0].where).toMatchObject({
      tenantId: "tenant-a",
      direccion: "resp@ricol.com.co",
      estado: { in: ["APROBADO", "ACTIVO"] },
    });
    expect(buscar).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ ok: true, busquedaGeneral: { realizada: true } });
    expect((r as { aplicados: unknown[] }).aplicados).toEqual([
      expect.objectContaining({ campo: "contenedor", valor: "MSKU1234567" }),
    ]);
    expect(m.auditoriaTop.mock.calls[0][0].data).toMatchObject({
      tenantId: "tenant-a",
      usuarioId: "u1",
      accion: "IMPORTACION_ORDEN_BUSQUEDA_CORREO",
    });
  });

  const conAdjunto = {
    ...encontrado,
    adjuntos: [
      {
        mensajeId: "<m1@x>",
        remitente: "a@b.test",
        asunto: "BL",
        fecha: "2026-12-01T10:00:00.000Z",
        nombre: "cert.pdf",
        mime: "application/pdf",
        contenido: Buffer.from("%PDF-1.4"),
        sha256: "d".repeat(64),
        analisis: null,
      },
    ],
    omitidos: [
      { nombre: "plan.xlsx", asunto: "BL", remitente: "a@b.test", motivo: "Tipo no permitido" },
    ],
  };

  it("con permiso de adjuntar guarda los documentos con el tenant y el actor de la sesión", async () => {
    m.buzonFindFirst.mockResolvedValue({ direccion: "resp@ricol.com.co" });
    const guardar = vi.fn().mockResolvedValue({
      adjuntados: [
        {
          id: "d1",
          nombre: "cert.pdf",
          clasificacion: "Imagen de correo",
          datos: {},
          legible: false,
        },
      ],
      yaExistian: [],
      omitidos: [],
    });
    const r = await aplicarDocumentacionOrden("tenant-a", "o1", "u1", "resp@ricol.com.co", {
      buscarEnGmail: vi.fn().mockResolvedValue(conAdjunto),
      adjuntar: { actorNombre: "Juan" },
      guardarAdjuntos: guardar,
    });
    expect(guardar).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "tenant-a",
        ordenId: "o1",
        actorId: "u1",
        actorNombre: "Juan",
      }),
    );
    const docs = (r as { documentos: { adjuntados: unknown[]; omitidos: { nombre: string }[] } })
      .documentos;
    expect(docs.adjuntados).toHaveLength(1);
    expect(docs.omitidos.map((o) => o.nombre)).toEqual(["plan.xlsx"]);
  });

  it("distribuye los documentos con los permisos de la sesión y avisa si cambiaron estados", async () => {
    m.buzonFindFirst.mockResolvedValue({ direccion: "resp@ricol.com.co" });
    const distribuir = vi.fn().mockResolvedValue({
      movimientos: [{ documento: "cert.pdf", destino: "Documentos del embarque" }],
      estados: ["ETA oficial: 2026-12-07"],
      pendientes: [],
    });
    const r = await aplicarDocumentacionOrden("tenant-a", "o1", "u1", "resp@ricol.com.co", {
      buscarEnGmail: vi.fn().mockResolvedValue(conAdjunto),
      adjuntar: { actorNombre: "Juan", transito: true, pagos: false },
      guardarAdjuntos: vi.fn().mockResolvedValue({ adjuntados: [], yaExistian: [], omitidos: [] }),
      distribuirDocumentos: distribuir,
    });
    expect(distribuir).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "tenant-a",
        ordenId: "o1",
        actorId: "u1",
        capacidades: { transito: true, pagos: false },
      }),
    );
    expect(r).toMatchObject({ estadosActualizados: true });
    expect(
      (r as { documentos: { distribucion: { movimientos: unknown[] } } }).documentos.distribucion
        .movimientos,
    ).toHaveLength(1);
  });

  it("sin permiso de adjuntar no guarda nada y lo informa como omitido", async () => {
    m.buzonFindFirst.mockResolvedValue({ direccion: "resp@ricol.com.co" });
    const guardar = vi.fn();
    const r = await aplicarDocumentacionOrden("tenant-a", "o1", "u1", "resp@ricol.com.co", {
      buscarEnGmail: vi.fn().mockResolvedValue(conAdjunto),
      adjuntar: null,
      guardarAdjuntos: guardar,
    });
    expect(guardar).not.toHaveBeenCalled();
    const docs = (r as { documentos: { adjuntados: unknown[]; omitidos: { motivo: string }[] } })
      .documentos;
    expect(docs.adjuntados).toHaveLength(0);
    expect(docs.omitidos.some((o) => /permiso/.test(o.motivo))).toBe(true);
  });

  it("si el correo NO es un buzón aprobado no consulta Gmail y lo explica", async () => {
    m.buzonFindFirst.mockResolvedValue(null);
    const buscar = vi.fn();
    const r = await aplicarDocumentacionOrden("t", "o1", "u1", "resp@ricol.com.co", {
      buscarEnGmail: buscar,
    });
    expect(buscar).not.toHaveBeenCalled();
    expect(r).toMatchObject({ ok: true, busquedaGeneral: { realizada: false } });
    expect(m.auditoriaTop).not.toHaveBeenCalled();
  });

  it("si Gmail falla no rompe: queda no realizada, con mensaje genérico y auditada", async () => {
    m.buzonFindFirst.mockResolvedValue({ direccion: "resp@ricol.com.co" });
    const r = await aplicarDocumentacionOrden("t", "o1", "u1", "resp@ricol.com.co", {
      buscarEnGmail: vi.fn().mockRejectedValue(new Error("invalid_grant secreto")),
    });
    expect(r).toMatchObject({
      ok: true,
      busquedaGeneral: {
        realizada: false,
        motivo: "No fue posible buscar en Gmail en este momento.",
      },
    });
    expect(JSON.stringify(r)).not.toContain("invalid_grant");
    expect(m.auditoriaTop).toHaveBeenCalledTimes(1);
  });

  it("un valor de Gmail que contradice al embarque va a revisión y no se aplica", async () => {
    m.buzonFindFirst.mockResolvedValue({ direccion: "resp@ricol.com.co" });
    m.loteFindMany.mockResolvedValue([lote({ contenedor: "ABCD1234567" })]);
    const r = await aplicarDocumentacionOrden("t", "o1", "u1", "resp@ricol.com.co", {
      buscarEnGmail: vi.fn().mockResolvedValue(encontrado),
    });
    expect((r as { aplicados: unknown[] }).aplicados).toEqual([]);
    expect((r as { revision: Array<{ campo: string }> }).revision[0].campo).toBe("contenedor");
  });
});

describe("proponerEmbarque · varios contenedores y puertos con país", () => {
  const h = (campo: string, valor: string) => ({ campo, valor, evidencia: null });

  it("varios contenedores válidos de un mismo BL no son conflicto: propone el primero y los lista", () => {
    const p = proponerEmbarque([
      h("bl", "MAEU123456"),
      h("contenedor", "ABCU1234567"),
      h("contenedor", "ABCU7654321"),
    ]);
    expect(p.datos.contenedor).toBe("ABCU1234567");
    expect(p.evidencias.contenedor).toContain("ABCU7654321");
    expect(p.conflictos).toEqual([]);
  });

  it("un contenedor inválido entre varios sigue siendo conflicto", () => {
    const p = proponerEmbarque([h("contenedor", "ABCU1234567"), h("contenedor", "XX12")]);
    expect(p.datos.contenedor).toBeNull();
    expect(p.conflictos.map((c) => c.campo)).toContain("contenedor");
  });

  it('"Haiphong" y "Haiphong, Vietnam" son el mismo puerto', () => {
    const p = proponerEmbarque([
      h("puertoOrigen", "Haiphong"),
      h("puertoOrigen", "Haiphong, Vietnam"),
    ]);
    expect(p.datos.puertoOrigen).toBe("Haiphong");
    expect(p.conflictos).toEqual([]);
  });

  it("puertos realmente distintos siguen siendo conflicto", () => {
    const p = proponerEmbarque([
      h("puertoDestino", "Buenaventura"),
      h("puertoDestino", "Cartagena"),
    ]);
    expect(p.datos.puertoDestino).toBeNull();
    expect(p.conflictos.map((c) => c.campo)).toContain("puertoDestino");
  });
});

describe("proponerEmbarque", () => {
  it("arma la propuesta con evidencia y marca lo obligatorio que falta", () => {
    const p = proponerEmbarque([
      h("bl", "MAEU123456"),
      h("contenedor", "msku1234567"),
      h("naviera", "Maersk"),
      h("puertoOrigen", "Shanghai"),
      h("etd", "05/11/2026"),
      h("eta", "2026-12-20"),
    ]);
    expect(p.datos).toEqual({
      blAwb: "MAEU123456",
      contenedor: "MSKU1234567",
      naviera: "Maersk",
      puertoOrigen: "Shanghai",
      puertoDestino: null,
      fechaEmbarque: "2026-11-05",
      fechaLlegadaEstimada: "2026-12-20",
    });
    expect(p.faltantes).toEqual(["puertoDestino"]);
    expect(p.evidencias.blAwb).toBe("evidencia MAEU123456");
    expect(p.conflictos).toEqual([]);
  });

  it("usa el AWB si no hay BL, y sin datos todo queda faltante", () => {
    expect(proponerEmbarque([h("awb", "123-12345678")]).datos.blAwb).toBe("123-12345678");
    expect(proponerEmbarque([]).faltantes).toEqual(["blAwb", "puertoOrigen", "puertoDestino"]);
  });

  it("valores distintos o contenedor inválido no se proponen y quedan como conflicto", () => {
    const p = proponerEmbarque([
      h("bl", "AAA111111"),
      h("bl", "BBB222222"),
      h("contenedor", "XX123"),
    ]);
    expect(p.datos.blAwb).toBeNull();
    expect(p.datos.contenedor).toBeNull();
    expect(p.conflictos.map((c) => c.campo)).toEqual(["blAwb", "contenedor"]);
    expect(p.faltantes).toContain("blAwb");
  });
});

describe("aplicarDocumentacionOrden sin embarques", () => {
  beforeEach(() => {
    Object.values(m).forEach((f) => f.mockReset());
    m.loteFindMany.mockResolvedValue([]);
    m.correoFindMany.mockResolvedValue([]);
    m.ordenFindFirst.mockResolvedValue(ordenConResponsable());
    m.buzonFindFirst.mockResolvedValue({ direccion: "resp@ricol.com.co" });
  });

  it("un único candidato se propone directo; no crea nada ni escribe en lotes", async () => {
    const hallazgos = [
      h("bl", "MAEU123456"),
      h("puertoOrigen", "Shanghai"),
      h("puertoDestino", "Cartagena"),
    ];
    const r = await aplicarDocumentacionOrden("t", "o1", "u1", "resp@ricol.com.co", {
      buscarEnGmail: vi.fn().mockResolvedValue({
        consulta: "q",
        mensajes: [],
        hallazgos,
        grupos: [
          { fecha: "2026-12-04T10:00:00.000Z", remitente: "x@y.test", asunto: "Docs", hallazgos },
        ],
      }),
    });
    expect(r).toMatchObject({
      ok: true,
      sinEmbarque: true,
      aplicados: [],
      propuestaEmbarque: { faltantes: [], datos: { blAwb: "MAEU123456" } },
      candidatosEmbarque: [{ asunto: "Docs" }],
    });
    expect(m.loteUpdateMany).not.toHaveBeenCalled();
  });

  it("varios candidatos: no hay propuesta única y la persona elige", async () => {
    const g = (asunto: string, bl: string) => ({
      fecha: "2026-12-04T10:00:00.000Z",
      remitente: "x@y.test",
      asunto,
      hallazgos: [h("bl", bl)],
    });
    const r = await aplicarDocumentacionOrden("t", "o1", "u1", "resp@ricol.com.co", {
      buscarEnGmail: vi.fn().mockResolvedValue({
        consulta: "q",
        mensajes: [],
        hallazgos: [],
        grupos: [g("IMP 1644", "279619770"), g("IMP 1642", "280785177")],
      }),
    });
    expect(r).toMatchObject({ ok: true, propuestaEmbarque: null });
    expect((r as { candidatosEmbarque: unknown[] }).candidatosEmbarque).toHaveLength(2);
  });

  it("con embarques la propuesta es null", async () => {
    m.loteFindMany.mockResolvedValue([lote()]);
    const r = await aplicarDocumentacionOrden("t", "o1", "u1", "resp@ricol.com.co", {
      buscarEnGmail: vi.fn().mockResolvedValue(null),
    });
    expect(r).toMatchObject({ ok: true, propuestaEmbarque: null });
  });
});

describe("candidatosDeGrupos", () => {
  it("ofrece un candidato por correo con BL y no repite el mismo BL", () => {
    const grupo = (asunto: string, bl: string | null, eta: string | null) => ({
      fecha: "2026-12-04T10:00:00.000Z",
      remitente: "x@y.test",
      asunto,
      hallazgos: [...(bl ? [h("bl", bl)] : []), ...(eta ? [h("eta", eta)] : [])],
    });
    const c = candidatosDeGrupos([
      grupo("IMP 1644", "279619770", "17/12/2026"),
      grupo("IMP 1642", "280785177", "13/12/2026"),
      grupo("Re: IMP 1644", "279619770", null),
      grupo("Sin BL", null, "01/01/2027"),
    ]);
    expect(
      c.map((x) => [x.asunto, x.propuesta.datos.blAwb, x.propuesta.datos.fechaLlegadaEstimada]),
    ).toEqual([
      ["IMP 1644", "279619770", "2026-12-17"],
      ["IMP 1642", "280785177", "2026-12-13"],
    ]);
  });
});

describe("revisarCorreosImportaciones (job)", () => {
  beforeEach(() => {
    m.ordenFindMany.mockReset();
    m.ordenFindFirst.mockReset();
  });
  it("solo revisa órdenes vigentes y confirmadas; sin correo la omite; un error no frena a las demás", async () => {
    m.ordenFindMany.mockResolvedValue([
      { id: "o1", tenantId: "t1" },
      { id: "o2", tenantId: "t2" },
      { id: "o3", tenantId: "t3" },
    ]);
    m.ordenFindFirst
      .mockResolvedValueOnce({
        id: "o1",
        estado: "Confirmada",
        correoSeguimiento: null,
        responsableUsuario: null,
      })
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await revisarCorreosImportaciones();
    expect(m.ordenFindMany.mock.calls[0][0].where).toMatchObject({
      eliminado: false,
      estado: "Confirmada",
    });
    expect(r).toEqual({ ordenes: 3, conCambios: 0, omitidas: 2, errores: 1 });
    // Cada orden se consulta con SU tenant, nunca con otro.
    expect(m.ordenFindFirst.mock.calls.map((c) => c[0].where.tenantId)).toEqual(["t1", "t2", "t3"]);
  });
});

describe("decidirDatosEmbarque · BL sin el prefijo de la naviera", () => {
  it("asigna los datos al embarque registrado con prefijo", () => {
    const d = decidirDatosEmbarque(
      [lote({ blAwb: "MAEU100GX21391" })],
      [h("bl", "100GX21391"), h("contenedor", "MSKU1234567")],
    );
    expect(d.revision).toEqual([]);
    expect(d.aplicar.map((a) => a.campo)).toContain("contenedor");
  });

  it("el mismo BL escrito con y sin prefijo no cuenta como dos", () => {
    const d = decidirDatosEmbarque(
      [lote({ blAwb: "MAEU100GX21391" })],
      [h("bl", "100GX21391"), h("bl", "MAEU100GX21391"), h("contenedor", "MSKU1234567")],
    );
    expect(d.revision).toEqual([]);
  });
});
