BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[InboxItemUsuario] (
    [id] UNIQUEIDENTIFIER NOT NULL CONSTRAINT [InboxItemUsuario_id_df] DEFAULT NEWID(),
    [tenantId] UNIQUEIDENTIFIER NOT NULL,
    [usuarioId] UNIQUEIDENTIFIER NOT NULL,
    [itemId] UNIQUEIDENTIFIER NOT NULL,
    [leido] BIT NOT NULL CONSTRAINT [InboxItemUsuario_leido_df] DEFAULT 0,
    [archivado] BIT NOT NULL CONSTRAINT [InboxItemUsuario_archivado_df] DEFAULT 0,
    [eliminado] BIT NOT NULL CONSTRAINT [InboxItemUsuario_eliminado_df] DEFAULT 0,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [InboxItemUsuario_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [InboxItemUsuario_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [InboxItemUsuario_usuarioId_itemId_key] UNIQUE NONCLUSTERED ([usuarioId],[itemId])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InboxItemUsuario_tenantId_usuarioId_idx] ON [dbo].[InboxItemUsuario]([tenantId], [usuarioId]);

-- AddForeignKey
ALTER TABLE [dbo].[InboxItemUsuario] ADD CONSTRAINT [InboxItemUsuario_tenantId_fkey] FOREIGN KEY ([tenantId]) REFERENCES [dbo].[Tenant]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InboxItemUsuario] ADD CONSTRAINT [InboxItemUsuario_usuarioId_fkey] FOREIGN KEY ([usuarioId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InboxItemUsuario] ADD CONSTRAINT [InboxItemUsuario_itemId_fkey] FOREIGN KEY ([itemId]) REFERENCES [dbo].[InboxItem]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
