/* =====================================================================
   DMC Portal Clientes · migración 011 — Row-Level Security por cliente
   Microsoft SQL Server 2022 · base DMC_Core

   Segunda barrera del aislamiento entre clientes (la primera es que la app
   filtra siempre por el cliente_id de la sesión). Aun si una consulta de la
   app olvidara el filtro, la base solo entrega las filas del cliente que la
   app declaró en la conexión.

   Cómo decide la base (portal.fn_rls_cliente), en cada fila:
     1. La fila es del cliente de la sesión:
          SESSION_CONTEXT('cliente_id') = fila.cliente_id
     2. Es el equipo DMC, ya verificado por la app:
          SESSION_CONTEXT('es_admin') = 1
     3. La conexión NO viene del portal (otros sistemas como sys_tecnicos, o
        scripts de DBA): no fija contexto y su cuenta no es miembro del rol
        sys_clientes_app. Ven todo, como hasta hoy.
   Si la cuenta del portal NO fija ningún contexto, no ve NADA (falla cerrado).
   Para el login (el cliente aún no se conoce) la app usa
   SESSION_CONTEXT('modo') = 'login', que solo abre las tablas de cuentas
   (portal.fn_rls_cliente_login).

   Qué crea:
     Funciones  portal.fn_rls_cliente, fn_rls_cliente_login, fn_rls_visita,
                fn_rls_visita_trabajo
     Política 1 portal.politica_cliente_portal  (ACTIVA): tablas nuevas de portal.*
                con filtro y bloqueo de escritura de otro cliente.
     Política 2 portal.politica_cliente_compartida  (DESACTIVADA): tablas que
                comparte con sys_tecnicos y el login (clientes.*, tecnico.visita y
                sus hijas, seguridad.usuario_cliente…). Se deja desactivada A
                PROPÓSITO: la app que no fija contexto dejaría de ver datos. Se
                activa con la migración 013, DESPUÉS de publicar la app nueva.

   Compartido entre clientes (sin RLS, a propósito): clientes.mall y todos los
   catálogos (tecnico.catalogo_*, tickets.catalogo_*), y los técnicos
   (tecnico.tecnico). Son maestros de DMC, no datos de un cliente.

   ¿Seguro en producción?  La política 1 sí (tablas sin uso). La política 2 queda
                            apagada: crearla no cambia lo que ve nadie.
   AVISO: una política enlazada a tablas impide DROP TABLE de ellas (p. ej.
          migracion/reconstruir.ps1). Ver sql/LEEME.md; para quitarla, la 011-revertir.
   Requisito: migración 010 aplicada; permiso ALTER ANY SECURITY POLICY (db_owner).
   Es idempotente. Va en una transacción.

   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/migracion-011-rls-politicas.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

USE DMC_Core;
GO

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 10)
    THROW 50011, 'Falta aplicar la migración 010 (backfill) antes que esta.', 1;
IF DATABASE_PRINCIPAL_ID('sys_clientes_app') IS NULL
    THROW 50111, 'No existe el rol sys_clientes_app (migración 003).', 1;
GO

BEGIN TRY
BEGIN TRAN;

/* ---- Funciones predicado ---------------------------------------------
   Nunca se alteran con ALTER: una política las tiene enlazadas. Para cambiarlas,
   revierte esta migración y vuelve a correrla. */
IF OBJECT_ID('portal.fn_rls_cliente', 'IF') IS NULL
    EXEC (N'CREATE FUNCTION portal.fn_rls_cliente (@cliente_id bigint)
    RETURNS TABLE WITH SCHEMABINDING AS
    RETURN SELECT 1 AS permitido
     WHERE @cliente_id = CAST(SESSION_CONTEXT(N''cliente_id'') AS bigint)
        OR CAST(SESSION_CONTEXT(N''es_admin'') AS int) = 1
        OR (SESSION_CONTEXT(N''cliente_id'') IS NULL AND SESSION_CONTEXT(N''es_admin'') IS NULL AND SESSION_CONTEXT(N''modo'') IS NULL
            AND ISNULL(IS_MEMBER(N''sys_clientes_app''), 0) = 0)');

IF OBJECT_ID('portal.fn_rls_cliente_login', 'IF') IS NULL
    EXEC (N'CREATE FUNCTION portal.fn_rls_cliente_login (@cliente_id bigint)
    RETURNS TABLE WITH SCHEMABINDING AS
    RETURN SELECT 1 AS permitido
     WHERE @cliente_id = CAST(SESSION_CONTEXT(N''cliente_id'') AS bigint)
        OR CAST(SESSION_CONTEXT(N''es_admin'') AS int) = 1
        OR CAST(SESSION_CONTEXT(N''modo'') AS varchar(10)) = ''login''
        OR (SESSION_CONTEXT(N''cliente_id'') IS NULL AND SESSION_CONTEXT(N''es_admin'') IS NULL AND SESSION_CONTEXT(N''modo'') IS NULL
            AND ISNULL(IS_MEMBER(N''sys_clientes_app''), 0) = 0)');

-- Tablas hijas de una visita (no tienen cliente_id): se aíslan por la visita.
IF OBJECT_ID('portal.fn_rls_visita', 'IF') IS NULL
    EXEC (N'CREATE FUNCTION portal.fn_rls_visita (@visita_id bigint)
    RETURNS TABLE WITH SCHEMABINDING AS
    RETURN SELECT 1 AS permitido
      FROM tecnico.visita AS v
     WHERE v.id = @visita_id
       AND EXISTS (SELECT 1 FROM portal.fn_rls_cliente(v.cliente_id))');

IF OBJECT_ID('portal.fn_rls_visita_trabajo', 'IF') IS NULL
    EXEC (N'CREATE FUNCTION portal.fn_rls_visita_trabajo (@visita_trabajo_id bigint)
    RETURNS TABLE WITH SCHEMABINDING AS
    RETURN SELECT 1 AS permitido
      FROM tecnico.visita_trabajo AS vt
      JOIN tecnico.visita AS v ON v.id = vt.visita_id
     WHERE vt.id = @visita_trabajo_id
       AND EXISTS (SELECT 1 FROM portal.fn_rls_cliente(v.cliente_id))');

-- Por si el motor evalúa el predicado con los permisos de quien consulta: las funciones no revelan datos.
GRANT SELECT ON portal.fn_rls_cliente        TO PUBLIC;
GRANT SELECT ON portal.fn_rls_cliente_login  TO PUBLIC;
GRANT SELECT ON portal.fn_rls_visita         TO PUBLIC;
GRANT SELECT ON portal.fn_rls_visita_trabajo TO PUBLIC;

/* ---- Política 1: tablas nuevas del portal (ACTIVA) -------------------- */
IF NOT EXISTS (SELECT 1 FROM sys.security_policies WHERE name = 'politica_cliente_portal' AND schema_id = SCHEMA_ID('portal'))
    EXEC (N'CREATE SECURITY POLICY portal.politica_cliente_portal
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.rol,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.rol AFTER INSERT,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.rol AFTER UPDATE,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.rol_permiso,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.rol_permiso AFTER INSERT,
        -- Filtro con modo login: las cuentas de local entran con «usuario», que está en portal.cuenta.
        ADD FILTER PREDICATE portal.fn_rls_cliente_login(cliente_id) ON portal.cuenta,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.cuenta AFTER INSERT,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.cuenta AFTER UPDATE,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.cuenta_region,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.cuenta_region AFTER INSERT,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.cuenta_sucursal,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.cuenta_sucursal AFTER INSERT,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.cuenta_bitacora,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.cuenta_bitacora AFTER INSERT,
        ADD FILTER PREDICATE portal.fn_rls_cliente_login(cliente_id) ON portal.cuenta_token,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente_login(cliente_id) ON portal.cuenta_token AFTER INSERT,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.notificacion,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.notificacion AFTER INSERT,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.notificacion_lectura,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.notificacion_lectura AFTER INSERT,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.notificacion_preferencia,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.notificacion_preferencia AFTER INSERT,
        ADD FILTER PREDICATE portal.fn_rls_cliente_login(cliente_id) ON portal.sesion,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente_login(cliente_id) ON portal.sesion AFTER INSERT,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.cliente_contador,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.cliente_contador AFTER INSERT,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.trabajo,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.trabajo AFTER INSERT,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.trabajo AFTER UPDATE,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.trabajo_evento,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.trabajo_evento AFTER INSERT
        WITH (STATE = ON)');

/* ---- Política 2: tablas compartidas con sys_tecnicos y el login (DESACTIVADA) */
IF NOT EXISTS (SELECT 1 FROM sys.security_policies WHERE name = 'politica_cliente_compartida' AND schema_id = SCHEMA_ID('portal'))
    EXEC (N'CREATE SECURITY POLICY portal.politica_cliente_compartida
        ADD FILTER PREDICATE portal.fn_rls_cliente_login(id)         ON clientes.cliente,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id)       ON clientes.sucursal,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id)       ON clientes.marca,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id)       ON clientes.cliente_logo,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id)       ON clientes.cliente_logo AFTER INSERT,
        ADD FILTER PREDICATE portal.fn_rls_cliente_login(cliente_id) ON seguridad.usuario_cliente,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id)       ON seguridad.usuario_cliente_foto,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id)       ON tecnico.visita,
        ADD FILTER PREDICATE portal.fn_rls_visita(visita_id)         ON tecnico.visita_ejecucion,
        ADD FILTER PREDICATE portal.fn_rls_visita(visita_id)         ON tecnico.visita_trabajo,
        ADD FILTER PREDICATE portal.fn_rls_visita_trabajo(visita_trabajo_id) ON tecnico.visita_trabajo_subtrabajo,
        ADD FILTER PREDICATE portal.fn_rls_visita(visita_id)         ON tecnico.visita_foto,
        ADD FILTER PREDICATE portal.fn_rls_visita(visita_id)         ON tecnico.visita_video,
        ADD FILTER PREDICATE portal.fn_rls_visita(visita_id)         ON tecnico.visita_firma,
        ADD FILTER PREDICATE portal.fn_rls_visita(visita_id)         ON tecnico.problema,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id)       ON tickets.notificacion
        WITH (STATE = OFF)');

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 11)
    INSERT INTO portal.schema_version (version, descripcion)
    VALUES (11, N'Multicliente: Row-Level Security (portal.* activa; tablas compartidas creada y APAGADA hasta la 013)');

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

SELECT name AS politica, is_enabled AS activa FROM sys.security_policies WHERE schema_id = SCHEMA_ID('portal') ORDER BY name;
GO

PRINT 'Migración 011 aplicada. La política de tablas compartidas queda APAGADA hasta la 013.';
GO
