/* =====================================================================
   DMC Portal Clientes · revierte la migración 014 — tickets
   Borra las vistas portal.v_ticket y portal.v_ticket_movimiento, quita al rol
   sys_clientes_app los permisos sobre tickets.* y quita la fila de versión 14.

   No toca datos: los tickets creados desde el portal se quedan en tickets.*.
   Los permisos SUELTOS que sys_tickets le dio a dmc_app_portal no se tocan
   (no los puso la 014): con ellos la cuenta puede seguir escribiendo tickets.

   Revierte antes las migraciones posteriores (015 en adelante).
   Va en una transacción. Es idempotente.
   Uso:  sqlcmd -S servidor -d DMC_Core -f 65001 -i sql/migracion-014-revertir.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

USE DMC_Core;
GO

BEGIN TRY
BEGIN TRAN;

IF EXISTS (SELECT 1 FROM portal.schema_version WHERE version > 14)
    THROW 50145, 'Hay migraciones posteriores a la 014 aplicadas: revierte primero esas.', 1;

DROP VIEW IF EXISTS portal.v_ticket_movimiento;
DROP VIEW IF EXISTS portal.v_ticket;

IF DATABASE_PRINCIPAL_ID('sys_clientes_app') IS NOT NULL AND SCHEMA_ID('tickets') IS NOT NULL
BEGIN
    REVOKE SELECT ON SCHEMA::tickets FROM sys_clientes_app;
    IF OBJECT_ID('tickets.credencial_local', 'U') IS NOT NULL
        REVOKE SELECT ON tickets.credencial_local (secreto_cifrado) FROM sys_clientes_app;   -- quita el DENY
    IF OBJECT_ID('tickets.ticket', 'U') IS NOT NULL
        REVOKE INSERT, UPDATE ON tickets.ticket FROM sys_clientes_app;
    IF OBJECT_ID('tickets.ticket_adjunto', 'U') IS NOT NULL
        REVOKE INSERT, UPDATE ON tickets.ticket_adjunto FROM sys_clientes_app;
    IF OBJECT_ID('tickets.ticket_evento', 'U') IS NOT NULL
        REVOKE INSERT ON tickets.ticket_evento FROM sys_clientes_app;
    IF OBJECT_ID('tickets.ticket_comentario', 'U') IS NOT NULL
        REVOKE INSERT ON tickets.ticket_comentario FROM sys_clientes_app;
    IF OBJECT_ID('tickets.ticket_tipo', 'U') IS NOT NULL
        REVOKE INSERT ON tickets.ticket_tipo FROM sys_clientes_app;
    IF OBJECT_ID('tickets.sp_siguiente_folio_ticket', 'P') IS NOT NULL
        REVOKE EXECUTE ON tickets.sp_siguiente_folio_ticket FROM sys_clientes_app;
END;

DELETE FROM portal.schema_version WHERE version = 14;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 014 revertida.';
GO
