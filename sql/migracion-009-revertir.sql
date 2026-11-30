/* =====================================================================
   DMC Portal Clientes · revierte la migración 009 — roles base
   Borra portal.sp_preparar_cliente y los roles base (y sus permisos) que la 009
   creó, y quita la fila de versión 9. No toca roles propios de un cliente.

   SEGURIDAD: si alguna cuenta usa un rol base (portal.cuenta.rol_id), el script
   SE DETIENE: reasigna o borra esas cuentas primero. Si ya hay roles ajustados
   por los clientes, igual se borran los base: respáldalos antes si te importan.

   Va en una transacción. Es idempotente.
   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/migracion-009-revertir.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

USE DMC_Core;
GO

BEGIN TRY
BEGIN TRAN;

IF EXISTS (SELECT 1 FROM portal.schema_version WHERE version > 9)
    THROW 50095, 'Hay migraciones posteriores a la 009 aplicadas: revierte primero esas.', 1;

IF OBJECT_ID('portal.cuenta', 'U') IS NOT NULL
   AND EXISTS (SELECT 1 FROM portal.cuenta c JOIN portal.rol r ON r.id = c.rol_id WHERE r.es_base = 1)
    THROW 50096, 'Hay cuentas con un rol base asignado: reasígnalas o bórralas antes de revertir.', 1;

DROP PROCEDURE IF EXISTS portal.sp_preparar_cliente;

IF OBJECT_ID('portal.rol_permiso', 'U') IS NOT NULL
    DELETE rp FROM portal.rol_permiso rp JOIN portal.rol r ON r.id = rp.rol_id WHERE r.es_base = 1;
IF OBJECT_ID('portal.rol', 'U') IS NOT NULL
    DELETE FROM portal.rol WHERE es_base = 1;

DELETE FROM portal.schema_version WHERE version = 9;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 009 revertida.';
GO
