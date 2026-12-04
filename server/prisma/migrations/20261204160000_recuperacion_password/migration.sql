-- Recuperación de contraseña ("olvidé mi contraseña"): código de un solo uso por correo.
-- 100% aditiva: una tabla nueva [dbo].[CodigoRecuperacionPassword]. No toca datos, índices
-- ni columnas existentes.
BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[CodigoRecuperacionPassword] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [userId] UNIQUEIDENTIFIER NOT NULL,
    [codigoHash] VARCHAR(64) NOT NULL,
    [expiraEn] DATETIME2 NOT NULL,
    [intentos] INT NOT NULL CONSTRAINT [CodigoRecuperacionPassword_intentos_df] DEFAULT 0,
    [usadoEn] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CodigoRecuperacionPassword_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [CodigoRecuperacionPassword_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CodigoRecuperacionPassword_userId_createdAt_idx] ON [dbo].[CodigoRecuperacionPassword]([userId], [createdAt]);

-- AddForeignKey
ALTER TABLE [dbo].[CodigoRecuperacionPassword] ADD CONSTRAINT [CodigoRecuperacionPassword_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
