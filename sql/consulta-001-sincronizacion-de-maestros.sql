/* =====================================================================
   DMC Portal Clientes · consulta 001 — cómo se sincronizan hoy los datos maestros
   Microsoft SQL Server 2022 · base DMC_Core

   SOLO LECTURA. No crea, no modifica y no borra nada: son puros SELECT
   (sobre vistas de catálogo del sistema y, si la cuenta tiene acceso, msdb).
   No es una migración: no se registra en portal.schema_version.

   Para qué: decidir cómo cortar la sincronización dmc → core de las tablas
   maestras (clientes.cliente, clientes.marca, clientes.sucursal,
   clientes.mall) y saber qué escribe hoy en tecnico.*.

   Qué muestra (cada resultado trae una columna «seccion»):
     01 Bases del servidor y si DMC_Core tiene un esquema dmc
     02 Tablas vigiladas: filas, última escritura y última lectura desde el
        último reinicio del servidor (sys.dm_db_index_usage_stats)
     03 Triggers sobre esas tablas y triggers de base de datos (con su código)
     04 Procedimientos, funciones y vistas que las nombran (con su código)
     05 Dependencias declaradas (sys.sql_expression_dependencies)
     06 Sinónimos
     07 Servidores vinculados (sin contraseñas)
     08 Replicación, CDC y Change Tracking
     09 Orígenes de datos externos
     10 Jobs del SQL Agent que tocan estas tablas o dmc.* (pasos, horarios,
        última ejecución). Si la cuenta no puede leer msdb, lo dice y sigue.
     11 Paquetes SSIS (msdb y catálogo SSISDB, si existen)

   Requisito: correrlo conectado a DMC_Core con una cuenta que pueda ver
   definiciones (VIEW DEFINITION) y, para la sección 10, leer msdb
   (rol SQLAgentReaderRole o sysadmin). No hace falta escribir en nada.

   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/consulta-001-sincronizacion-de-maestros.sql -o sincronizacion.txt -W -s "|"
         (o ábrelo en SSMS conectado a DMC_Core y exporta los resultados)
   ===================================================================== */

SET NOCOUNT ON;

IF DB_NAME() <> N'DMC_Core'
    PRINT N'AVISO: estás conectado a ' + DB_NAME() + N', no a DMC_Core. Los resultados serán de esa base.';


/* 01 · Bases del servidor y esquema dmc ------------------------------- */
SELECT '01 bases' AS seccion, d.name AS base, d.state_desc AS estado, d.is_cdc_enabled AS cdc,
       CASE WHEN d.name = DB_NAME() THEN 'esta base' ELSE '' END AS nota
  FROM sys.databases AS d
 ORDER BY d.name;

SELECT '01 esquemas' AS seccion, s.name AS esquema,
       (SELECT COUNT(*) FROM sys.tables t WHERE t.schema_id = s.schema_id) AS tablas,
       (SELECT COUNT(*) FROM sys.views v WHERE v.schema_id = s.schema_id) AS vistas
  FROM sys.schemas AS s
 WHERE s.name NOT IN (N'sys', N'INFORMATION_SCHEMA', N'guest')
   AND s.name NOT LIKE N'db[_]%'
 ORDER BY s.name;

/* 02 · Tablas vigiladas: filas y uso ---------------------------------- */
-- Las maestras y las de técnicos que lee el portal.
WITH x AS (
    SELECT esquema, tabla, grupo FROM (VALUES
        (N'clientes', N'cliente',  'maestro'), (N'clientes', N'marca', 'maestro'),
        (N'clientes', N'sucursal', 'maestro'), (N'clientes', N'mall',  'maestro'),
        (N'tecnico',  N'visita',   'tecnico'), (N'tecnico',  N'problema', 'tecnico'),
        (N'tecnico',  N'tecnico',  'tecnico')) AS v (esquema, tabla, grupo))
SELECT '02 tablas' AS seccion, x.grupo, x.esquema + N'.' + x.tabla AS tabla,
       CASE WHEN o.object_id IS NULL THEN 'NO EXISTE' ELSE 'ok' END AS existe,
       (SELECT SUM(p.rows) FROM sys.partitions p WHERE p.object_id = o.object_id AND p.index_id IN (0, 1)) AS filas,
       o.create_date AS creada, o.modify_date AS esquema_modificado
  FROM x
  LEFT JOIN sys.objects AS o ON o.object_id = OBJECT_ID(QUOTENAME(x.esquema) + N'.' + QUOTENAME(x.tabla)) AND o.type = 'U'
 ORDER BY x.grupo, x.esquema, x.tabla;

-- Última escritura y lectura desde el último reinicio. Pide VIEW SERVER STATE:
-- si la cuenta no lo tiene, lo dice y sigue.
BEGIN TRY
    EXEC (N'
    SELECT ''02 uso'' AS seccion, OBJECT_SCHEMA_NAME(u.object_id) + N''.'' + OBJECT_NAME(u.object_id) AS tabla,
           MAX(u.last_user_update) AS ultima_escritura,
           MAX(CASE WHEN u.last_user_seek > ISNULL(u.last_user_scan, ''19000101'') THEN u.last_user_seek ELSE u.last_user_scan END) AS ultima_lectura,
           SUM(u.user_updates) AS escrituras, (SELECT sqlserver_start_time FROM sys.dm_os_sys_info) AS desde_reinicio
      FROM sys.dm_db_index_usage_stats u
     WHERE u.database_id = DB_ID()
       AND u.object_id IN (OBJECT_ID(N''clientes.cliente''), OBJECT_ID(N''clientes.marca''), OBJECT_ID(N''clientes.sucursal''),
                           OBJECT_ID(N''clientes.mall''), OBJECT_ID(N''tecnico.visita''), OBJECT_ID(N''tecnico.problema''), OBJECT_ID(N''tecnico.tecnico''))
     GROUP BY u.object_id
     ORDER BY tabla;');
END TRY
BEGIN CATCH
    SELECT '02 uso' AS seccion, N'Sin permiso para ver el uso de las tablas: ' + ERROR_MESSAGE() AS nota;
END CATCH;

-- Columnas que ayudan a ver quién escribe (creado_en, actualizado_en, origen, sync…)
SELECT '02 columnas de rastro' AS seccion, OBJECT_SCHEMA_NAME(c.object_id) + N'.' + OBJECT_NAME(c.object_id) AS tabla,
       c.name AS columna, ty.name AS tipo
  FROM sys.columns AS c
  JOIN sys.types   AS ty ON ty.user_type_id = c.user_type_id
 WHERE c.object_id IN (OBJECT_ID(N'clientes.cliente'), OBJECT_ID(N'clientes.marca'), OBJECT_ID(N'clientes.sucursal'),
                       OBJECT_ID(N'clientes.mall'), OBJECT_ID(N'tecnico.visita'), OBJECT_ID(N'tecnico.problema'), OBJECT_ID(N'tecnico.tecnico'))
   AND (c.name LIKE N'%creado%' OR c.name LIKE N'%actualiz%' OR c.name LIKE N'%modific%'
        OR c.name LIKE N'%sync%' OR c.name LIKE N'%sincron%' OR c.name LIKE N'%origen%' OR c.name LIKE N'%legacy%')
 ORDER BY tabla, c.column_id;

/* 03 · Triggers -------------------------------------------------------- */
SELECT '03 triggers de tabla' AS seccion, OBJECT_SCHEMA_NAME(tr.parent_id) + N'.' + OBJECT_NAME(tr.parent_id) AS tabla,
       tr.name AS trigger_, tr.is_disabled AS deshabilitado, tr.is_instead_of_trigger AS instead_of,
       STUFF((SELECT N', ' + te.type_desc FROM sys.trigger_events te WHERE te.object_id = tr.object_id FOR XML PATH('')), 1, 2, N'') AS eventos,
       OBJECT_DEFINITION(tr.object_id) AS codigo
  FROM sys.triggers AS tr
 WHERE tr.parent_class = 1
   AND OBJECT_SCHEMA_NAME(tr.parent_id) IN (N'clientes', N'tecnico')
 ORDER BY tabla, tr.name;

SELECT '03 triggers de base' AS seccion, tr.name AS trigger_, tr.is_disabled AS deshabilitado,
       OBJECT_DEFINITION(tr.object_id) AS codigo
  FROM sys.triggers AS tr
 WHERE tr.parent_class = 0;

/* 04 · Código que nombra las tablas o el esquema dmc ------------------- */
SELECT '04 modulos' AS seccion, OBJECT_SCHEMA_NAME(m.object_id) + N'.' + OBJECT_NAME(m.object_id) AS objeto,
       o.type_desc AS tipo, o.modify_date AS modificado,
       CASE WHEN m.definition LIKE N'%clientes.cliente%' OR m.definition LIKE N'%[[]clientes].[[]cliente%' THEN 'cliente ' ELSE '' END
     + CASE WHEN m.definition LIKE N'%clientes.marca%'   OR m.definition LIKE N'%[[]clientes].[[]marca%'   THEN 'marca '   ELSE '' END
     + CASE WHEN m.definition LIKE N'%clientes.sucursal%' OR m.definition LIKE N'%[[]clientes].[[]sucursal%' THEN 'sucursal ' ELSE '' END
     + CASE WHEN m.definition LIKE N'%clientes.mall%'    OR m.definition LIKE N'%[[]clientes].[[]mall%'    THEN 'mall '    ELSE '' END
     + CASE WHEN m.definition LIKE N'%dmc.%' OR m.definition LIKE N'%[[]dmc]%' THEN 'dmc.* ' ELSE '' END
     + CASE WHEN m.definition LIKE N'%MERGE%' THEN 'MERGE ' ELSE '' END
     + CASE WHEN m.definition LIKE N'%OPENQUERY%' OR m.definition LIKE N'%OPENROWSET%' OR m.definition LIKE N'%OPENDATASOURCE%' THEN 'remoto ' ELSE '' END AS menciona,
       m.definition AS codigo
  FROM sys.sql_modules AS m
  JOIN sys.objects     AS o ON o.object_id = m.object_id
 WHERE o.type IN ('P', 'FN', 'IF', 'TF', 'V', 'TR')
   AND (   m.definition LIKE N'%clientes.%' OR m.definition LIKE N'%[[]clientes]%'
        OR m.definition LIKE N'%dmc.%'      OR m.definition LIKE N'%[[]dmc]%'
        OR m.definition LIKE N'%tecnico.visita%' OR m.definition LIKE N'%tecnico.problema%')
   AND OBJECT_SCHEMA_NAME(m.object_id) <> N'portal'   -- las vistas portal.v_* son del portal (solo leen)
 ORDER BY o.type_desc, objeto;

/* 05 · Dependencias declaradas ---------------------------------------- */
SELECT '05 dependencias' AS seccion,
       OBJECT_SCHEMA_NAME(d.referencing_id) + N'.' + OBJECT_NAME(d.referencing_id) AS quien_referencia,
       ISNULL(d.referenced_server_name + N'.', N'') + ISNULL(d.referenced_database_name + N'.', N'')
         + ISNULL(d.referenced_schema_name + N'.', N'') + d.referenced_entity_name AS referenciado,
       d.is_ambiguous AS ambiguo
  FROM sys.sql_expression_dependencies AS d
 WHERE d.referenced_schema_name IN (N'clientes', N'dmc')
    OR (d.referenced_schema_name = N'tecnico' AND d.referenced_entity_name IN (N'visita', N'problema'))
    OR d.referenced_server_name IS NOT NULL
    OR (d.referenced_database_name IS NOT NULL AND d.referenced_database_name <> DB_NAME())
 ORDER BY quien_referencia;

/* 06 · Sinónimos -------------------------------------------------------- */
SELECT '06 sinonimos' AS seccion, SCHEMA_NAME(s.schema_id) + N'.' + s.name AS sinonimo, s.base_object_name AS apunta_a
  FROM sys.synonyms AS s
 ORDER BY sinonimo;

/* 07 · Servidores vinculados (sin contraseñas) ------------------------- */
SELECT '07 servidores vinculados' AS seccion, s.name AS servidor, s.product, s.provider, s.data_source,
       s.catalog AS base_remota, s.is_rpc_out_enabled AS rpc_out, s.is_data_access_enabled AS acceso_datos, s.modify_date AS modificado
  FROM sys.servers AS s
 WHERE s.is_linked = 1
 ORDER BY s.name;

SELECT '07 logins vinculados' AS seccion, s.name AS servidor, ll.uses_self_credential AS usa_su_credencial,
       ll.remote_name AS usuario_remoto, sp.name AS login_local
  FROM sys.linked_logins AS ll
  JOIN sys.servers AS s ON s.server_id = ll.server_id
  LEFT JOIN sys.server_principals AS sp ON sp.principal_id = ll.local_principal_id
 WHERE s.is_linked = 1;

/* 08 · Replicación, CDC y Change Tracking ------------------------------ */
SELECT '08 replicacion y cdc' AS seccion, SCHEMA_NAME(t.schema_id) + N'.' + t.name AS tabla,
       t.is_replicated AS replicada, t.is_merge_published AS merge_publicada, t.is_sync_tran_subscribed AS suscrita,
       t.is_tracked_by_cdc AS cdc,
       CASE WHEN ct.object_id IS NULL THEN 0 ELSE 1 END AS change_tracking
  FROM sys.tables AS t
  LEFT JOIN sys.change_tracking_tables AS ct ON ct.object_id = t.object_id
 WHERE SCHEMA_NAME(t.schema_id) IN (N'clientes', N'tecnico', N'seguridad')
   AND (t.is_replicated = 1 OR t.is_merge_published = 1 OR t.is_sync_tran_subscribed = 1 OR t.is_tracked_by_cdc = 1 OR ct.object_id IS NOT NULL);

SELECT '08 change tracking de la base' AS seccion, DB_NAME(ctd.database_id) AS base, ctd.retention_period, ctd.retention_period_units_desc
  FROM sys.change_tracking_databases AS ctd
 WHERE ctd.database_id = DB_ID();

/* 09 · Orígenes de datos externos -------------------------------------- */
SELECT '09 origenes externos' AS seccion, e.name, e.location, e.type_desc
  FROM sys.external_data_sources AS e;

/* 10 · Jobs del SQL Agent ---------------------------------------------- */
-- En SQL dinámico y con TRY: si la cuenta no puede leer msdb, el script sigue.
BEGIN TRY
    EXEC (N'
    SELECT ''10 jobs'' AS seccion, j.name AS job, j.enabled AS habilitado, s.step_id AS paso, s.step_name AS nombre_paso,
           s.subsystem AS tipo, s.database_name AS base, j.date_modified AS modificado,
           (SELECT TOP (1) CONVERT(varchar(8), h.run_date) + '' '' + RIGHT(''000000'' + CONVERT(varchar(6), h.run_time), 6)
              FROM msdb.dbo.sysjobhistory h WHERE h.job_id = j.job_id AND h.step_id = 0 ORDER BY h.instance_id DESC) AS ultima_ejecucion,
           (SELECT TOP (1) CASE h.run_status WHEN 1 THEN ''ok'' WHEN 0 THEN ''falló'' ELSE ''otro'' END
              FROM msdb.dbo.sysjobhistory h WHERE h.job_id = j.job_id AND h.step_id = 0 ORDER BY h.instance_id DESC) AS resultado,
           STUFF((SELECT N''; '' + sc.name + N'' (freq '' + CONVERT(varchar(5), sc.freq_type) + N'', cada '' + CONVERT(varchar(5), sc.freq_interval)
                         + N'', desde '' + RIGHT(''000000'' + CONVERT(varchar(6), sc.active_start_time), 6) + N'')''
                    FROM msdb.dbo.sysjobschedules js JOIN msdb.dbo.sysschedules sc ON sc.schedule_id = js.schedule_id
                   WHERE js.job_id = j.job_id FOR XML PATH('''')), 1, 2, N'''') AS horarios,
           s.command AS comando
      FROM msdb.dbo.sysjobs j
      JOIN msdb.dbo.sysjobsteps s ON s.job_id = j.job_id
     WHERE s.command LIKE N''%clientes.%'' OR s.command LIKE N''%[[]clientes]%''
        OR s.command LIKE N''%dmc.%''      OR s.command LIKE N''%[[]dmc]%''
        OR s.command LIKE N''%tecnico.%''  OR s.command LIKE N''%DMC_Core%''
        OR s.database_name = DB_NAME() OR s.subsystem IN (N''SSIS'', N''PowerShell'', N''CmdExec'')
     ORDER BY j.name, s.step_id;');
END TRY
BEGIN CATCH
    SELECT '10 jobs' AS seccion, N'No se pudo leer msdb: ' + ERROR_MESSAGE() AS nota;
END CATCH;

/* 11 · Paquetes SSIS ---------------------------------------------------- */
BEGIN TRY
    EXEC (N'SELECT ''11 ssis msdb'' AS seccion, p.name AS paquete, p.createdate AS creado, p.description AS descripcion
              FROM msdb.dbo.sysssispackages p
             WHERE p.name NOT LIKE N''%Data Collector%'' AND p.name NOT LIKE N''%Maintenance%''
             ORDER BY p.name;');
END TRY
BEGIN CATCH
    SELECT '11 ssis msdb' AS seccion, N'No se pudo leer msdb: ' + ERROR_MESSAGE() AS nota;
END CATCH;

IF DB_ID(N'SSISDB') IS NOT NULL
BEGIN
BEGIN TRY
    EXEC (N'SELECT ''11 ssis catalogo'' AS seccion, f.name AS carpeta, pr.name AS proyecto, pk.name AS paquete, pr.last_deployed_time AS desplegado
              FROM SSISDB.catalog.packages pk
              JOIN SSISDB.catalog.projects pr ON pr.project_id = pk.project_id
              JOIN SSISDB.catalog.folders  f  ON f.folder_id = pr.folder_id
             ORDER BY f.name, pr.name, pk.name;');
END TRY
BEGIN CATCH
    SELECT '11 ssis catalogo' AS seccion, N'No se pudo leer SSISDB: ' + ERROR_MESSAGE() AS nota;
END CATCH;
END;

PRINT N'Consulta 001 terminada (solo lectura).';
