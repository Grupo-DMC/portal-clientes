/* =====================================================================
   DMC Portal Clientes · revierte la migración 010 — backfill
   - Borra el trigger y la columna cliente_id de seguridad.usuario_cliente_foto
     (con su llave foránea e índice). Las fotos NO se pierden.
   - Borra de portal.cuenta SOLO las filas que creó la 010
     (creada_por = 'Migración 010'). Las cuentas que alguien creó o editó
     después desde el portal no se tocan.
   - Quita la fila de versión 10.

   Revierte antes las migraciones posteriores (011 en adelante).
   Va en una transacción. Es idempotente.
   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/migracion-010-revertir.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

USE DMC_Core;
GO

BEGIN TRY
BEGIN TRAN;

IF EXISTS (SELECT 1 FROM portal.schema_version WHERE version > 10)
    THROW 50105, 'Hay migraciones posteriores a la 010 aplicadas: revierte primero esas.', 1;

DROP TRIGGER IF EXISTS seguridad.tg_usuario_cliente_foto_cliente;

IF COL_LENGTH('seguridad.usuario_cliente_foto', 'cliente_id') IS NOT NULL
BEGIN
    IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_usuario_cliente_foto_cliente' AND object_id = OBJECT_ID('seguridad.usuario_cliente_foto'))
        EXEC (N'DROP INDEX ix_usuario_cliente_foto_cliente ON seguridad.usuario_cliente_foto');
    IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_usuario_cliente_foto_cliente')
        EXEC (N'ALTER TABLE seguridad.usuario_cliente_foto DROP CONSTRAINT fk_usuario_cliente_foto_cliente');
    EXEC (N'ALTER TABLE seguridad.usuario_cliente_foto DROP COLUMN cliente_id');
END;

IF OBJECT_ID('portal.cuenta', 'U') IS NOT NULL
    DELETE FROM portal.cuenta WHERE creada_por = N'Migración 010';

DELETE FROM portal.schema_version WHERE version = 10;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 010 revertida.';
GO
