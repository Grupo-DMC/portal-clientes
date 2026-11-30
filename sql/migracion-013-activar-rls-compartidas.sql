/* =====================================================================
   DMC Portal Clientes · migración 013 — ACTIVAR el RLS de las tablas compartidas
   Microsoft SQL Server 2022 · base DMC_Core

   Enciende portal.politica_cliente_compartida (la dejó apagada la 011): desde
   aquí la base filtra por cliente también clientes.*, tecnico.visita y sus hijas
   (acta, fotos, videos, firmas, problemas), seguridad.usuario_cliente y
   tickets.notificacion.

   CORRE ESTE SCRIPT SOLO DESPUÉS de:
     1. publicar la app nueva (la que fija cliente_id / es_admin / modo en cada
        conexión: lib/data/contexto.ts). La app VIEJA no fija nada y, con la
        política encendida, la cuenta del portal dejaría de ver filas;
     2. aplicar las migraciones 005 a 012 y correr sql/verificar.sql sin fallas.

   Qué NO cambia: sys_tecnicos y cualquier otra cuenta que no sea miembro del
   rol sys_clientes_app siguen viendo todo (no fijan contexto).

   Si algo falla al encender: ejecuta sql/migracion-013-revertir.sql (la apaga en
   un segundo, sin perder nada) y avísame.

   ¿Seguro en producción?  Sí si se cumplen los dos requisitos de arriba. No
                            bloquea tablas: cambia cómo se filtran las consultas.
                            Efecto inmediato.
   Requisito: migración 012 aplicada. Idempotente.

   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/migracion-013-activar-rls-compartidas.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

USE DMC_Core;
GO

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 12)
    THROW 50013, 'Falta aplicar la migración 012 antes que esta.', 1;
GO

BEGIN TRY
BEGIN TRAN;

ALTER SECURITY POLICY portal.politica_cliente_compartida WITH (STATE = ON);

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 13)
    INSERT INTO portal.schema_version (version, descripcion)
    VALUES (13, N'Multicliente: Row-Level Security ACTIVO en las tablas compartidas');

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

SELECT name AS politica, is_enabled AS activa FROM sys.security_policies WHERE schema_id = SCHEMA_ID('portal') ORDER BY name;
GO

PRINT 'Migración 013 aplicada: RLS activo en las tablas compartidas.';
GO
