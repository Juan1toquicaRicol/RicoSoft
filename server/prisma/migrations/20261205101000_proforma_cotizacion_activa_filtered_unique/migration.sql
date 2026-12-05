-- Una cotización tiene a lo sumo UNA proforma ACTIVA (estado <> 'ANULADA').
--
-- Hasta ahora lo comprobaba solo la aplicación (findFirst dentro de la
-- transacción), que bajo READ COMMITTED no impide que dos solicitudes
-- simultáneas pasen ambas el chequeo y creen dos proformas activas para la
-- misma cotización (doble clic, dos usuarios). Estos índices lo garantizan en
-- base de datos.
--
-- Son índices únicos FILTRADOS (no @@unique): Prisma Schema Language no puede
-- expresarlos para SQL Server (mismo criterio que
-- PedidoComercial_tenantId_erpRowId_filtered_uq). Se filtra por
-- "NOT NULL" (la mayoría de proformas no tiene cotización) y por estado activo:
-- una proforma ANULADA libera la cotización para generar otra.
--
--  - Proforma(tenantId, cotizacionId): cotización INTERNA de RicoSoft.
--  - Proforma(tenantId, cotizacionIdExterno): cotización de Siesa.
--
-- NOTA: el filtro compara [estado] (VARCHAR) con una constante VARCHAR (no N'..'): SQL Server
-- rechaza índices filtrados con constantes de otro tipo o collation.
--
-- Puramente aditiva. Si ya hubiera duplicados activos falla y revierte con un
-- mensaje claro (nunca borra ni modifica datos): depurarlos antes de reintentar.

BEGIN TRY

BEGIN TRAN;

IF EXISTS (
    SELECT 1 FROM [dbo].[Proforma]
    WHERE [cotizacionId] IS NOT NULL AND [estado] <> 'ANULADA'
    GROUP BY [tenantId], [cotizacionId]
    HAVING COUNT(*) > 1
)
BEGIN
    THROW 51000, 'Existen proformas activas duplicadas por (tenantId, cotizacionId); anular las sobrantes antes de crear el índice único.', 1;
END;

IF EXISTS (
    SELECT 1 FROM [dbo].[Proforma]
    WHERE [cotizacionIdExterno] IS NOT NULL AND [estado] <> 'ANULADA'
    GROUP BY [tenantId], [cotizacionIdExterno]
    HAVING COUNT(*) > 1
)
BEGIN
    THROW 51001, 'Existen proformas activas duplicadas por (tenantId, cotizacionIdExterno); anular las sobrantes antes de crear el índice único.', 1;
END;

CREATE UNIQUE NONCLUSTERED INDEX [Proforma_tenantId_cotizacionId_activa_filtered_uq]
ON [dbo].[Proforma] ([tenantId], [cotizacionId])
WHERE [cotizacionId] IS NOT NULL AND [estado] <> 'ANULADA';

CREATE UNIQUE NONCLUSTERED INDEX [Proforma_tenantId_cotizacionIdExterno_activa_filtered_uq]
ON [dbo].[Proforma] ([tenantId], [cotizacionIdExterno])
WHERE [cotizacionIdExterno] IS NOT NULL AND [estado] <> 'ANULADA';

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
