-- Conciliación bancaria de cartera, Fase 2: copia de trabajo de la cartera de clientes.
-- Solo CREA tablas nuevas (no altera ni borra nada existente). RicoSoft nunca escribe en Siesa.

BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[CarteraConciliacionFactura] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [tenantId] UNIQUEIDENTIFIER NOT NULL,
    [siesaRowId] INT NOT NULL,
    [terceroRowId] INT NOT NULL,
    [terceroNit] VARCHAR(25),
    [terceroNombre] VARCHAR(100),
    [tipoDocto] VARCHAR(10),
    [prefijo] VARCHAR(20),
    [consecutivo] INT,
    [nroCuota] INT,
    [fechaDocumento] DATETIME2,
    [fechaVencimiento] DATETIME2 NOT NULL,
    [monedaDocumento] VARCHAR(3) NOT NULL CONSTRAINT [CarteraConciliacionFactura_monedaDocumento_df] DEFAULT 'COP',
    [saldoSiesa] DECIMAL(18,2) NOT NULL,
    [estadoSiesa] VARCHAR(20) NOT NULL CONSTRAINT [CarteraConciliacionFactura_estadoSiesa_df] DEFAULT 'ABIERTA',
    [canceladaEnSiesa] DATETIME2,
    [sincronizadoEn] DATETIME2 NOT NULL CONSTRAINT [CarteraConciliacionFactura_sincronizadoEn_df] DEFAULT CURRENT_TIMESTAMP,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CarteraConciliacionFactura_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [CarteraConciliacionFactura_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [CarteraConciliacionFactura_tenantId_siesaRowId_key] UNIQUE NONCLUSTERED ([tenantId],[siesaRowId])
);

-- CreateTable
CREATE TABLE [dbo].[CarteraConciliacionTerceroExcluido] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [tenantId] UNIQUEIDENTIFIER NOT NULL,
    [terceroRowId] INT NOT NULL,
    [terceroNit] VARCHAR(25),
    [terceroNombre] VARCHAR(100),
    [motivo] VARCHAR(255) NOT NULL,
    [creadoPorId] UNIQUEIDENTIFIER,
    [creadoPorNombre] VARCHAR(255),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CarteraConciliacionTerceroExcluido_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [CarteraConciliacionTerceroExcluido_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [CarteraConciliacionTerceroExcluido_tenantId_terceroRowId_key] UNIQUE NONCLUSTERED ([tenantId],[terceroRowId])
);

-- CreateTable
CREATE TABLE [dbo].[CarteraConciliacionSincronizacion] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [tenantId] UNIQUEIDENTIFIER NOT NULL,
    [estado] VARCHAR(10) NOT NULL CONSTRAINT [CarteraConciliacionSincronizacion_estado_df] DEFAULT 'EN_CURSO',
    [ejecutadoPorId] UNIQUEIDENTIFIER,
    [ejecutadoPorNombre] VARCHAR(255),
    [iniciadaEn] DATETIME2 NOT NULL CONSTRAINT [CarteraConciliacionSincronizacion_iniciadaEn_df] DEFAULT CURRENT_TIMESTAMP,
    [finalizadaEn] DATETIME2,
    [filasAbiertas] INT NOT NULL CONSTRAINT [CarteraConciliacionSincronizacion_filasAbiertas_df] DEFAULT 0,
    [creadas] INT NOT NULL CONSTRAINT [CarteraConciliacionSincronizacion_creadas_df] DEFAULT 0,
    [actualizadas] INT NOT NULL CONSTRAINT [CarteraConciliacionSincronizacion_actualizadas_df] DEFAULT 0,
    [sinCambios] INT NOT NULL CONSTRAINT [CarteraConciliacionSincronizacion_sinCambios_df] DEFAULT 0,
    [canceladas] INT NOT NULL CONSTRAINT [CarteraConciliacionSincronizacion_canceladas_df] DEFAULT 0,
    [saldoCero] INT NOT NULL CONSTRAINT [CarteraConciliacionSincronizacion_saldoCero_df] DEFAULT 0,
    [fueraDelFiltro] INT NOT NULL CONSTRAINT [CarteraConciliacionSincronizacion_fueraDelFiltro_df] DEFAULT 0,
    [noEncontradas] INT NOT NULL CONSTRAINT [CarteraConciliacionSincronizacion_noEncontradas_df] DEFAULT 0,
    [saldoTotal] DECIMAL(18,2) NOT NULL CONSTRAINT [CarteraConciliacionSincronizacion_saldoTotal_df] DEFAULT 0,
    [error] VARCHAR(500),
    CONSTRAINT [CarteraConciliacionSincronizacion_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CarteraConciliacionFactura_tenantId_estadoSiesa_idx] ON [dbo].[CarteraConciliacionFactura]([tenantId], [estadoSiesa]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CarteraConciliacionFactura_tenantId_terceroRowId_idx] ON [dbo].[CarteraConciliacionFactura]([tenantId], [terceroRowId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CarteraConciliacionTerceroExcluido_tenantId_idx] ON [dbo].[CarteraConciliacionTerceroExcluido]([tenantId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CarteraConciliacionSincronizacion_tenantId_iniciadaEn_idx] ON [dbo].[CarteraConciliacionSincronizacion]([tenantId], [iniciadaEn]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CarteraConciliacionSincronizacion_tenantId_estado_idx] ON [dbo].[CarteraConciliacionSincronizacion]([tenantId], [estado]);

-- AddForeignKey
ALTER TABLE [dbo].[CarteraConciliacionFactura] ADD CONSTRAINT [CarteraConciliacionFactura_tenantId_fkey] FOREIGN KEY ([tenantId]) REFERENCES [dbo].[Tenant]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[CarteraConciliacionTerceroExcluido] ADD CONSTRAINT [CarteraConciliacionTerceroExcluido_tenantId_fkey] FOREIGN KEY ([tenantId]) REFERENCES [dbo].[Tenant]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[CarteraConciliacionSincronizacion] ADD CONSTRAINT [CarteraConciliacionSincronizacion_tenantId_fkey] FOREIGN KEY ([tenantId]) REFERENCES [dbo].[Tenant]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

