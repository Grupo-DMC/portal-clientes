/* =====================================================================
   DMC Portal Clientes · revierte la migración 005 — roles, cuentas y alcance
   Borra las tablas portal.rol, rol_permiso, cuenta, cuenta_region,
   cuenta_sucursal, cuenta_bitacora y cuenta_token (con sus triggers y los
   permisos del rol sys_clientes_app) y quita la fila de versión 5.

   SEGURIDAD: si alguna de esas tablas ya tiene filas, el script SE DETIENE para
   no perder datos. Respáldalas o, si de verdad quieres borrarlas, cambia
   @forzar a 1 más abajo. Revierte ANTES las migraciones posteriores (006 en
   adelante): dependen de estas tablas.

   Va en una transacción. Es idempotente.
   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/migracion-005-revertir.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

USE DMC_Core;
GO

DECLARE @forzar bit = 0;   -- ← 1 = borrar aunque haya filas (irreversible)

BEGIN TRY
BEGIN TRAN;

IF EXISTS (SELECT 1 FROM portal.schema_version WHERE version > 5)
    THROW 50055, 'Hay migraciones posteriores a la 005 aplicadas: revierte primero esas.', 1;

IF @forzar = 0
BEGIN
    DECLARE @filas bigint = 0;
    IF OBJECT_ID('portal.rol', 'U') IS NOT NULL            SELECT @filas += COUNT_BIG(*) FROM portal.rol;
    IF OBJECT_ID('portal.rol_permiso', 'U') IS NOT NULL    SELECT @filas += COUNT_BIG(*) FROM portal.rol_permiso;
    IF OBJECT_ID('portal.cuenta', 'U') IS NOT NULL         SELECT @filas += COUNT_BIG(*) FROM portal.cuenta;
    IF OBJECT_ID('portal.cuenta_region', 'U') IS NOT NULL  SELECT @filas += COUNT_BIG(*) FROM portal.cuenta_region;
    IF OBJECT_ID('portal.cuenta_sucursal', 'U') IS NOT NULL SELECT @filas += COUNT_BIG(*) FROM portal.cuenta_sucursal;
    IF OBJECT_ID('portal.cuenta_bitacora', 'U') IS NOT NULL SELECT @filas += COUNT_BIG(*) FROM portal.cuenta_bitacora;
    IF OBJECT_ID('portal.cuenta_token', 'U') IS NOT NULL   SELECT @filas += COUNT_BIG(*) FROM portal.cuenta_token;
    IF @filas > 0
        THROW 50056, 'Las tablas de la 005 tienen filas: respáldalas o pon @forzar = 1 para borrarlas.', 1;
END;

DROP TABLE IF EXISTS portal.cuenta_token;
DROP TABLE IF EXISTS portal.cuenta_bitacora;
DROP TABLE IF EXISTS portal.cuenta_sucursal;
DROP TABLE IF EXISTS portal.cuenta_region;
DROP TABLE IF EXISTS portal.cuenta;
DROP TABLE IF EXISTS portal.rol_permiso;
DROP TABLE IF EXISTS portal.rol;

DELETE FROM portal.schema_version WHERE version = 5;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 005 revertida.';
GO
