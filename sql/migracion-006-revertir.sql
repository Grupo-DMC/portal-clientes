/* =====================================================================
   DMC Portal Clientes · revierte la migración 006 — notificaciones
   Borra portal.notificacion_lectura, notificacion_preferencia y notificacion
   y quita la fila de versión 6.

   SEGURIDAD: si tienen filas, el script SE DETIENE (respáldalas o pon
   @forzar = 1). Revierte antes las migraciones posteriores (007 en adelante).

   Va en una transacción. Es idempotente.
   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/migracion-006-revertir.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

USE DMC_Core;
GO

DECLARE @forzar bit = 0;   -- ← 1 = borrar aunque haya filas (irreversible)

BEGIN TRY
BEGIN TRAN;

IF EXISTS (SELECT 1 FROM portal.schema_version WHERE version > 6)
    THROW 50065, 'Hay migraciones posteriores a la 006 aplicadas: revierte primero esas.', 1;

IF @forzar = 0
BEGIN
    DECLARE @filas bigint = 0;
    IF OBJECT_ID('portal.notificacion', 'U') IS NOT NULL             SELECT @filas += COUNT_BIG(*) FROM portal.notificacion;
    IF OBJECT_ID('portal.notificacion_lectura', 'U') IS NOT NULL     SELECT @filas += COUNT_BIG(*) FROM portal.notificacion_lectura;
    IF OBJECT_ID('portal.notificacion_preferencia', 'U') IS NOT NULL SELECT @filas += COUNT_BIG(*) FROM portal.notificacion_preferencia;
    IF @filas > 0
        THROW 50066, 'Las tablas de la 006 tienen filas: respáldalas o pon @forzar = 1 para borrarlas.', 1;
END;

DROP TABLE IF EXISTS portal.notificacion_lectura;
DROP TABLE IF EXISTS portal.notificacion_preferencia;
DROP TABLE IF EXISTS portal.notificacion;

DELETE FROM portal.schema_version WHERE version = 6;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 006 revertida.';
GO
