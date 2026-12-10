import { Prisma } from "@prisma/client";
import type { Response } from "express";
import { z } from "zod";
import { PAISES_VALIDOS } from "../proveedores/proveedores.schemas";
import { prisma } from "../../config/prisma";
import { resolverCiaSiesa } from "../../lib/siesa-tenant";
import type { AuthenticatedRequest } from "../../middleware/auth.middleware";
import {
  leerDatosOrdenImportacionSiesa,
  leerDocumentoImportacionSiesa,
  listarDocumentosImportacionSiesa,
  type DocumentoImportacionSiesa,
} from "../integraciones-siesa/siesa-importaciones.service";
import { bloquearOrdenVigente } from "./importaciones-bandeja-vinculo";
import { compararCosteoLoteConSiesa } from "./importaciones-siesa-costeo.service";
import { liberarVinculosSiesaDeAnuladas, ORDEN_VIGENTE } from "./importaciones-siesa-vinculo";
import { compararLoteConSiesa, puntajeCandidato } from "./importaciones-siesa-conciliacion";

/**
 * Integración de SOLO LECTURA con el módulo de importaciones de Siesa: el
 * documento IMP de cada embarque. RicoSoft nunca escribe en Siesa; lo único
 * que se guarda aquí es el vínculo lote → documento (con auditoría) y la
 * conciliación la sigue aplicando el usuario con el endpoint de asignaciones.
 *
 * Aislamiento: la compañía sale del tenant de la sesión (resolverCiaSiesa) y
 * todo lote se busca por { id, tenantId }; el cliente nunca envía ciaId.
 */

const DIAS_HACIA_ATRAS_CANDIDATOS = 120;
const MENSAJE_SIN_SIESA = "Este tenant no tiene una compañía de Siesa configurada.";
const MENSAJE_SIESA_NO_DISPONIBLE =
  "No fue posible consultar Siesa en este momento. Intenta de nuevo más tarde.";

export async function cargarLote(tenantId: string, loteId: string) {
  return prisma.loteImportacion.findFirst({
    where: { id: loteId, tenantId, ordenCompra: { tenantId } },
    select: {
      id: true,
      ordenCompraId: true,
      fechaEmbarque: true,
      createdAt: true,
      siesaImportDoctoRowId: true,
      ordenCompra: {
        select: {
          items: {
            select: {
              id: true,
              descripcion: true,
              itemRowId: true,
              siesaCiaId: true,
              cantidad: true,
            },
          },
        },
      },
      asignacionesEmbarque: {
        select: {
          itemId: true,
          cantidad: true,
          recibida: true,
          conciliada: true,
          documentoSiesa: true,
          actualizadoEn: true,
        },
      },
    },
  });
}

const aNumero = (d: Prisma.Decimal) => Number(d);

export function hoyBogota(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** Compara un lote ya cargado (ver cargarLote) con su documento IMP de Siesa. */
export function compararLoteCargado(
  lote: NonNullable<Awaited<ReturnType<typeof cargarLote>>>,
  documento: DocumentoImportacionSiesa,
) {
  return compararLoteConSiesa(
    lote.ordenCompra.items.map((i) => ({
      id: i.id,
      descripcion: i.descripcion,
      itemRowId: i.itemRowId,
      cantidad: aNumero(i.cantidad),
    })),
    lote.asignacionesEmbarque.map((a) => ({
      itemId: a.itemId,
      cantidad: aNumero(a.cantidad),
      recibida: aNumero(a.recibida),
      conciliada: aNumero(a.conciliada),
      documentoSiesa: a.documentoSiesa,
      actualizadoEn: a.actualizadoEn.toISOString(),
    })),
    documento,
    hoyBogota(),
  );
}

/** Estado del documento de Siesa vinculado al embarque y su comparación con RicoSoft. */
export const obtenerEstadoSiesaLote = async (req: AuthenticatedRequest, res: Response) => {
  const { tenantId } = req.user!;
  const lote = await cargarLote(tenantId, req.params.id);
  if (!lote) return res.status(404).json({ message: "Embarque no encontrado." });

  const ciaId = await resolverCiaSiesa(tenantId);
  if (!ciaId) return res.json({ disponible: false, motivo: MENSAJE_SIN_SIESA });
  if (!lote.siesaImportDoctoRowId) return res.json({ disponible: true, vinculado: false });

  try {
    const documento = await leerDocumentoImportacionSiesa(ciaId, lote.siesaImportDoctoRowId);
    if (!documento) {
      return res.json({
        disponible: true,
        vinculado: true,
        documento: null,
        motivo: "El documento vinculado ya no existe en Siesa.",
      });
    }
    const comparacion = compararLoteCargado(lote, documento);
    const { lineas: _lineas, ...cabecera } = documento;
    return res.json({ disponible: true, vinculado: true, documento: cabecera, comparacion });
  } catch (error) {
    console.error("Error al consultar el documento de importación en Siesa:", error);
    return res.json({ disponible: false, motivo: MENSAJE_SIESA_NO_DISPONIBLE });
  }
};

/** Documentos IMP recientes de Siesa que podrían corresponder a este embarque. */
export const listarCandidatosSiesaLote = async (req: AuthenticatedRequest, res: Response) => {
  const { tenantId } = req.user!;
  const lote = await cargarLote(tenantId, req.params.id);
  if (!lote) return res.status(404).json({ message: "Embarque no encontrado." });

  const ciaId = await resolverCiaSiesa(tenantId);
  if (!ciaId) return res.json({ disponible: false, motivo: MENSAJE_SIN_SIESA });

  const itemsVinculados = lote.ordenCompra.items.filter(
    (i) => i.itemRowId && i.siesaCiaId === ciaId,
  );
  if (itemsVinculados.length === 0) {
    return res.json({
      disponible: true,
      candidatos: [],
      motivo: "Vincula primero al menos un ítem de la orden con el maestro de Siesa.",
    });
  }

  try {
    const base = lote.fechaEmbarque ?? lote.createdAt;
    const desde = new Date(base.getTime() - DIAS_HACIA_ATRAS_CANDIDATOS * 24 * 60 * 60 * 1000);
    const [documentos, yaVinculados] = await Promise.all([
      listarDocumentosImportacionSiesa(ciaId, { desde }),
      prisma.loteImportacion.findMany({
        where: { tenantId, siesaImportDoctoRowId: { not: null }, ordenCompra: ORDEN_VIGENTE },
        select: { siesaImportDoctoRowId: true },
      }),
    ]);
    const ocupados = new Set(yaVinculados.map((l) => l.siesaImportDoctoRowId));
    const idsItems = itemsVinculados.map((i) => i.itemRowId as number);
    const cantidades = new Map(
      itemsVinculados.map((i) => [i.itemRowId as number, aNumero(i.cantidad)]),
    );

    const candidatos = documentos
      .filter((d) => !ocupados.has(d.rowId))
      .map((d) => ({ doc: d, ...puntajeCandidato(idsItems, cantidades, d) }))
      .filter((c) => c.enComun > 0)
      .sort(
        (a, b) =>
          b.cantidadesCoinciden - a.cantidadesCoinciden ||
          b.enComun - a.enComun ||
          b.doc.rowId - a.doc.rowId,
      )
      .slice(0, 15)
      .map(({ doc, enComun, cantidadesCoinciden }) => ({
        rowId: doc.rowId,
        numero: doc.numero,
        referenciaImportacion: doc.referenciaImportacion,
        fechaEmbarque: doc.fechaEmbarque,
        fechaArribo: doc.fechaArribo,
        estado: doc.estado,
        enComun,
        cantidadesCoinciden,
        lineas: doc.lineas
          .filter((l) => idsItems.includes(l.itemRowId))
          .map((l) => ({
            referencia: l.referencia,
            descripcion: l.descripcion,
            cantidadImportada: l.cantidadImportada,
            ordenCompra: l.ordenCompra,
          })),
      }));
    return res.json({ disponible: true, candidatos });
  } catch (error) {
    console.error("Error al listar documentos de importación de Siesa:", error);
    return res.json({ disponible: false, motivo: MENSAJE_SIESA_NO_DISPONIBLE });
  }
};

export const vinculoLoteSiesaSchema = z.object({
  documentoRowId: z.number().int().positive().max(2147483647),
});

/** Vincula el embarque con un documento IMP de Siesa. Idempotente para el mismo documento. */
export const vincularLoteSiesa = async (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, id: usuarioId } = req.user!;
  const { documentoRowId } = req.body as z.infer<typeof vinculoLoteSiesaSchema>;
  const lote = await cargarLote(tenantId, req.params.id);
  if (!lote) return res.status(404).json({ message: "Embarque no encontrado." });

  const ciaId = await resolverCiaSiesa(tenantId);
  if (!ciaId) return res.status(409).json({ message: MENSAJE_SIN_SIESA });

  let documento;
  try {
    documento = await leerDocumentoImportacionSiesa(ciaId, documentoRowId);
  } catch (error) {
    console.error("Error al verificar el documento de importación en Siesa:", error);
    return res.status(503).json({ message: MENSAJE_SIESA_NO_DISPONIBLE });
  }
  if (!documento) return res.status(404).json({ message: "El documento no existe en Siesa." });
  if (documento.estado === "ANULADO") {
    return res.status(409).json({ message: "El documento está anulado en Siesa." });
  }
  const idsOrden = new Set(
    lote.ordenCompra.items.filter((i) => i.siesaCiaId === ciaId).map((i) => i.itemRowId),
  );
  if (!documento.lineas.some((l) => idsOrden.has(l.itemRowId))) {
    return res
      .status(409)
      .json({ message: "El documento no incluye ningún ítem vinculado de esta orden." });
  }

  try {
    const resultado = await prisma.$transaction(async (tx) => {
      if (!(await bloquearOrdenVigente(tx, tenantId, lote.ordenCompraId))) {
        return { status: 409, message: "La orden ya no está vigente." };
      }
      await liberarVinculosSiesaDeAnuladas(tx, tenantId, { documentoRowId }, usuarioId);
      // Reclamo condicional: solo si sigue sin vínculo o ya tiene este mismo documento.
      const cambio = await tx.loteImportacion.updateMany({
        where: {
          id: lote.id,
          tenantId,
          OR: [{ siesaImportDoctoRowId: null }, { siesaImportDoctoRowId: documentoRowId }],
        },
        data: { siesaImportDoctoRowId: documentoRowId },
      });
      if (cambio.count !== 1) {
        return { status: 409, message: "El embarque ya está vinculado a otro documento de Siesa." };
      }
      if (lote.siesaImportDoctoRowId !== documentoRowId) {
        await tx.auditoria.create({
          data: {
            tenantId,
            usuarioId,
            accion: "IMPORTACION_LOTE_VINCULADO_SIESA",
            entidadTipo: "LoteImportacion",
            entidadId: lote.id,
            detalle: `Embarque vinculado con el documento ${documento.numero} de Siesa.`,
            datosNuevos: JSON.stringify({ documentoRowId, numero: documento.numero }),
          },
        });
      }
      return { status: 204 };
    });
    return resultado.status === 204
      ? res.status(204).send()
      : res.status(resultado.status).json({ message: resultado.message });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res
        .status(409)
        .json({ message: "Ese documento de Siesa ya está vinculado a otro embarque." });
    }
    console.error("Error al vincular el embarque con Siesa:", error);
    return res.status(500).json({ message: "No se pudo vincular el embarque con Siesa." });
  }
};

export const desvincularLoteSiesa = async (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, id: usuarioId } = req.user!;
  try {
    const resultado = await prisma.$transaction(async (tx) => {
      const lote = await tx.loteImportacion.findFirst({
        where: { id: req.params.id, tenantId },
        select: { id: true, siesaImportDoctoRowId: true },
      });
      if (!lote) return { status: 404, message: "Embarque no encontrado." };
      if (!lote.siesaImportDoctoRowId) return { status: 204 };
      const cambio = await tx.loteImportacion.updateMany({
        where: { id: lote.id, tenantId, siesaImportDoctoRowId: lote.siesaImportDoctoRowId },
        data: { siesaImportDoctoRowId: null },
      });
      if (cambio.count === 1) {
        await tx.auditoria.create({
          data: {
            tenantId,
            usuarioId,
            accion: "IMPORTACION_LOTE_DESVINCULADO_SIESA",
            entidadTipo: "LoteImportacion",
            entidadId: lote.id,
            detalle: "Se quitó el vínculo del embarque con el documento de Siesa.",
            datosAnteriores: JSON.stringify({ documentoRowId: lote.siesaImportDoctoRowId }),
          },
        });
      }
      return { status: 204 };
    });
    return resultado.status === 204
      ? res.status(204).send()
      : res.status(resultado.status).json({ message: resultado.message });
  } catch (error) {
    console.error("Error al desvincular el embarque de Siesa:", error);
    return res.status(500).json({ message: "No se pudo quitar el vínculo con Siesa." });
  }
};

const consultaDocumentosSchema = z.object({
  dias: z.coerce.number().int().min(1).max(730).default(180),
  incluirAnulados: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
});

/**
 * Lista de documentos IMP de Siesa (solo lectura) con el embarque de RicoSoft
 * al que están vinculados, si lo hay. La compañía sale del tenant.
 */
export const listarDocumentosSiesa = async (req: AuthenticatedRequest, res: Response) => {
  const { tenantId } = req.user!;
  const parsed = consultaDocumentosSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ message: "Parámetros inválidos." });
  const { dias, incluirAnulados } = parsed.data;

  const ciaId = await resolverCiaSiesa(tenantId);
  if (!ciaId) return res.json({ disponible: false, motivo: MENSAJE_SIN_SIESA });

  try {
    const desde = new Date(Date.now() - dias * 24 * 60 * 60 * 1000);
    const [documentos, vinculados] = await Promise.all([
      listarDocumentosImportacionSiesa(ciaId, { desde, limite: 500, incluirAnulados }),
      prisma.loteImportacion.findMany({
        where: { tenantId, siesaImportDoctoRowId: { not: null }, ordenCompra: ORDEN_VIGENTE },
        select: {
          id: true,
          siesaImportDoctoRowId: true,
          ordenCompra: { select: { id: true, numeroOrden: true } },
        },
      }),
    ]);
    const porDocumento = new Map(vinculados.map((l) => [l.siesaImportDoctoRowId, l]));
    return res.json({
      disponible: true,
      documentos: documentos.map((d) => {
        const lote = porDocumento.get(d.rowId);
        return {
          ...d,
          vinculo: lote
            ? {
                loteId: lote.id,
                ordenId: lote.ordenCompra.id,
                numeroOrden: lote.ordenCompra.numeroOrden,
              }
            : null,
        };
      }),
    });
  } catch {
    return res.json({ disponible: false, motivo: MENSAJE_SIESA_NO_DISPONIBLE });
  }
};

/**
 * Un documento IMP de Siesa (solo lectura) para prellenar el formulario de
 * nueva orden. Rechaza anulados; informa si ya está vinculado a un embarque.
 */
export const obtenerDocumentoSiesa = async (req: AuthenticatedRequest, res: Response) => {
  const { tenantId } = req.user!;
  const rowId = Number(req.params.rowId);
  if (!Number.isInteger(rowId) || rowId <= 0) {
    return res.status(400).json({ message: "Documento inválido." });
  }
  const ciaId = await resolverCiaSiesa(tenantId);
  if (!ciaId) return res.status(409).json({ message: MENSAJE_SIN_SIESA });

  let documento;
  try {
    documento = await leerDocumentoImportacionSiesa(ciaId, rowId);
  } catch {
    return res.status(502).json({ message: MENSAJE_SIESA_NO_DISPONIBLE });
  }
  if (!documento) return res.status(404).json({ message: "Documento IMP no encontrado en Siesa." });
  if (documento.estado === "ANULADO") {
    return res.status(409).json({ message: "El documento IMP está anulado en Siesa." });
  }
  const lote = await prisma.loteImportacion.findFirst({
    where: { tenantId, siesaImportDoctoRowId: rowId, ordenCompra: ORDEN_VIGENTE },
    select: { ordenCompra: { select: { id: true, numeroOrden: true } } },
  });

  // Datos comerciales (proveedor, moneda, tasa, precios…): si fallan, el
  // prellenado sigue con lo básico en vez de bloquear la creación.
  let datos = null;
  try {
    datos = await leerDatosOrdenImportacionSiesa(ciaId, rowId);
  } catch {
    datos = null;
  }
  const sugerencia = await armarSugerenciaOrden(tenantId, datos);
  return res.json({ documento, vinculo: lote?.ordenCompra ?? null, sugerencia });
};

const sinTildes = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/**
 * Cruza lo que trae Siesa con los catálogos de RicoSoft del tenant: proveedor
 * (por siesaTerceroRowId, nunca por NIT), país de origen y subpartida
 * arancelaria. Lo que no cruza se devuelve vacío para que el usuario lo elija.
 */
async function armarSugerenciaOrden(
  tenantId: string,
  datos: Awaited<ReturnType<typeof leerDatosOrdenImportacionSiesa>>,
) {
  if (!datos) return null;
  const proveedor = datos.proveedor
    ? await prisma.proveedor.findFirst({
        where: { tenantId, siesaTerceroRowId: datos.proveedor.terceroRowId },
        select: { id: true, nombre: true, paisOrigen: true },
      })
    : null;

  const origen = datos.origen ? sinTildes(datos.origen) : null;
  const ALIAS_PAIS: Record<string, string> = { usa: "Estados Unidos", eeuu: "Estados Unidos" };
  const paisPorOrigen = origen
    ? (PAISES_VALIDOS.find(
        (p) => sinTildes(p) === (ALIAS_PAIS[origen] ? sinTildes(ALIAS_PAIS[origen]) : origen),
      ) ?? null)
    : null;

  const posiciones = [
    ...new Set(
      datos.lineas
        .map((l) => l.posicionArancelaria?.replace(/\D/g, "") ?? "")
        .filter((p) => p.length > 0),
    ),
  ];
  const subpartidas = posiciones.length
    ? await prisma.clasificacionArancelariaMatriz.findMany({
        where: { subpartida: { in: posiciones.map((p) => p.slice(0, 10)) }, activo: true },
        select: { id: true, subpartida: true },
      })
    : [];
  const subPorCodigo = new Map(subpartidas.map((s) => [s.subpartida, s.id]));

  return {
    fechaOrden: datos.fechaOrden,
    incoterm: datos.incoterm,
    moneda: datos.moneda,
    tasaLocal: datos.tasaLocal,
    condicionPago: datos.condicionPago,
    origen: datos.origen,
    destino: datos.destino,
    via: datos.via,
    notas: datos.notas,
    paisOrigen: paisPorOrigen ?? proveedor?.paisOrigen ?? null,
    proveedor: proveedor
      ? { id: proveedor.id, nombre: proveedor.nombre }
      : datos.proveedor
        ? { id: null, nombre: datos.proveedor.nombre, nit: datos.proveedor.nit }
        : null,
    lineas: datos.lineas.map((l) => ({
      movtoRowId: l.movtoRowId,
      unidad: l.unidad,
      precioUnitario: l.precioUnitario,
      posicionArancelaria: l.posicionArancelaria,
      subpartidaArancelariaId:
        subPorCodigo.get(l.posicionArancelaria?.replace(/\D/g, "").slice(0, 10) ?? "") ?? null,
    })),
  };
}

/**
 * Costeo del embarque en RicoSoft frente al costo acumulado del IMP vinculado
 * en Siesa (solo lectura). Todo se filtra por tenant; el costeo de RicoSoft
 * se suma sobre los detalles del propio lote.
 */
export const obtenerCosteoSiesaLote = async (req: AuthenticatedRequest, res: Response) => {
  const { tenantId } = req.user!;
  const lote = await cargarLote(tenantId, req.params.id);
  if (!lote) return res.status(404).json({ message: "Embarque no encontrado." });

  const ciaId = await resolverCiaSiesa(tenantId);
  if (!ciaId) return res.json({ disponible: false, motivo: MENSAJE_SIN_SIESA });
  if (!lote.siesaImportDoctoRowId) return res.json({ disponible: true, vinculado: false });

  try {
    const r = await compararCosteoLoteConSiesa(
      tenantId,
      ciaId,
      lote.id,
      lote.siesaImportDoctoRowId,
    );
    return res.json({ disponible: true, vinculado: true, ...r });
  } catch (error) {
    console.error("Error al comparar el costeo con Siesa:", error);
    return res.json({ disponible: false, motivo: MENSAJE_SIESA_NO_DISPONIBLE });
  }
};
