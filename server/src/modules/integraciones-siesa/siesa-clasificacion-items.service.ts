import { getSiesaPool } from "../../config/siesa";

/**
 * Clasificación comercial del ítem en Siesa (solo lectura). No son columnas de t120: son criterios
 * del ítem (t125_mc_items_criterios) cuyo plan (t105) se llama LINEA o SUBLINEA y cuyo valor es el
 * criterio mayor (t106). Verificado en vivo en las compañías 1 y 2: planes 10=LINEA, 20=SUBLINEA
 * (también existen 30=DIVISION y 40=SUBDIVISION, que aquí no se usan). Se resuelve por DESCRIPCIÓN
 * del plan, no por su id, para no depender de la numeración de cada compañía. Un ítem puede no tener
 * el criterio (no es obligatorio): se devuelve null, nunca un valor inventado.
 */
export interface ClasificacionItemSiesa {
  linea: string | null;
  sublinea: string | null;
}

/** SQL Server admite ~2100 parámetros por consulta; se deja margen para @ciaId. */
const TAMANO_LOTE = 1000;

export async function leerClasificacionItemsSiesa(
  ciaId: number,
  itemRowIds: number[],
): Promise<Map<number, ClasificacionItemSiesa>> {
  const resultado = new Map<number, ClasificacionItemSiesa>();
  const ids = [...new Set(itemRowIds.filter((id) => Number.isInteger(id)))];
  if (ids.length === 0) return resultado;

  const pool = await getSiesaPool();
  for (let i = 0; i < ids.length; i += TAMANO_LOTE) {
    const lote = ids.slice(i, i + TAMANO_LOTE);
    const request = pool.request().input("ciaId", ciaId);
    lote.forEach((id, idx) => request.input(`i${idx}`, id));
    const parametros = lote.map((_, idx) => `@i${idx}`).join(", ");
    const { recordset } = await request.query<{
      itemRowId: number;
      plan: string;
      descripcion: string | null;
    }>(`
      SELECT
        c.f125_rowid_item AS itemRowId,
        UPPER(RTRIM(p.f105_descripcion)) AS [plan],
        RTRIM(m.f106_descripcion) AS descripcion
      FROM t125_mc_items_criterios c
      JOIN t105_mc_criterios_item_planes p
        ON p.f105_id_cia = c.f125_id_cia AND p.f105_id = c.f125_id_plan
      JOIN t106_mc_criterios_item_mayores m
        ON m.f106_id_cia = c.f125_id_cia
       AND m.f106_id_plan = c.f125_id_plan
       AND m.f106_id = c.f125_id_criterio_mayor
      WHERE c.f125_id_cia = @ciaId
        AND UPPER(RTRIM(p.f105_descripcion)) IN ('LINEA', 'SUBLINEA')
        AND c.f125_rowid_item IN (${parametros})
    `);
    for (const fila of recordset) {
      const actual = resultado.get(fila.itemRowId) ?? { linea: null, sublinea: null };
      const valor = fila.descripcion?.trim() || null;
      if (fila.plan === "LINEA") actual.linea = valor;
      else if (fila.plan === "SUBLINEA") actual.sublinea = valor;
      resultado.set(fila.itemRowId, actual);
    }
  }
  return resultado;
}

/**
 * Agrega `linea` y `sublinea` a cada elemento que tenga `itemRowId`. Es tolerante: si Siesa no
 * responde (o no hay compañía), los elementos salen con null y el llamador sigue funcionando —
 * la clasificación es informativa, nunca debe tumbar la pantalla que la muestra.
 */
export async function conClasificacionSiesa<T extends { itemRowId: number | null }>(
  ciaId: number | null,
  elementos: T[],
): Promise<(T & ClasificacionItemSiesa)[]> {
  const vacia: ClasificacionItemSiesa = { linea: null, sublinea: null };
  let mapa = new Map<number, ClasificacionItemSiesa>();
  if (ciaId !== null) {
    try {
      mapa = await leerClasificacionItemsSiesa(
        ciaId,
        elementos.flatMap((e) => (e.itemRowId === null ? [] : [e.itemRowId])),
      );
    } catch (error) {
      console.error("No se pudo leer la línea/sublínea de los ítems en Siesa:", error);
    }
  }
  return elementos.map((e) => ({
    ...e,
    ...((e.itemRowId !== null && mapa.get(e.itemRowId)) || vacia),
  }));
}
