BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[LoteImportacion] ADD [siesaImportDoctoRowId] INT NULL;

-- Un documento IMP de Siesa solo puede estar vinculado a un embarque por tenant.
-- Índice único FILTRADO (Prisma no lo modela): los lotes sin vínculo no se restringen.
-- EXEC: el índice referencia la columna recién creada y el lote se compila antes de crearla (error 207).
EXEC('CREATE UNIQUE NONCLUSTERED INDEX [LoteImportacion_tenant_siesaImportDocto_uq]
  ON [dbo].[LoteImportacion]([tenantId], [siesaImportDoctoRowId])
  WHERE [siesaImportDoctoRowId] IS NOT NULL');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
