/*
  DIAGNÓSTICO DE PRODUCTIVIDAD — IMPORTACIONES (solo lectura)
  Fecha de redacción: 2026-11-30
  Documento asociado: Reportes/DIAGNOSTICO_PRODUCTIVIDAD_IMPORTACIONES_2026-11-30.md

  REGLAS DE USO
  - SOLO SELECT. Ningún INSERT/UPDATE/DELETE/DDL. No modifica nada.
  - Todo filtra por @tenantId (reemplazar por el id de la empresa a evaluar).
  - Devuelve únicamente conteos, fechas mínimas/máximas, porcentajes y percentiles.
    NO devuelve correos, nombres, NIT, números de orden ni montos individuales.
  - Rango de fechas acotado por @desde / @hasta para no recorrer la historia completa.
  - Ejecutar fuera de horario pico y, si existe, sobre una réplica de solo lectura.
  - Cada bloque produce uno o más resultados; copie los resultados (no los datos
    de otra fuente) para cerrar el diagnóstico.
  - Los nombres de tablas/columnas fueron verificados contra server/prisma/schema.prisma
    el 2026-11-30. Si una consulta falla por un nombre, NO la edite al azar: repórtelo.
*/

SET NOCOUNT ON;

DECLARE @tenantId UNIQUEIDENTIFIER = '00000000-0000-0000-0000-000000000000'; -- <<< REEMPLAZAR
DECLARE @desde DATETIME2 = '2025-01-01';
DECLARE @hasta DATETIME2 = '2027-01-01';

/* ============================================================
   BLOQUE 0 — VERIFICACIÓN PREVIA (ejecutar PRIMERO, solo lectura)
   0A. ¿Qué migraciones de Importaciones están aplicadas en esta base?
       Cada bloque de abajo depende de una migración (tabla de dependencias):
         Bloque 2 (hitos), 3E/3F (documentos de lote), 5A (método de prorrateo)
           -> 20261026120000_importaciones_hitos_documentos_prorrateo
         Config. de correo (0B)
           -> 20261124160000_config_correo_importaciones
         Bloque 6 (asignaciones/Siesa)
           -> 20261124180000_disponibilidad_importaciones
         Bloque 7A (buzones)
           -> 20261125120000_buzones_importaciones
         Bloque 4F (reproceso / ingesta incompleta)
           -> 20261125150000_ingesta_segura_buzones
         Bloque 4G (leído en Gmail)
           -> 20261130120000_correo_leido_gmail
       Si una migración falta, los bloques que dependen de ella quedan
       NO VERIFICADOS: no los ejecute ni los incluya en los resultados.
       Recomendación: ejecutar BLOQUE POR BLOQUE (seleccionar y ejecutar), no el
       archivo completo, para que un objeto inexistente no impida el resto.
   ============================================================ */
SELECT migration_name, finished_at, rolled_back_at
FROM dbo._prisma_migrations
WHERE migration_name IN (
  '20261026120000_importaciones_hitos_documentos_prorrateo',
  '20261124160000_config_correo_importaciones',
  '20261124180000_disponibilidad_importaciones',
  '20261125120000_buzones_importaciones',
  '20261125150000_ingesta_segura_buzones',
  '20261130120000_correo_leido_gmail'
)
ORDER BY migration_name;

/* 0B. Estado de "piloto" de la Bandeja (fila id = 1 de ConfigCorreoImportaciones).
       Si existe, ANULA las variables IMPORTACIONES_EMAIL_SYNC_ENABLED /
       IMPORTACIONES_PROCESSING_ENABLED / ..._CRON (ver bandeja-operacion.ts:54-56).
       Si no existe fila, el efecto depende de IMPORTACIONES_SISTEMAS_TENANT_ID
       (ver documento, sección 2). No selecciona la etiqueta (no hace falta). */
SELECT id, lectura, procesamiento, minutos, correos, adjuntos
FROM dbo.ConfigCorreoImportaciones;

/* ============================================================
   BLOQUE 1 — LÍNEA BASE DE USO
   1A. Conteo mensual por entidad
   ============================================================ */
SELECT 'OrdenCompraIntl' AS entidad, FORMAT(createdAt, 'yyyy-MM') AS mes, COUNT(*) AS n
FROM dbo.OrdenCompraIntl
WHERE tenantId = @tenantId AND eliminado = 0 AND createdAt >= @desde AND createdAt < @hasta
GROUP BY FORMAT(createdAt, 'yyyy-MM')
UNION ALL
SELECT 'LoteImportacion', FORMAT(createdAt, 'yyyy-MM'), COUNT(*)
FROM dbo.LoteImportacion
WHERE tenantId = @tenantId AND createdAt >= @desde AND createdAt < @hasta
GROUP BY FORMAT(createdAt, 'yyyy-MM')
UNION ALL
SELECT 'ExpedienteAduanero', FORMAT(createdAt, 'yyyy-MM'), COUNT(*)
FROM dbo.ExpedienteAduanero
WHERE tenantId = @tenantId AND createdAt >= @desde AND createdAt < @hasta
GROUP BY FORMAT(createdAt, 'yyyy-MM')
UNION ALL
SELECT 'Costeo definitivo (filas)', FORMAT(fechaLiquidacion, 'yyyy-MM'), COUNT(*)
FROM dbo.CosteoImportacionDetalle
WHERE tenantId = @tenantId AND esProvisional = 0 AND fechaLiquidacion >= @desde AND fechaLiquidacion < @hasta
GROUP BY FORMAT(fechaLiquidacion, 'yyyy-MM')
UNION ALL
SELECT 'Costeo provisional (filas)', FORMAT(fechaLiquidacion, 'yyyy-MM'), COUNT(*)
FROM dbo.CosteoImportacionDetalle
WHERE tenantId = @tenantId AND esProvisional = 1 AND fechaLiquidacion >= @desde AND fechaLiquidacion < @hasta
GROUP BY FORMAT(fechaLiquidacion, 'yyyy-MM')
UNION ALL
SELECT 'ImportacionPago', FORMAT(createdAt, 'yyyy-MM'), COUNT(*)
FROM dbo.ImportacionPago
WHERE tenantId = @tenantId AND createdAt >= @desde AND createdAt < @hasta
GROUP BY FORMAT(createdAt, 'yyyy-MM')
UNION ALL
SELECT 'ImportacionActividad', FORMAT(createdAt, 'yyyy-MM'), COUNT(*)
FROM dbo.ImportacionActividad
WHERE tenantId = @tenantId AND createdAt >= @desde AND createdAt < @hasta
GROUP BY FORMAT(createdAt, 'yyyy-MM')
UNION ALL
SELECT 'ImportacionNovedad', FORMAT(createdAt, 'yyyy-MM'), COUNT(*)
FROM dbo.ImportacionNovedad
WHERE tenantId = @tenantId AND createdAt >= @desde AND createdAt < @hasta
GROUP BY FORMAT(createdAt, 'yyyy-MM')
UNION ALL
SELECT 'ImportacionCorreo', FORMAT(createdAt, 'yyyy-MM'), COUNT(*)
FROM dbo.ImportacionCorreo
WHERE tenantId = @tenantId AND createdAt >= @desde AND createdAt < @hasta
GROUP BY FORMAT(createdAt, 'yyyy-MM')
UNION ALL
SELECT 'ImportacionExcepcion', FORMAT(createdAt, 'yyyy-MM'), COUNT(*)
FROM dbo.ImportacionExcepcion
WHERE tenantId = @tenantId AND createdAt >= @desde AND createdAt < @hasta
GROUP BY FORMAT(createdAt, 'yyyy-MM')
ORDER BY entidad, mes;

/* 1B. Órdenes por estado */
SELECT estado, COUNT(*) AS n
FROM dbo.OrdenCompraIntl
WHERE tenantId = @tenantId AND eliminado = 0
GROUP BY estado
ORDER BY n DESC;

/* 1C. Lotes por estado */
SELECT estado, COUNT(*) AS n
FROM dbo.LoteImportacion
WHERE tenantId = @tenantId
GROUP BY estado
ORDER BY n DESC;

/* 1D. Primer y último registro por tabla principal */
SELECT 'OrdenCompraIntl' AS entidad, MIN(createdAt) AS primero, MAX(createdAt) AS ultimo, COUNT(*) AS total
FROM dbo.OrdenCompraIntl WHERE tenantId = @tenantId AND eliminado = 0
UNION ALL
SELECT 'LoteImportacion', MIN(createdAt), MAX(createdAt), COUNT(*)
FROM dbo.LoteImportacion WHERE tenantId = @tenantId
UNION ALL
SELECT 'ImportacionCorreo', MIN(createdAt), MAX(createdAt), COUNT(*)
FROM dbo.ImportacionCorreo WHERE tenantId = @tenantId
UNION ALL
SELECT 'ImportacionExcepcion', MIN(createdAt), MAX(createdAt), COUNT(*)
FROM dbo.ImportacionExcepcion WHERE tenantId = @tenantId
UNION ALL
SELECT 'ImportacionPago', MIN(createdAt), MAX(createdAt), COUNT(*)
FROM dbo.ImportacionPago WHERE tenantId = @tenantId;

/* ============================================================
   BLOQUE 2 — TIEMPOS DE CICLO (días)
   Solo calcula donde AMBAS fechas existen. n = casos medibles.
   OJO: "Borrador→Confirmada" y los cambios de estado del lote NO tienen
   timestamp propio en el esquema (ver documento, sección Bloque 2).
   ============================================================ */
WITH m AS (
  SELECT 'orden_a_cierre' AS metrica,
         DATEDIFF(DAY, o.fechaOrden, o.fechaCierre) AS dias
  FROM dbo.OrdenCompraIntl o
  WHERE o.tenantId = @tenantId AND o.eliminado = 0 AND o.estado = 'Cerrada'
    AND o.fechaCierre IS NOT NULL AND o.fechaOrden >= @desde AND o.fechaOrden < @hasta
  UNION ALL
  SELECT 'orden_a_llegada_real',
         DATEDIFF(DAY, o.fechaOrden, l.fechaLlegadaReal)
  FROM dbo.LoteImportacion l
  JOIN dbo.OrdenCompraIntl o ON o.id = l.ordenCompraId
  WHERE l.tenantId = @tenantId AND o.tenantId = @tenantId AND o.eliminado = 0
    AND l.fechaLlegadaReal IS NOT NULL AND o.fechaOrden >= @desde AND o.fechaOrden < @hasta
  UNION ALL
  SELECT 'embarque_a_llegada_real',
         DATEDIFF(DAY, l.fechaEmbarque, l.fechaLlegadaReal)
  FROM dbo.LoteImportacion l
  WHERE l.tenantId = @tenantId AND l.fechaEmbarque IS NOT NULL AND l.fechaLlegadaReal IS NOT NULL
    AND l.createdAt >= @desde AND l.createdAt < @hasta
  UNION ALL
  SELECT 'hito_embarque_a_llegada_puerto',
         DATEDIFF(DAY, a.fecha, b.fecha)
  FROM dbo.LoteImportacionHito a
  JOIN dbo.LoteImportacionHito b ON b.loteId = a.loteId AND b.tipo = 'LLEGADA_PUERTO'
  WHERE a.tenantId = @tenantId AND b.tenantId = @tenantId AND a.tipo = 'EMBARQUE_REAL'
    AND a.fecha >= @desde AND a.fecha < @hasta
  UNION ALL
  SELECT 'hito_llegada_puerto_a_recepcion_planta',
         DATEDIFF(DAY, a.fecha, b.fecha)
  FROM dbo.LoteImportacionHito a
  JOIN dbo.LoteImportacionHito b ON b.loteId = a.loteId AND b.tipo = 'RECEPCION_PLANTA'
  WHERE a.tenantId = @tenantId AND b.tenantId = @tenantId AND a.tipo = 'LLEGADA_PUERTO'
    AND a.fecha >= @desde AND a.fecha < @hasta
  UNION ALL
  SELECT 'dim_a_levante',
         DATEDIFF(DAY, e.fechaDIM, e.fechaLevante)
  FROM dbo.ExpedienteAduanero e
  WHERE e.tenantId = @tenantId AND e.fechaDIM IS NOT NULL AND e.fechaLevante IS NOT NULL
    AND e.createdAt >= @desde AND e.createdAt < @hasta
  UNION ALL
  SELECT 'llegada_real_a_costeo_definitivo',
         DATEDIFF(DAY, l.fechaLlegadaReal, c.primera)
  FROM dbo.LoteImportacion l
  JOIN (
    SELECT loteId, MIN(fechaLiquidacion) AS primera
    FROM dbo.CosteoImportacionDetalle
    WHERE tenantId = @tenantId AND esProvisional = 0
    GROUP BY loteId
  ) c ON c.loteId = l.id
  WHERE l.tenantId = @tenantId AND l.fechaLlegadaReal IS NOT NULL
    AND l.createdAt >= @desde AND l.createdAt < @hasta
)
SELECT DISTINCT
  metrica,
  COUNT(*)  OVER (PARTITION BY metrica) AS n,
  MIN(dias) OVER (PARTITION BY metrica) AS minimo,
  PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY dias) OVER (PARTITION BY metrica) AS mediana,
  PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY dias) OVER (PARTITION BY metrica) AS p90,
  MAX(dias) OVER (PARTITION BY metrica) AS maximo
FROM m
ORDER BY metrica;

/* ============================================================
   BLOQUE 3 — CALIDAD DE DATOS (% de registros con el campo lleno)
   ============================================================ */
/* 3A. Órdenes (campos opcionales; incoterm, moneda, país y TRM son obligatorios en el esquema) */
SELECT
  COUNT(*) AS ordenes,
  100.0 * SUM(CASE WHEN proveedorId IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)          AS pct_proveedor_catalogo,
  100.0 * SUM(CASE WHEN lugarPactado IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)         AS pct_lugar_pactado,
  100.0 * SUM(CASE WHEN formaPago IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)            AS pct_forma_pago,
  100.0 * SUM(CASE WHEN tasaCambioFecha IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)      AS pct_fecha_tasa_cambio,
  100.0 * SUM(CASE WHEN fechaRequeridaLlegada IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0) AS pct_fecha_requerida_llegada,
  100.0 * SUM(CASE WHEN responsableId IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)        AS pct_responsable,
  100.0 * SUM(CASE WHEN codigo IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)               AS pct_codigo_expediente
FROM dbo.OrdenCompraIntl
WHERE tenantId = @tenantId AND eliminado = 0 AND createdAt >= @desde AND createdAt < @hasta;

/* 3B. Ítems de órdenes (vínculo a Siesa = itemRowId) */
SELECT
  COUNT(*) AS items,
  100.0 * SUM(CASE WHEN i.itemRowId IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)                  AS pct_vinculado_siesa,
  100.0 * SUM(CASE WHEN i.referencia IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)                 AS pct_referencia,
  100.0 * SUM(CASE WHEN i.unidadMedida IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)               AS pct_unidad_medida,
  100.0 * SUM(CASE WHEN i.pesoKg IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)                     AS pct_peso,
  100.0 * SUM(CASE WHEN i.volumenM3 IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)                  AS pct_volumen,
  100.0 * SUM(CASE WHEN i.subpartidaArancelariaId IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)    AS pct_subpartida
FROM dbo.ItemOrdenCompraIntl i
JOIN dbo.OrdenCompraIntl o ON o.id = i.ordenCompraId
WHERE o.tenantId = @tenantId AND o.eliminado = 0 AND o.createdAt >= @desde AND o.createdAt < @hasta;

/* 3C. Lotes */
SELECT
  COUNT(*) AS lotes,
  100.0 * SUM(CASE WHEN contenedor IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)             AS pct_contenedor,
  100.0 * SUM(CASE WHEN naviera IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)               AS pct_naviera,
  100.0 * SUM(CASE WHEN fechaEmbarque IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)         AS pct_fecha_embarque,
  100.0 * SUM(CASE WHEN fechaLlegadaEstimada IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)  AS pct_eta_proveedor,
  100.0 * SUM(CASE WHEN fechaLlegadaReal IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)      AS pct_llegada_real,
  100.0 * SUM(CASE WHEN buqueImo IS NOT NULL OR buqueMmsi IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0) AS pct_identificador_buque,
  100.0 * SUM(CASE WHEN booking IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)               AS pct_booking
FROM dbo.LoteImportacion
WHERE tenantId = @tenantId AND createdAt >= @desde AND createdAt < @hasta;

/* 3D. Expedientes */
SELECT
  COUNT(*) AS expedientes,
  100.0 * SUM(CASE WHEN numeroDIM IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)     AS pct_numero_dim,
  100.0 * SUM(CASE WHEN fechaDIM IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)      AS pct_fecha_dim,
  100.0 * SUM(CASE WHEN dimRuta IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)       AS pct_archivo_dim,
  100.0 * SUM(CASE WHEN facturaComercialRuta IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0) AS pct_factura_comercial,
  100.0 * SUM(CASE WHEN certificadoOrigenRuta IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0) AS pct_certificado_origen,
  100.0 * SUM(CASE WHEN fechaLevante IS NOT NULL THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)  AS pct_fecha_levante
FROM dbo.ExpedienteAduanero
WHERE tenantId = @tenantId AND createdAt >= @desde AND createdAt < @hasta;

/* 3E. Documentos de lote: primero ver QUÉ valores de tipo existen realmente
       (no se asume si se guarda la clave "bl-awb" o la etiqueta). */
SELECT tipo, COUNT(*) AS documentos, COUNT(DISTINCT loteId) AS lotes_con_documento
FROM dbo.LoteImportacionDocumento
WHERE tenantId = @tenantId
GROUP BY tipo
ORDER BY documentos DESC;

/* 3F. Lotes sin ningún documento de lote */
SELECT COUNT(*) AS lotes_sin_documentos
FROM dbo.LoteImportacion l
WHERE l.tenantId = @tenantId AND l.createdAt >= @desde AND l.createdAt < @hasta
  AND NOT EXISTS (SELECT 1 FROM dbo.LoteImportacionDocumento d WHERE d.loteId = l.id AND d.tenantId = @tenantId);

/* 3G. Vistos buenos por estado */
SELECT v.estado, COUNT(*) AS n
FROM dbo.VistoBuenoAduanero v
JOIN dbo.ExpedienteAduanero e ON e.id = v.expedienteId
WHERE e.tenantId = @tenantId
GROUP BY v.estado
ORDER BY n DESC;

/* ============================================================
   BLOQUE 4 — EXCEPCIONES Y RETRABAJO
   ============================================================ */
/* 4A. Excepciones por tipo y estado */
SELECT tipo, estado, COUNT(*) AS n
FROM dbo.ImportacionExcepcion
WHERE tenantId = @tenantId AND createdAt >= @desde AND createdAt < @hasta
GROUP BY tipo, estado
ORDER BY tipo, estado;

/* 4B. Tiempo de resolución (horas) de excepciones cerradas */
WITH t AS (
  SELECT tipo, DATEDIFF(HOUR, createdAt, resueltoEn) AS horas
  FROM dbo.ImportacionExcepcion
  WHERE tenantId = @tenantId AND resueltoEn IS NOT NULL
    AND createdAt >= @desde AND createdAt < @hasta
)
SELECT DISTINCT
  tipo,
  COUNT(*) OVER (PARTITION BY tipo) AS n,
  PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY horas) OVER (PARTITION BY tipo) AS mediana_horas,
  PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY horas) OVER (PARTITION BY tipo) AS p90_horas,
  MAX(horas) OVER (PARTITION BY tipo) AS maximo_horas
FROM t
ORDER BY tipo;

/* 4C. Correos por estado de procesamiento */
SELECT estadoProcesamiento, COUNT(*) AS n
FROM dbo.ImportacionCorreo
WHERE tenantId = @tenantId AND createdAt >= @desde AND createdAt < @hasta
GROUP BY estadoProcesamiento
ORDER BY n DESC;

/* 4D. PROXY (no medida directa): correos RESUELTO que nunca tuvieron excepción.
       El esquema no registra quién/qué los resolvió; esta cifra es una aproximación
       a "resueltos sin intervención humana" y debe leerse como tal. */
SELECT
  COUNT(*) AS correos_resueltos,
  SUM(CASE WHEN x.correoId IS NULL THEN 1 ELSE 0 END) AS resueltos_sin_excepcion
FROM dbo.ImportacionCorreo c
LEFT JOIN (SELECT DISTINCT correoId FROM dbo.ImportacionExcepcion) x ON x.correoId = c.id
WHERE c.tenantId = @tenantId AND c.estadoProcesamiento = 'RESUELTO'
  AND c.createdAt >= @desde AND c.createdAt < @hasta;

/* 4E. Correos de la bandeja sin empresa asignada (tenantId NULL): solo conteo global */
SELECT COUNT(*) AS correos_sin_empresa FROM dbo.ImportacionCorreo WHERE tenantId IS NULL;

/* 4F. Correos con error, reproceso histórico e ingesta incompleta.
       Requiere migración 20261125150000_ingesta_segura_buzones. */
SELECT
  SUM(CASE WHEN estadoProcesamiento = 'ERROR' THEN 1 ELSE 0 END)            AS en_error,
  SUM(CASE WHEN reprocesoHistorico = 1 THEN 1 ELSE 0 END)                   AS marcados_reproceso_historico,
  SUM(CASE WHEN ingestaCompleta = 0 THEN 1 ELSE 0 END)                      AS ingesta_incompleta
FROM dbo.ImportacionCorreo
WHERE tenantId = @tenantId AND createdAt >= @desde AND createdAt < @hasta;

/* 4G. Estado de lectura en Gmail (foto en la ingesta; NULL = histórico).
       Requiere migración 20261130120000_correo_leido_gmail (la columna leidoEnGmail).
       Si el BLOQUE 0 muestra que esa migración NO está aplicada, este bloque queda
       NO VERIFICADO y no debe ejecutarse. */
SELECT
  SUM(CASE WHEN leidoEnGmail = 1 THEN 1 ELSE 0 END)     AS leidos_en_gmail,
  SUM(CASE WHEN leidoEnGmail = 0 THEN 1 ELSE 0 END)     AS no_leidos_en_gmail,
  SUM(CASE WHEN leidoEnGmail IS NULL THEN 1 ELSE 0 END) AS lectura_desconocida
FROM dbo.ImportacionCorreo
WHERE tenantId = @tenantId AND createdAt >= @desde AND createdAt < @hasta;

/* ============================================================
   BLOQUE 5 — PRECISIÓN DE COSTEO
   Solo aplica donde existe fila provisional Y definitiva para el mismo (lote, ítem).
   ============================================================ */
/* 5A. Método de prorrateo usado (NULL = liquidaciones históricas, todas por FOB) */
SELECT ISNULL(metodoProrrateoGastos, 'NULL (histórico/provisional)') AS metodo, esProvisional, COUNT(*) AS filas
FROM dbo.CosteoImportacionDetalle
WHERE tenantId = @tenantId AND fechaLiquidacion >= @desde AND fechaLiquidacion < @hasta
GROUP BY metodoProrrateoGastos, esProvisional
ORDER BY esProvisional, metodo;

/* 5B. Desviación porcentual del costo unitario: definitivo vs provisional más reciente */
WITH prov AS (
  SELECT loteId, itemId, costoUnitarioCop,
         ROW_NUMBER() OVER (PARTITION BY loteId, itemId ORDER BY fechaLiquidacion DESC) AS rn
  FROM dbo.CosteoImportacionDetalle
  WHERE tenantId = @tenantId AND esProvisional = 1
),
def AS (
  SELECT loteId, itemId, costoUnitarioCop,
         ROW_NUMBER() OVER (PARTITION BY loteId, itemId ORDER BY fechaLiquidacion DESC) AS rn
  FROM dbo.CosteoImportacionDetalle
  WHERE tenantId = @tenantId AND esProvisional = 0
    AND fechaLiquidacion >= @desde AND fechaLiquidacion < @hasta
),
d AS (
  SELECT 100.0 * (def.costoUnitarioCop - prov.costoUnitarioCop) / NULLIF(prov.costoUnitarioCop, 0) AS pct,
         'desviacion_pct_costo_unitario' AS metrica
  FROM def
  JOIN prov ON prov.loteId = def.loteId AND prov.itemId = def.itemId AND prov.rn = 1
  WHERE def.rn = 1
)
SELECT DISTINCT
  metrica,
  COUNT(*) OVER () AS n_pares,
  MIN(pct) OVER () AS minimo_pct,
  PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY pct) OVER () AS mediana_pct,
  PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY pct) OVER () AS p90_pct,
  MAX(pct) OVER () AS maximo_pct
FROM d;

/* 5C. TRM de liquidación vs TRM pactada en la orden (% de diferencia, filas definitivas) */
WITH d AS (
  SELECT 100.0 * (c.trmLiquidacion - o.trmPactada) / NULLIF(o.trmPactada, 0) AS pct
  FROM dbo.CosteoImportacionDetalle c
  JOIN dbo.LoteImportacion l ON l.id = c.loteId
  JOIN dbo.OrdenCompraIntl o ON o.id = l.ordenCompraId
  WHERE c.tenantId = @tenantId AND l.tenantId = @tenantId AND o.tenantId = @tenantId
    AND c.esProvisional = 0
    AND c.fechaLiquidacion >= @desde AND c.fechaLiquidacion < @hasta
)
SELECT DISTINCT
  COUNT(*) OVER () AS n,
  MIN(pct) OVER () AS minimo_pct,
  PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY pct) OVER () AS mediana_pct,
  PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY pct) OVER () AS p90_pct,
  MAX(pct) OVER () AS maximo_pct
FROM d;

/* 5D. Consistencia estado de lote vs costeo definitivo */
SELECT
  SUM(CASE WHEN l.estado = 'Nacionalizado' AND c.loteId IS NULL THEN 1 ELSE 0 END) AS nacionalizados_sin_costeo_definitivo,
  SUM(CASE WHEN l.estado <> 'Nacionalizado' AND c.loteId IS NOT NULL THEN 1 ELSE 0 END) AS con_costeo_definitivo_sin_estado_nacionalizado
FROM dbo.LoteImportacion l
LEFT JOIN (
  SELECT DISTINCT loteId FROM dbo.CosteoImportacionDetalle WHERE tenantId = @tenantId AND esProvisional = 0
) c ON c.loteId = l.id
WHERE l.tenantId = @tenantId AND l.createdAt >= @desde AND l.createdAt < @hasta;

/* ============================================================
   BLOQUE 6 — RECEPCIÓN Y REGISTRO EN SIESA (ImportacionAsignacionEmbarque)
   OJO: esa tabla NO tiene tenantId; se filtra por el lote.
   documentoSiesa es texto libre; NO hay timestamp de "registrado en Siesa":
   actualizadoEn es solo la última modificación de la fila (aproximación).
   ============================================================ */
SELECT
  COUNT(*) AS asignaciones,
  SUM(CASE WHEN a.recibida > 0 THEN 1 ELSE 0 END)                                   AS con_recepcion,
  SUM(CASE WHEN a.conciliada > 0 THEN 1 ELSE 0 END)                                 AS con_conciliacion,
  SUM(CASE WHEN a.documentoSiesa IS NOT NULL AND LTRIM(RTRIM(a.documentoSiesa)) <> '' THEN 1 ELSE 0 END) AS con_documento_siesa,
  SUM(CASE WHEN a.recibida > 0 AND a.conciliada = 0 THEN 1 ELSE 0 END)             AS recibida_sin_conciliar,
  SUM(CASE WHEN a.recibida > a.conciliada THEN 1 ELSE 0 END)                       AS recibida_mayor_que_conciliada,
  SUM(CASE WHEN a.fechaDisponibilidad IS NOT NULL THEN 1 ELSE 0 END)               AS con_fecha_disponibilidad
FROM dbo.ImportacionAsignacionEmbarque a
JOIN dbo.LoteImportacion l ON l.id = a.loteId
WHERE l.tenantId = @tenantId AND l.createdAt >= @desde AND l.createdAt < @hasta;

/* 6B. Lotes con hito RECEPCION_PLANTA pero sin ninguna asignación conciliada */
SELECT COUNT(*) AS lotes_recibidos_sin_conciliacion
FROM dbo.LoteImportacionHito h
JOIN dbo.LoteImportacion lh ON lh.id = h.loteId AND lh.tenantId = @tenantId
WHERE h.tenantId = @tenantId AND h.tipo = 'RECEPCION_PLANTA'
  AND h.fecha >= @desde AND h.fecha < @hasta
  AND NOT EXISTS (
    SELECT 1
    FROM dbo.ImportacionAsignacionEmbarque a
    JOIN dbo.LoteImportacion la ON la.id = a.loteId AND la.tenantId = @tenantId
    WHERE a.loteId = h.loteId AND a.conciliada > 0
  );

/* ============================================================
   BLOQUE 7 — BUZONES, CORREOS Y TRACKING
   ============================================================ */
/* 7A. Buzones por estado y si tienen etiqueta configurada (sin mostrar direcciones) */
SELECT estado,
       COUNT(*) AS buzones,
       SUM(CASE WHEN etiquetaId IS NULL THEN 1 ELSE 0 END) AS sin_etiqueta,
       SUM(CASE WHEN ultimoError IS NOT NULL THEN 1 ELSE 0 END) AS con_ultimo_error,
       MAX(ultimaEjecucion) AS ultima_ejecucion_mas_reciente
FROM dbo.BuzonImportaciones
WHERE tenantId = @tenantId
GROUP BY estado
ORDER BY estado;

/* 7B. Adjuntos por estado de extracción */
SELECT a.estadoExtraccion, COUNT(*) AS n
FROM dbo.ImportacionCorreoAdjunto a
JOIN dbo.ImportacionCorreo c ON c.id = a.correoId
WHERE c.tenantId = @tenantId AND c.createdAt >= @desde AND c.createdAt < @hasta
GROUP BY a.estadoExtraccion
ORDER BY n DESC;

/* 7C. Lotes por estado y proveedor de tracking (mock = simulado) */
SELECT estadoTracking, ISNULL(proveedorTracking, '(nunca sincronizado)') AS proveedor_tracking, COUNT(*) AS lotes
FROM dbo.LoteImportacion
WHERE tenantId = @tenantId
GROUP BY estadoTracking, proveedorTracking
ORDER BY lotes DESC;

/* 7D. ¿Existen novedades o historial generados por el proveedor simulado? (prefijo [SIMULADO]) */
SELECT
  (SELECT COUNT(*) FROM dbo.ImportacionNovedad n
    WHERE n.tenantId = @tenantId AND LEFT(n.descripcion, 10) = '[SIMULADO]') AS novedades_simuladas,
  (SELECT COUNT(*) FROM dbo.ImportacionHistorial h
    JOIN dbo.OrdenCompraIntl o ON o.id = h.ordenCompraId
    WHERE o.tenantId = @tenantId AND LEFT(h.accion, 10) = '[SIMULADO]') AS historial_simulado;

/* 7E. Novedades y actividades: estado actual */
SELECT 'novedad' AS tipo, estado, prioridad AS detalle, COUNT(*) AS n
FROM dbo.ImportacionNovedad
WHERE tenantId = @tenantId
GROUP BY estado, prioridad
UNION ALL
SELECT 'actividad', estado, etapa, COUNT(*)
FROM dbo.ImportacionActividad
WHERE tenantId = @tenantId
GROUP BY estado, etapa
ORDER BY tipo, estado;

/* 7F. Pagos por estado y moneda (conteo y vencidos; sin montos individuales) */
SELECT estado, moneda, COUNT(*) AS pagos,
       SUM(CASE WHEN estado = 'Pendiente' AND fechaVencimiento < SYSUTCDATETIME() THEN 1 ELSE 0 END) AS pendientes_vencidos
FROM dbo.ImportacionPago
WHERE tenantId = @tenantId AND createdAt >= @desde AND createdAt < @hasta
GROUP BY estado, moneda
ORDER BY estado, moneda;
