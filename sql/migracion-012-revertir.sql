/* =====================================================================
   DMC Portal Clientes · revierte la migración 012 — permisos de escritura
   Quita al rol sys_clientes_app lo que la 012 le dio (INSERT en
   seguridad.usuario_cliente y seguridad.auditoria; UPDATE de activo y
   motivo_inactivo) y borra la fila de versión 12. No toca datos.

   Revierte antes la 013 (si la aplicaste).
   Va en una transacción. Es idempotente.
   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/migracion-012-revertir.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

USE DMC_Core;
GO

BEGIN TRY
BEGIN TRAN;

IF EXISTS (SELECT 1 FROM portal.schema_version WHERE version > 12)
    THROW 50125, 'Hay migraciones posteriores a la 012 aplicadas: revierte primero esas.', 1;

REVOKE INSERT ON seguridad.usuario_cliente FROM sys_clientes_app;
REVOKE UPDATE (activo, motivo_inactivo) ON seguridad.usuario_cliente FROM sys_clientes_app;
REVOKE INSERT ON seguridad.auditoria FROM sys_clientes_app;

DELETE FROM portal.schema_version WHERE version = 12;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 012 revertida.';
GO
