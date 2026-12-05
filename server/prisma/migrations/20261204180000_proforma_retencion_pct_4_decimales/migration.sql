-- Los porcentajes de retención de la proforma pasan de DECIMAL(5,2) a DECIMAL(7,4): las tasas de
-- Siesa (t040) pueden tener 3 decimales (p. ej. ICA 0.966 o 1.104) y con 2 se redondeaban.
-- Solo ensancha la precisión: los valores existentes se conservan idénticos.
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[Proforma] ALTER COLUMN [retencionPct] DECIMAL(7,4) NOT NULL;
ALTER TABLE [dbo].[Proforma] ALTER COLUMN [retencionIvaPct] DECIMAL(7,4) NOT NULL;
ALTER TABLE [dbo].[Proforma] ALTER COLUMN [icaPct] DECIMAL(7,4) NOT NULL;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

