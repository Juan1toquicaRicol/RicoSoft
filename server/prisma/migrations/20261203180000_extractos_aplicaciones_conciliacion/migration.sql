-- Conciliación bancaria de cartera, Fases 3 y 4: extractos en PDF, movimientos y aplicaciones.
-- Solo CREA tablas nuevas (no altera ni borra nada existente). RicoSoft nunca escribe en Siesa.

BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[ExtractoBancario] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [tenantId] UNIQUEIDENTIFIER NOT NULL,
    [banco] VARCHAR(60) NOT NULL,
    [cuenta] VARCHAR(40),
    [archivoNombre] VARCHAR(255) NOT NULL,
    [archivoRuta] VARCHAR(500) NOT NULL,
    [archivoTamano] INT NOT NULL,
    [hashSha256] CHAR(64) NOT NULL,
    [paginas] INT NOT NULL,
    [periodoDesde] DATETIME2,
    [periodoHasta] DATETIME2,
    [lineasNoInterpretadas] INT NOT NULL CONSTRAINT [ExtractoBancario_lineasNoInterpretadas_df] DEFAULT 0,
    [cargadoPorId] UNIQUEIDENTIFIER,
    [cargadoPorNombre] VARCHAR(255),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ExtractoBancario_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ExtractoBancario_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ExtractoBancario_tenantId_hashSha256_key] UNIQUE NONCLUSTERED ([tenantId],[hashSha256])
);

-- CreateTable
CREATE TABLE [dbo].[ExtractoMovimiento] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [tenantId] UNIQUEIDENTIFIER NOT NULL,
    [extractoId] UNIQUEIDENTIFIER NOT NULL,
    [orden] INT NOT NULL,
    [paginaPdf] INT NOT NULL,
    [fecha] DATETIME2 NOT NULL,
    [descripcion] VARCHAR(500) NOT NULL,
    [valorAbs] DECIMAL(18,2) NOT NULL,
    [clasificacion] VARCHAR(20) NOT NULL,
    [clasificacionOriginal] VARCHAR(20) NOT NULL,
    [motivoClasificacion] VARCHAR(120) NOT NULL,
    [verificadoPorId] UNIQUEIDENTIFIER,
    [verificadoPorNombre] VARCHAR(255),
    [verificadoEn] DATETIME2,
    [posibleDuplicado] BIT NOT NULL CONSTRAINT [ExtractoMovimiento_posibleDuplicado_df] DEFAULT 0,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ExtractoMovimiento_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ExtractoMovimiento_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[CarteraConciliacionAplicacion] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [tenantId] UNIQUEIDENTIFIER NOT NULL,
    [movimientoId] UNIQUEIDENTIFIER NOT NULL,
    [facturaId] UNIQUEIDENTIFIER NOT NULL,
    [valorAplicado] DECIMAL(18,2) NOT NULL,
    [origen] VARCHAR(10) NOT NULL,
    [estado] VARCHAR(20) NOT NULL CONSTRAINT [CarteraConciliacionAplicacion_estado_df] DEFAULT 'LISTA_PARA_SIESA',
    [confirmadaPorId] UNIQUEIDENTIFIER,
    [confirmadaPorNombre] VARCHAR(255),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CarteraConciliacionAplicacion_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [primeraMarcaEn] DATETIME2,
    [marcadaPorId] UNIQUEIDENTIFIER,
    [marcadaPorNombre] VARCHAR(255),
    [marcadaEn] DATETIME2,
    [saldoSiesaAlMarcar] DECIMAL(18,2),
    [reflejoVerificadoPorId] UNIQUEIDENTIFIER,
    [reflejoVerificadoPorNombre] VARCHAR(255),
    [reflejoVerificadoEn] DATETIME2,
    [notaReflejo] VARCHAR(500),
    [anuladaPorId] UNIQUEIDENTIFIER,
    [anuladaPorNombre] VARCHAR(255),
    [anuladaEn] DATETIME2,
    [motivoAnulacion] VARCHAR(255),
    CONSTRAINT [CarteraConciliacionAplicacion_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ExtractoBancario_tenantId_createdAt_idx] ON [dbo].[ExtractoBancario]([tenantId], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ExtractoMovimiento_tenantId_extractoId_idx] ON [dbo].[ExtractoMovimiento]([tenantId], [extractoId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ExtractoMovimiento_tenantId_clasificacion_idx] ON [dbo].[ExtractoMovimiento]([tenantId], [clasificacion]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CarteraConciliacionAplicacion_tenantId_movimientoId_idx] ON [dbo].[CarteraConciliacionAplicacion]([tenantId], [movimientoId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CarteraConciliacionAplicacion_tenantId_facturaId_estado_idx] ON [dbo].[CarteraConciliacionAplicacion]([tenantId], [facturaId], [estado]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CarteraConciliacionAplicacion_tenantId_estado_idx] ON [dbo].[CarteraConciliacionAplicacion]([tenantId], [estado]);

-- AddForeignKey
ALTER TABLE [dbo].[ExtractoBancario] ADD CONSTRAINT [ExtractoBancario_tenantId_fkey] FOREIGN KEY ([tenantId]) REFERENCES [dbo].[Tenant]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[ExtractoMovimiento] ADD CONSTRAINT [ExtractoMovimiento_tenantId_fkey] FOREIGN KEY ([tenantId]) REFERENCES [dbo].[Tenant]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[ExtractoMovimiento] ADD CONSTRAINT [ExtractoMovimiento_extractoId_fkey] FOREIGN KEY ([extractoId]) REFERENCES [dbo].[ExtractoBancario]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CarteraConciliacionAplicacion] ADD CONSTRAINT [CarteraConciliacionAplicacion_tenantId_fkey] FOREIGN KEY ([tenantId]) REFERENCES [dbo].[Tenant]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[CarteraConciliacionAplicacion] ADD CONSTRAINT [CarteraConciliacionAplicacion_movimientoId_fkey] FOREIGN KEY ([movimientoId]) REFERENCES [dbo].[ExtractoMovimiento]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CarteraConciliacionAplicacion] ADD CONSTRAINT [CarteraConciliacionAplicacion_facturaId_fkey] FOREIGN KEY ([facturaId]) REFERENCES [dbo].[CarteraConciliacionFactura]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

