/* =====================================================================
   DMC Portal Clientes · revierte la migración 007 — sesiones y contadores
   Borra portal.sp_siguiente_folio, portal.cliente_contador y portal.sesion y
   quita la fila de versión 7.

   SEGURIDAD: si las tablas tienen filas, el script SE DETIENE (respáldalas o
   pon @forzar = 1). Ojo: borrar cliente_contador reinicia los folios de todos
   los clientes. Revierte antes las migraciones posteriores (008 en adelante).

   Va en una transacción. Es idempotente.
   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/migracion-007-revertir.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

USE DMC_Core;
GO

DECLARE @forzar bit = 0;   -- ← 1 = borrar aunque haya filas (irreversible)

BEGIN TRY
BEGIN TRAN;

IF EXISTS (SELECT 1 FROM portal.schema_version WHERE version > 7)
    THROW 50075, 'Hay migraciones posteriores a la 007 aplicadas: revierte primero esas.', 1;

IF @forzar = 0
BEGIN
    DECLARE @filas bigint = 0;
    IF OBJECT_ID('portal.sesion', 'U') IS NOT NULL            SELECT @filas += COUNT_BIG(*) FROM portal.sesion;
    IF OBJECT_ID('portal.cliente_contador', 'U') IS NOT NULL  SELECT @filas += COUNT_BIG(*) FROM portal.cliente_contador;
    IF @filas > 0
        THROW 50076, 'Las tablas de la 007 tienen filas: respáldalas o pon @forzar = 1 para borrarlas.', 1;
END;

DROP PROCEDURE IF EXISTS portal.sp_siguiente_folio;
DROP TABLE IF EXISTS portal.cliente_contador;
DROP TABLE IF EXISTS portal.sesion;

DELETE FROM portal.schema_version WHERE version = 7;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 007 revertida.';
GO
