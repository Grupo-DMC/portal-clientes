/* =====================================================================
   DMC Portal Clientes · revierte la migración 011 — Row-Level Security
   Borra las dos políticas (portal.politica_cliente_portal y
   portal.politica_cliente_compartida) y las funciones predicado, y quita la
   fila de versión 11. No toca datos ni tablas: después de esto todas las
   cuentas vuelven a ver todo y el aislamiento depende solo del filtro de la app.

   Revierte antes la 013 y la 012 (si la aplicaste).
   Va en una transacción. Es idempotente.
   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/migracion-011-revertir.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

USE DMC_Core;
GO

BEGIN TRY
BEGIN TRAN;

IF EXISTS (SELECT 1 FROM portal.schema_version WHERE version > 11)
    THROW 50115, 'Hay migraciones posteriores a la 011 aplicadas: revierte primero esas.', 1;

DROP SECURITY POLICY IF EXISTS portal.politica_cliente_compartida;
DROP SECURITY POLICY IF EXISTS portal.politica_cliente_portal;

DROP FUNCTION IF EXISTS portal.fn_rls_visita_trabajo;
DROP FUNCTION IF EXISTS portal.fn_rls_visita;
DROP FUNCTION IF EXISTS portal.fn_rls_cliente_login;
DROP FUNCTION IF EXISTS portal.fn_rls_cliente;

DELETE FROM portal.schema_version WHERE version = 11;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 011 revertida: sin Row-Level Security.';
GO
