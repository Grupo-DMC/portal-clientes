/* =====================================================================
   DMC Portal Clientes · migración 009 — preparar un cliente (roles base) y datos iniciales
   Microsoft SQL Server 2022 · base DMC_Core

   Qué agrega:

     portal.sp_preparar_cliente(@cliente_id)
         Deja a UN cliente listo para funcionar: crea sus 4 roles base y sus
         permisos si no existen. Es idempotente (correrla otra vez no duplica ni
         pisa los ajustes que el cliente haya hecho a sus roles). La app la llama
         al crear un cliente nuevo, y de respaldo la primera vez que ve un cliente
         sin roles: nadie tiene que acordarse de correr nada a mano.

           r-adm    Administrador del cliente  todo   dash suc vis pdf tk cot cred usr rol
           r-zona   Jefe de zona               varias dash suc vis pdf tk cot
           r-tienda Jefe de tienda             una    suc vis pdf tk
           r-local  Cuenta de local            una    suc vis tk

     Datos iniciales: corre el procedimiento para TODOS los clientes que ya
     existen en clientes.cliente. Son filas de configuración (roles y permisos),
     no datos de ejemplo.

   Las preferencias de notificación por defecto no necesitan filas: lo que no
   está guardado usa el valor por defecto del catálogo de eventos
   (lib/notificaciones/comun.ts). Se guardan cuando la cuenta las cambia.
   La primera cuenta invitada de un cliente nuevo la crea la app (necesita el
   correo y el nombre de la persona), en la misma operación que el cliente.

   ¿Seguro en producción?  Sí: solo inserta filas en tablas nuevas (005). Demora
                            segundos aun con cientos de clientes.
   Requisito: migración 008 aplicada. Es idempotente. Va en una transacción.

   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/migracion-009-preparar-cliente-y-roles-base.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

USE DMC_Core;
GO

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 8)
    THROW 50009, 'Falta aplicar la migración 008 antes que esta.', 1;
GO

BEGIN TRY
BEGIN TRAN;

IF OBJECT_ID('portal.sp_preparar_cliente', 'P') IS NULL
    EXEC (N'CREATE PROCEDURE portal.sp_preparar_cliente @cliente_id bigint AS
    BEGIN
        SET NOCOUNT ON;
        SET XACT_ABORT ON;
        IF NOT EXISTS (SELECT 1 FROM clientes.cliente WHERE id = @cliente_id)
            THROW 50091, N''sp_preparar_cliente: el cliente no existe.'', 1;

        DECLARE @roles TABLE (codigo varchar(30), nombre nvarchar(80), descripcion nvarchar(200), alcance varchar(10));
        INSERT INTO @roles VALUES
            (''r-adm'',    N''Administrador del cliente'', N''Ve todas las tiendas y administra las cuentas de su empresa.'', ''todo''),
            (''r-zona'',   N''Jefe de zona'',              N''Ve varias tiendas de su zona: visitas, actas y tickets.'', ''varias''),
            (''r-tienda'', N''Jefe de tienda'',            N''Ve solo su tienda: visitas, actas y tickets.'', ''una''),
            (''r-local'',  N''Cuenta de local'',           N''Credencial compartida por el equipo de una tienda. Solo ve esa tienda.'', ''una'');

        INSERT INTO portal.rol (cliente_id, codigo, nombre, descripcion, alcance, es_base)
        SELECT @cliente_id, r.codigo, r.nombre, r.descripcion, r.alcance, 1
          FROM @roles r
         WHERE NOT EXISTS (SELECT 1 FROM portal.rol x WHERE x.cliente_id = @cliente_id AND x.codigo = r.codigo);

        DECLARE @permisos TABLE (codigo varchar(30), permiso varchar(10));
        INSERT INTO @permisos VALUES
            (''r-adm'',''dash''),(''r-adm'',''suc''),(''r-adm'',''vis''),(''r-adm'',''pdf''),(''r-adm'',''tk''),(''r-adm'',''cot''),(''r-adm'',''cred''),(''r-adm'',''usr''),(''r-adm'',''rol''),
            (''r-zona'',''dash''),(''r-zona'',''suc''),(''r-zona'',''vis''),(''r-zona'',''pdf''),(''r-zona'',''tk''),(''r-zona'',''cot''),
            (''r-tienda'',''suc''),(''r-tienda'',''vis''),(''r-tienda'',''pdf''),(''r-tienda'',''tk''),
            (''r-local'',''suc''),(''r-local'',''vis''),(''r-local'',''tk'');

        -- Solo a los roles recién creados: si el cliente ya ajustó los permisos de un rol, no se pisan.
        INSERT INTO portal.rol_permiso (rol_id, cliente_id, permiso)
        SELECT ro.id, @cliente_id, p.permiso
          FROM @permisos p
          JOIN portal.rol ro ON ro.cliente_id = @cliente_id AND ro.codigo = p.codigo
         WHERE NOT EXISTS (SELECT 1 FROM portal.rol_permiso rp WHERE rp.rol_id = ro.id)
           AND ro.es_base = 1;
    END');

GRANT EXECUTE ON portal.sp_preparar_cliente TO sys_clientes_app;

/* ---- Datos iniciales: todos los clientes que ya existen ------------- */
DECLARE @id bigint;
DECLARE c CURSOR LOCAL FAST_FORWARD FOR SELECT id FROM clientes.cliente ORDER BY id;
OPEN c;
FETCH NEXT FROM c INTO @id;
WHILE @@FETCH_STATUS = 0
BEGIN
    EXEC portal.sp_preparar_cliente @cliente_id = @id;
    FETCH NEXT FROM c INTO @id;
END;
CLOSE c; DEALLOCATE c;

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 9)
    INSERT INTO portal.schema_version (version, descripcion)
    VALUES (9, N'Multicliente: portal.sp_preparar_cliente y roles base de cada cliente existente');

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

/* Resultado: debe haber 4 roles por cliente. */
SELECT COUNT(*) AS clientes,
       SUM(CASE WHEN r.n = 4 THEN 1 ELSE 0 END) AS con_4_roles,
       SUM(CASE WHEN r.n IS NULL OR r.n <> 4 THEN 1 ELSE 0 END) AS incompletos
  FROM clientes.cliente c
  LEFT JOIN (SELECT cliente_id, COUNT(*) AS n FROM portal.rol WHERE es_base = 1 GROUP BY cliente_id) r ON r.cliente_id = c.id;
GO

PRINT 'Migración 009 aplicada.';
GO
