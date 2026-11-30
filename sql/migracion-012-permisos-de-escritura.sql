/* =====================================================================
   DMC Portal Clientes · migración 012 — permisos de escritura de la app
   Microsoft SQL Server 2022 · base DMC_Core

   Para que el portal (con DATA_SOURCE=sql) cree y gestione las cuentas de la
   empresa de cada cliente y deje su auditoría, la cuenta de la app necesita
   lo mínimo que hoy no tiene. Se le otorga AL ROL sys_clientes_app (migración
   003), nunca a la cuenta suelta, y solo esto:

     seguridad.usuario_cliente   INSERT (cuenta nueva)
                                 UPDATE de activo y motivo_inactivo (suspender,
                                 reactivar, «eliminar» = baja lógica)
                                 Ya tenía UPDATE de nombre, email, clave y sesión.
     seguridad.auditoria         INSERT (entradas de la vista cliente, ingresos)

   No da DELETE en ninguna tabla ni UPDATE sobre sucursales, visitas o clientes.
   Las tablas portal.* ya recibieron sus permisos en las migraciones 005 a 009.

   ¿Seguro en producción?  Sí: solo AGREGA permisos; no toca datos ni tablas.
   Requisito: migración 011 aplicada y el rol sys_clientes_app (003).
   Es idempotente. Va en una transacción.

   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/migracion-012-permisos-de-escritura.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

USE DMC_Core;
GO

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 11)
    THROW 50012, 'Falta aplicar la migración 011 antes que esta.', 1;
IF DATABASE_PRINCIPAL_ID('sys_clientes_app') IS NULL
    THROW 50121, 'No existe el rol sys_clientes_app (migración 003).', 1;
GO

BEGIN TRY
BEGIN TRAN;

GRANT INSERT ON seguridad.usuario_cliente TO sys_clientes_app;
GRANT UPDATE (activo, motivo_inactivo) ON seguridad.usuario_cliente TO sys_clientes_app;
GRANT INSERT ON seguridad.auditoria TO sys_clientes_app;

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 12)
    INSERT INTO portal.schema_version (version, descripcion)
    VALUES (12, N'Multicliente: la app puede crear cuentas de cliente y registrar auditoría (rol sys_clientes_app)');

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 012 aplicada.';
GO
