-- AlterTable
ALTER TABLE [dbo].[OrdenCompraIntlDocumento] ADD [hashSha256] CHAR(64) NULL,
[origen] VARCHAR(20) NULL,
[origenMensajeId] VARCHAR(500) NULL,
[origenRemitente] VARCHAR(320) NULL,
[origenAsunto] VARCHAR(500) NULL,
[origenFecha] DATETIME2 NULL,
[datosExtraidos] NVARCHAR(max) NULL;

-- Un mismo archivo (mismo contenido) no se adjunta dos veces a la misma orden.
-- Índice único FILTRADO: los documentos subidos a mano (sin hash) no participan.
-- Se crea con EXEC porque las columnas nuevas no existen aún al compilar este lote.
EXEC('CREATE UNIQUE NONCLUSTERED INDEX [OrdenCompraIntlDocumento_ordenCompraId_hashSha256_key] ON [dbo].[OrdenCompraIntlDocumento]([ordenCompraId], [hashSha256]) WHERE [hashSha256] IS NOT NULL');
