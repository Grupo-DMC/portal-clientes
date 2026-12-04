/* =====================================================================
   DMC Portal Clientes · revierte la migración 016 — cotizaciones
   Quita los predicados RLS, borra portal.v_cotizacion, sp_folio_cotizacion,
   las secuencias y las tablas portal.cotizacion_evento, cotizacion_item,
   cotizacion y producto, y quita la fila de versión 16.

   SEGURIDAD: si tienen filas, el script SE DETIENE (respáldalas o pon
   @forzar = 1). Revierte antes las migraciones posteriores (017 en adelante).

   Va en una transacción. Es idempotente.
   Uso:  sqlcmd -S servidor -d DMC_Core -f 65001 -i sql/migracion-016-revertir.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

USE DMC_Core;
GO

DECLARE @forzar bit = 0;   -- ← 1 = borrar aunque haya filas (irreversible)

BEGIN TRY
BEGIN TRAN;

IF EXISTS (SELECT 1 FROM portal.schema_version WHERE version > 16)
    THROW 50165, 'Hay migraciones posteriores a la 016 aplicadas: revierte primero esas.', 1;

IF @forzar = 0
BEGIN
    DECLARE @filas bigint = 0;
    IF OBJECT_ID('portal.cotizacion', 'U') IS NOT NULL        SELECT @filas += COUNT_BIG(*) FROM portal.cotizacion;
    IF OBJECT_ID('portal.cotizacion_item', 'U') IS NOT NULL   SELECT @filas += COUNT_BIG(*) FROM portal.cotizacion_item;
    IF OBJECT_ID('portal.cotizacion_evento', 'U') IS NOT NULL SELECT @filas += COUNT_BIG(*) FROM portal.cotizacion_evento;
    IF OBJECT_ID('portal.producto', 'U') IS NOT NULL          SELECT @filas += COUNT_BIG(*) FROM portal.producto;
    IF @filas > 0
        THROW 50166, 'Las tablas de la 016 tienen filas: respáldalas o pon @forzar = 1 para borrarlas.', 1;
END;

-- Los predicados se quitan antes que las tablas.
IF EXISTS (SELECT 1 FROM sys.security_predicates pr
             JOIN sys.security_policies sp ON sp.object_id = pr.object_id
            WHERE sp.name = 'politica_cliente_portal' AND sp.schema_id = SCHEMA_ID('portal')
              AND pr.target_object_id = OBJECT_ID('portal.cotizacion'))
    EXEC (N'ALTER SECURITY POLICY portal.politica_cliente_portal
        DROP FILTER PREDICATE ON portal.cotizacion,
        DROP BLOCK  PREDICATE ON portal.cotizacion AFTER INSERT,
        DROP BLOCK  PREDICATE ON portal.cotizacion AFTER UPDATE,
        DROP FILTER PREDICATE ON portal.cotizacion_item,
        DROP BLOCK  PREDICATE ON portal.cotizacion_item AFTER INSERT,
        DROP FILTER PREDICATE ON portal.cotizacion_evento,
        DROP BLOCK  PREDICATE ON portal.cotizacion_evento AFTER INSERT');

DROP VIEW IF EXISTS portal.v_cotizacion;
DROP PROCEDURE IF EXISTS portal.sp_folio_cotizacion;
DROP SEQUENCE IF EXISTS portal.seq_cotizacion;
DROP SEQUENCE IF EXISTS portal.seq_solicitud;

DROP TABLE IF EXISTS portal.cotizacion_evento;
DROP TABLE IF EXISTS portal.cotizacion_item;
DROP TABLE IF EXISTS portal.cotizacion;
DROP TABLE IF EXISTS portal.producto;

DELETE FROM portal.schema_version WHERE version = 16;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 016 revertida.';
GO
