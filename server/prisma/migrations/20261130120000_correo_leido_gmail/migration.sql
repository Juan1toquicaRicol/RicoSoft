BEGIN TRY
    BEGIN TRAN;

    -- NULL = correo ingerido antes de esta migración (estado de lectura desconocido).
    ALTER TABLE [dbo].[ImportacionCorreo] ADD [leidoEnGmail] BIT NULL;

    COMMIT TRAN;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
