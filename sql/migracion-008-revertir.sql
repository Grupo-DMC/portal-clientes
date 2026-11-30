/* =====================================================================
   DMC Portal Clientes · revierte la migración 008 — trabajos planificados
   Borra portal.trabajo_evento y portal.trabajo y quita la fila de versión 8.

   SEGURIDAD: si tienen filas, el script SE DETIENE (respáldalas o pon
   @forzar = 1). Revierte antes las migraciones posteriores (009 en adelante).

   Va en una transacción. Es idempotente.
   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/migracion-008-revertir.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

USE DMC_Core;
GO

DECLARE @forzar bit = 0;   -- ← 1 = borrar aunque haya filas (irreversible)

BEGIN TRY
BEGIN TRAN;

IF EXISTS (SELECT 1 FROM portal.schema_version WHERE version > 8)
    THROW 50085, 'Hay migraciones posteriores a la 008 aplicadas: revierte primero esas.', 1;

IF @forzar = 0
BEGIN
    DECLARE @filas bigint = 0;
    IF OBJECT_ID('portal.trabajo', 'U') IS NOT NULL         SELECT @filas += COUNT_BIG(*) FROM portal.trabajo;
    IF OBJECT_ID('portal.trabajo_evento', 'U') IS NOT NULL  SELECT @filas += COUNT_BIG(*) FROM portal.trabajo_evento;
    IF @filas > 0
        THROW 50086, 'Las tablas de la 008 tienen filas: respáldalas o pon @forzar = 1 para borrarlas.', 1;
END;

DROP TABLE IF EXISTS portal.trabajo_evento;
DROP TABLE IF EXISTS portal.trabajo;

DELETE FROM portal.schema_version WHERE version = 8;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 008 revertida.';
GO
