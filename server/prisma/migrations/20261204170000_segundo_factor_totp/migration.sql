-- Segundo factor de autenticación (TOTP), opcional por usuario.
-- 100% aditiva: tres columnas nullable nuevas en [dbo].[User]. Las cuentas existentes quedan
-- con NULL en las tres: no se les exige segundo factor hasta que lo activen.
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[User] ADD [totpActivadoAt] DATETIME2,
[totpSecretoCifrado] VARCHAR(255),
[totpUltimoPaso] INT;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
