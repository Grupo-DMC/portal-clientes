/* =====================================================================
   DMC Portal Clientes · revierte la migración 013 — APAGA el RLS compartido
   Deja portal.politica_cliente_compartida desactivada (sigue creada) y quita la
   fila de versión 13. No toca datos. Efecto inmediato: úsalo si al activar la
   013 algo dejó de verse.

   Va en una transacción. Es idempotente.
   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/migracion-013-revertir.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

USE DMC_Core;
GO

BEGIN TRY
BEGIN TRAN;

IF EXISTS (SELECT 1 FROM sys.security_policies WHERE name = 'politica_cliente_compartida' AND schema_id = SCHEMA_ID('portal'))
    ALTER SECURITY POLICY portal.politica_cliente_compartida WITH (STATE = OFF);

DELETE FROM portal.schema_version WHERE version = 13;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 013 revertida: RLS de tablas compartidas APAGADO.';
GO
