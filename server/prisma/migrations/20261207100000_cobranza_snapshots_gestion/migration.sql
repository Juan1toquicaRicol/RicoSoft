BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[CarteraSnapshot] (
    [id] UNIQUEIDENTIFIER NOT NULL CONSTRAINT [CarteraSnapshot_id_df] DEFAULT NEWID(),
    [tenantId] UNIQUEIDENTIFIER NOT NULL,
    [fecha] DATE NOT NULL,
    [clienteRowId] INT NOT NULL,
    [clienteNombre] NVARCHAR(255) NOT NULL,
    [saldoTotal] DECIMAL(18,2) NOT NULL,
    [vencido] DECIMAL(18,2) NOT NULL,
    [dias0a30] DECIMAL(18,2) NOT NULL,
    [dias31a60] DECIMAL(18,2) NOT NULL,
    [dias61a90] DECIMAL(18,2) NOT NULL,
    [mas90] DECIMAL(18,2) NOT NULL,
    [documentos] INT NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CarteraSnapshot_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [CarteraSnapshot_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [CarteraSnapshot_tenantId_fecha_clienteRowId_key] UNIQUE NONCLUSTERED ([tenantId],[fecha],[clienteRowId])
);

-- CreateTable
CREATE TABLE [dbo].[CobroGestion] (
    [id] UNIQUEIDENTIFIER NOT NULL CONSTRAINT [CobroGestion_id_df] DEFAULT NEWID(),
    [tenantId] UNIQUEIDENTIFIER NOT NULL,
    [clienteRowId] INT NOT NULL,
    [clienteNombre] NVARCHAR(255) NOT NULL,
    [canal] NVARCHAR(30) NOT NULL,
    [resultado] NVARCHAR(30) NOT NULL,
    [comentario] NVARCHAR(MAX),
    [montoPrometido] DECIMAL(18,2),
    [fechaPromesa] DATE,
    [promesaEstado] NVARCHAR(20),
    [promesaResueltaEn] DATETIME2,
    [promesaResueltaPor] NVARCHAR(255),
    [proximaAccionFecha] DATE,
    [usuarioId] UNIQUEIDENTIFIER NOT NULL,
    [usuario] NVARCHAR(255) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CobroGestion_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [CobroGestion_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CarteraSnapshot_tenantId_fecha_idx] ON [dbo].[CarteraSnapshot]([tenantId], [fecha]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CarteraSnapshot_tenantId_clienteRowId_fecha_idx] ON [dbo].[CarteraSnapshot]([tenantId], [clienteRowId], [fecha]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CobroGestion_tenantId_clienteRowId_createdAt_idx] ON [dbo].[CobroGestion]([tenantId], [clienteRowId], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CobroGestion_tenantId_promesaEstado_fechaPromesa_idx] ON [dbo].[CobroGestion]([tenantId], [promesaEstado], [fechaPromesa]);

-- AddForeignKey
ALTER TABLE [dbo].[CarteraSnapshot] ADD CONSTRAINT [CarteraSnapshot_tenantId_fkey] FOREIGN KEY ([tenantId]) REFERENCES [dbo].[Tenant]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CobroGestion] ADD CONSTRAINT [CobroGestion_tenantId_fkey] FOREIGN KEY ([tenantId]) REFERENCES [dbo].[Tenant]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
