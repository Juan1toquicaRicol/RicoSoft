-- SOLO LECTURA. Ejecutar en QA/producción ANTES de decidir un índice único sobre
-- OrdenCompraIntl.codigo / numeroOrden (hoy la unicidad la garantiza el contador
-- `ConsecutivoImportacion`, no la base de datos). En saas_dev: 0 órdenes, por lo
-- que no sirve como evidencia.

-- 1) Duplicados de código por empresa.
SELECT tenantId, codigo, COUNT(*) AS veces
FROM OrdenCompraIntl
GROUP BY tenantId, codigo
HAVING COUNT(*) > 1;

-- 2) Duplicados de número de orden por empresa.
SELECT tenantId, numeroOrden, COUNT(*) AS veces
FROM OrdenCompraIntl
GROUP BY tenantId, numeroOrden
HAVING COUNT(*) > 1;

-- 3) Órdenes con formato IMP-<año>-<n> cuyo contador quedó por debajo del máximo
--    usado (el contador debería ser >= MAX(n) + 1 de cada año).
SELECT c.tenantId, c.anio, c.siguienteConsecutivo,
       MAX(TRY_CAST(RIGHT(o.codigo, LEN(o.codigo) - LEN('IMP-' + CAST(c.anio AS VARCHAR(4)) + '-')) AS INT)) AS maximoUsado
FROM ConsecutivoImportacion c
JOIN OrdenCompraIntl o
  ON o.tenantId = c.tenantId
 AND o.codigo LIKE 'IMP-' + CAST(c.anio AS VARCHAR(4)) + '-%'
GROUP BY c.tenantId, c.anio, c.siguienteConsecutivo
HAVING c.siguienteConsecutivo <= MAX(TRY_CAST(RIGHT(o.codigo, LEN(o.codigo) - LEN('IMP-' + CAST(c.anio AS VARCHAR(4)) + '-')) AS INT));
