import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { bloquearOrdenVigente } from "./importaciones-bandeja-vinculo";
import type { FilaEmbarqueProveedor } from "../../integrations/document-extraction/tabla-embarque-proveedor";

/**
 * Aplica al embarque lo que dice la tabla del correo del proveedor:
 *  - completa SOLO los campos vacíos (ETA, fecha de embarque, naviera, buque);
 *  - si la ETA del correo difiere de la ya registrada y la carga no ha llegado a puerto,
 *    NO la cambia: abre una novedad para que una persona la confirme.
 * El correo es un dato externo: nunca sobrescribe lo que ya está. Todo ocurre en una
 * transacción con la orden bloqueada (no se escribe sobre órdenes anuladas o eliminadas).
 */
export type FilaConFecha = FilaEmbarqueProveedor & { fechaCorreo: string };

export interface ResultadoTablaProveedor {
  /** Textos de lo que cambió o se avisó. */
  cambios: string[];
  /** `loteId:campo` completados desde la tabla (para no pisarlos con datos menos precisos). */
  completados: Set<string>;
}

const normalizar = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");
const aFecha = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const corta = (d: Date) => d.toISOString().slice(0, 10);

export async function aplicarTablaProveedor(
  tenantId: string,
  ordenId: string,
  filas: readonly FilaConFecha[],
  actor: { id: string | null; nombre: string },
): Promise<ResultadoTablaProveedor> {
  const resultado: ResultadoTablaProveedor = { cambios: [], completados: new Set() };
  if (filas.length === 0) return resultado;
  return prisma.$transaction(async (tx) => {
    if (!(await bloquearOrdenVigente(tx, tenantId, ordenId))) return resultado;
    await aplicarFilas(tx, tenantId, ordenId, filas, actor, resultado);
    return resultado;
  });
}

async function aplicarFilas(
  tx: Prisma.TransactionClient,
  tenantId: string,
  ordenId: string,
  filas: readonly FilaConFecha[],
  actor: { id: string | null; nombre: string },
  resultado: ResultadoTablaProveedor,
): Promise<void> {
  const lotes = await tx.loteImportacion.findMany({
    where: { tenantId, ordenCompraId: ordenId },
    select: {
      id: true,
      blAwb: true,
      fechaLlegadaEstimada: true,
      fechaEmbarque: true,
      fechaLlegadaReal: true,
      naviera: true,
      buqueNombre: true,
      hitos: { select: { tipo: true } },
    },
  });

  for (const lote of lotes) {
    // El correo más reciente que trae este BL es el que manda.
    const fila = filas
      .filter((f) => normalizar(f.blAwb) === normalizar(lote.blAwb))
      .sort((a, b) => b.fechaCorreo.localeCompare(a.fechaCorreo))[0];
    if (!fila) continue;

    const candidatos: Array<{
      campo: "fechaLlegadaEstimada" | "fechaEmbarque" | "naviera" | "buqueNombre";
      etiqueta: string;
      valor: Date | string | null;
      texto: string | null;
    }> = [
      {
        campo: "fechaLlegadaEstimada",
        etiqueta: "Llegada estimada",
        valor: lote.fechaLlegadaEstimada ? null : aFecha(fila.eta),
        texto: fila.eta,
      },
      {
        campo: "fechaEmbarque",
        etiqueta: "Fecha de embarque",
        valor: lote.fechaEmbarque || !fila.etd ? null : aFecha(fila.etd),
        texto: fila.etd,
      },
      {
        campo: "naviera",
        etiqueta: "Naviera",
        valor: lote.naviera?.trim() ? null : fila.naviera,
        texto: fila.naviera,
      },
      {
        campo: "buqueNombre",
        etiqueta: "Buque",
        valor: lote.buqueNombre?.trim() ? null : fila.buque,
        texto: fila.buque,
      },
    ];

    const aplicados: string[] = [];
    for (const c of candidatos) {
      if (!c.valor) continue;
      const vacio =
        c.campo === "naviera" || c.campo === "buqueNombre"
          ? { OR: [{ [c.campo]: null }, { [c.campo]: "" }] }
          : { [c.campo]: null };
      const r = await tx.loteImportacion.updateMany({
        where: { id: lote.id, tenantId, ...vacio },
        data: { [c.campo]: c.valor },
      });
      if (r.count !== 1) continue;
      resultado.completados.add(`${lote.id}:${c.campo}`);
      aplicados.push(`${c.etiqueta}: ${c.texto}`);
    }
    if (aplicados.length > 0) {
      const detalle = `Lote ${lote.blAwb}: ${aplicados.join(", ")} (tabla del correo del ${fila.fechaCorreo.slice(0, 10)})`;
      await tx.importacionHistorial.create({
        data: {
          ordenCompraId: ordenId,
          actor: actor.nombre,
          accion: "Datos del embarque completados desde la tabla del correo",
          detalle,
          etapa: "Embarque",
        },
      });
      await tx.auditoria.create({
        data: {
          tenantId,
          usuarioId: actor.id,
          accion: "IMPORTACION_DATOS_TABLA_CORREO",
          entidadTipo: "LoteImportacion",
          entidadId: lote.id,
          detalle: detalle.slice(0, 500),
        },
      });
      resultado.cambios.push(...aplicados.map((a) => `${a} (BL ${lote.blAwb})`));
    }

    const registrada = lote.fechaLlegadaEstimada ? corta(lote.fechaLlegadaEstimada) : null;
    const yaLlego =
      Boolean(lote.fechaLlegadaReal) || lote.hitos.some((h) => h.tipo === "LLEGADA_PUERTO");
    if (!registrada || registrada === fila.eta || yaLlego) continue;
    // reglaOrigen evita repetir el aviso por la misma fecha.
    const reglaOrigen = `eta-correo:${lote.id}:${fila.eta}`;
    const yaAvisado = await tx.importacionNovedad.findFirst({
      where: { tenantId, ordenCompraId: ordenId, reglaOrigen },
      select: { id: true },
    });
    if (yaAvisado) continue;
    // automatica=false a propósito: la sincronización de novedades automáticas cierra las que
    // no reconoce.
    await tx.importacionNovedad.create({
      data: {
        tenantId,
        ordenCompraId: ordenId,
        tipo: fila.eta > registrada ? "Retraso" : "Inconsistencia",
        descripcion: `El correo del proveedor del ${fila.fechaCorreo.slice(0, 10)} informa llegada a puerto el ${fila.eta} (BL ${lote.blAwb}); en RicoSoft figura ${registrada}.`,
        origen: "PorDeterminar",
        prioridad: "Alta",
        accionRequerida: "Confirmar y actualizar la llegada estimada del embarque.",
        automatica: false,
        reglaOrigen,
        creadoPorNombre: "Sistema",
      },
    });
    await tx.importacionHistorial.create({
      data: {
        ordenCompraId: ordenId,
        actor: actor.nombre,
        accion: "Novedad: cambio de llegada estimada informado por correo",
        detalle: `Lote ${lote.blAwb}: ${registrada} -> ${fila.eta}`,
        etapa: "Tránsito",
      },
    });
    resultado.cambios.push(
      `Aviso: la llegada estimada cambió a ${fila.eta} según correo (BL ${lote.blAwb})`,
    );
  }
}
