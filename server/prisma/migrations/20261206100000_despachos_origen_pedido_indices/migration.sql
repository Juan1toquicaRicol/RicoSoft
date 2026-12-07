-- Despachos Fase 1: origen (FACTURA | REMISION), enlace opcional al pedido
-- comercial e índices de consulta. Todo aditivo salvo el reemplazo del índice
-- único (tenantId, siesaDocRowId) por (tenantId, origenTipo, siesaDocRowId):
-- es un superconjunto de columnas, así que los datos existentes (todos
-- FACTURA) siguen cumpliéndolo.

BEGIN TRY

BEGIN TRAN;

ALTER TABLE [dbo].[Despacho] ADD
    [origenTipo] VARCHAR(20) NOT NULL CONSTRAINT [Despacho_origenTipo_df] DEFAULT 'FACTURA',
    [pedidoComercialId] UNIQUEIDENTIFIER NULL;

DROP INDEX [Despacho_tenantId_siesaDocRowId_key] ON [dbo].[Despacho];

CREATE UNIQUE NONCLUSTERED INDEX [Despacho_tenantId_origenTipo_siesaDocRowId_key] ON [dbo].[Despacho]([tenantId], [origenTipo], [siesaDocRowId]);

CREATE NONCLUSTERED INDEX [Despacho_tenantId_createdAt_idx] ON [dbo].[Despacho]([tenantId], [createdAt]);

CREATE NONCLUSTERED INDEX [Despacho_tenantId_fechaEntregaEstimada_idx] ON [dbo].[Despacho]([tenantId], [fechaEntregaEstimada]);

CREATE NONCLUSTERED INDEX [Despacho_pedidoComercialId_idx] ON [dbo].[Despacho]([pedidoComercialId]);

ALTER TABLE [dbo].[Despacho] ADD CONSTRAINT [Despacho_pedidoComercialId_fkey] FOREIGN KEY ([pedidoComercialId]) REFERENCES [dbo].[PedidoComercial]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

DROP INDEX [DespachoNovedad_despachoId_idx] ON [dbo].[DespachoNovedad];

CREATE NONCLUSTERED INDEX [DespachoNovedad_despachoId_estado_idx] ON [dbo].[DespachoNovedad]([despachoId], [estado]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
