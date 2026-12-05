-- Completa el backfill de comercial.proformas.aceptar (migración histórica
-- 20260924200000, que solo cubrió Rol.permisos).
--
-- POST /proformas/:id/aceptar exige comercial.proformas.aceptar. Los permisos
-- efectivos de un usuario son rol + PermisoUsuario (calcularPermisosEfectivos):
-- quien recibió proformas.gestionar (o su alias legado proformas.manipular) como
-- permiso DIRECTO y no por rol quedó sin poder aceptar proformas (403).
--
-- Se concede el permiso nuevo, como permiso directo, a todo usuario que ya tiene
-- concedido proformas.gestionar / proformas.manipular de forma directa.
--
-- Reglas de seguridad de esta migración:
--  - Solo AGREGA filas: no modifica ni borra ninguna existente.
--  - Idempotente: no inserta si el usuario YA tiene CUALQUIER fila para
--    comercial.proformas.aceptar. Así respeta una REVOCACIÓN explícita
--    (concedido = 0) hecha antes por un administrador.
--  - Solo parte de concesiones (concedido = 1): una revocación de
--    proformas.gestionar no genera ningún permiso nuevo.
--  - No toca roles (la migración 20260924200000 ya lo hizo; los roles creados
--    después deben recibir el permiso de forma explícita desde Configuración >
--    Roles) ni membresías (no tienen permisos directos).

BEGIN TRY

BEGIN TRAN;

INSERT INTO [dbo].[PermisoUsuario] ([id], [userId], [permisoId], [concedido])
SELECT NEWID(), origen.[userId], N'comercial.proformas.aceptar', 1
FROM (
    SELECT DISTINCT [userId]
    FROM [dbo].[PermisoUsuario]
    WHERE [concedido] = 1
      AND [permisoId] IN (N'proformas.gestionar', N'proformas.manipular')
) AS origen
WHERE NOT EXISTS (
    SELECT 1
    FROM [dbo].[PermisoUsuario] AS existente
    WHERE existente.[userId] = origen.[userId]
      AND existente.[permisoId] = N'comercial.proformas.aceptar'
);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
