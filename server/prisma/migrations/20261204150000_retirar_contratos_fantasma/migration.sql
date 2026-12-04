-- Retira el rastro del módulo "Contratos" (auditoría de Roles/Permisos 2026-12).
--
-- El módulo ya no existe en el código: no hay ruta /contratos en el frontend ni
-- módulo contratos en el backend, y el catálogo de permisos no declara
-- contratos.*. Quedaron filas sembradas en algunos tenants:
--   * Modulo "contratos" (menú): apuntaba a /contratos y exigía contratos.ver,
--     un permiso inexistente (solo un superadmin lo veía y caía en un 404).
--   * Permiso contratos.ver/crear/editar/eliminar (esSistema) sin código que
--     los exija.
--
-- NO borra nada: solo marca activo = 0 (el mismo estado que ya tiene en Ricol),
-- así que revertir es volver a poner activo = 1. Idempotente. No toca roles ni
-- permisos directos.
BEGIN TRY

BEGIN TRAN;

UPDATE [dbo].[Modulo]
SET [activo] = 0
WHERE [clave] = N'contratos'
  AND [ruta] = N'/contratos'
  AND [activo] = 1;

UPDATE [dbo].[Permiso]
SET [activo] = 0
WHERE [esSistema] = 1
  AND [codigo] IN (N'contratos.ver', N'contratos.crear', N'contratos.editar', N'contratos.eliminar')
  AND [activo] = 1;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
