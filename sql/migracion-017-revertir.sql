/* =====================================================================
   DMC Portal Clientes · revierte la migración 017 — despachos
   Quita los predicados RLS, borra portal.sp_folio_guia, la secuencia y las
   tablas portal.despacho_evento, despacho_item y despacho, y quita la fila de
   versión 17.

   SEGURIDAD: si tienen filas, el script SE DETIENE (respáldalas o pon
   @forzar = 1). Revierte antes las migraciones posteriores (018 en adelante).

   Va en una transacción. Es idempotente.
   Uso:  sqlcmd -S servidor -d DMC_Core -f 65001 -i sql/migracion-017-revertir.sql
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

IF EXISTS (SELECT 1 FROM portal.schema_version WHERE version > 17)
    THROW 50175, 'Hay migraciones posteriores a la 017 aplicadas: revierte primero esas.', 1;

IF @forzar = 0
BEGIN
    DECLARE @filas bigint = 0;
    IF OBJECT_ID('portal.despacho', 'U') IS NOT NULL        SELECT @filas += COUNT_BIG(*) FROM portal.despacho;
    IF OBJECT_ID('portal.despacho_item', 'U') IS NOT NULL   SELECT @filas += COUNT_BIG(*) FROM portal.despacho_item;
    IF OBJECT_ID('portal.despacho_evento', 'U') IS NOT NULL SELECT @filas += COUNT_BIG(*) FROM portal.despacho_evento;
    IF @filas > 0
        THROW 50176, 'Las tablas de la 017 tienen filas: respáldalas o pon @forzar = 1 para borrarlas.', 1;
END;

IF EXISTS (SELECT 1 FROM sys.security_predicates pr
             JOIN sys.security_policies sp ON sp.object_id = pr.object_id
            WHERE sp.name = 'politica_cliente_portal' AND sp.schema_id = SCHEMA_ID('portal')
              AND pr.target_object_id = OBJECT_ID('portal.despacho'))
    EXEC (N'ALTER SECURITY POLICY portal.politica_cliente_portal
        DROP FILTER PREDICATE ON portal.despacho,
        DROP BLOCK  PREDICATE ON portal.despacho AFTER INSERT,
        DROP BLOCK  PREDICATE ON portal.despacho AFTER UPDATE,
        DROP FILTER PREDICATE ON portal.despacho_item,
        DROP BLOCK  PREDICATE ON portal.despacho_item AFTER INSERT,
        DROP FILTER PREDICATE ON portal.despacho_evento,
        DROP BLOCK  PREDICATE ON portal.despacho_evento AFTER INSERT');

DROP PROCEDURE IF EXISTS portal.sp_folio_guia;
DROP SEQUENCE IF EXISTS portal.seq_guia;

DROP TABLE IF EXISTS portal.despacho_evento;
DROP TABLE IF EXISTS portal.despacho_item;
DROP TABLE IF EXISTS portal.despacho;

DELETE FROM portal.schema_version WHERE version = 17;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 017 revertida.';
GO
