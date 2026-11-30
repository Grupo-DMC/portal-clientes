/* =====================================================================
   DMC Portal Clientes · consulta 004 — estado multicliente de DMC_Core
   Microsoft SQL Server · base DMC_Core

   SOLO LECTURA. Puros SELECT sobre catálogos del sistema y conteos
   agregados. No crea, no modifica y no borra nada. No es una migración:
   no se registra en portal.schema_version. NO trae filas de ejemplo ni
   datos personales (solo conteos).

   Para qué: decidir los scripts de multicliente (columnas cliente_id,
   índices, Row-Level Security) con datos reales y no suposiciones.

   Qué muestra (cada resultado trae una columna «seccion»):
     01 Versión del servidor y de la base (RLS exige SQL Server 2016+)
     02 Todas las tablas de usuario con su columna cliente_id (tipo, NULL),
        o «SIN cliente_id» si no la tienen
     03 Llaves foráneas que salen de cliente_id
     04 Índices cuya primera columna es cliente_id
     05 Row-Level Security que ya existe (políticas, predicados, estado)
     06 Calidad de datos: por cada tabla con cliente_id, total de filas,
        filas con cliente_id NULL, clientes distintos y filas huérfanas
        (cliente_id que no existe en clientes.cliente)
     07 Clientes: cuántos hay y cuántas sucursales, visitas y cuentas
        tiene cada uno (solo ids y conteos)
     08 Permisos de la cuenta con que corres esto (¿puede crear políticas
        o alterar tablas?)
     09 Código de las vistas portal.v_* y de las funciones/políticas RLS
     10 Versión del esquema del portal (portal.schema_version)

   Requisito: correrlo conectado a DMC_Core con la cuenta que uses para
   consultar (con VIEW DEFINITION se ve el código de la sección 09).

   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/consulta-004-multicliente.sql -o multicliente.resultado.txt -W -s "|"
         (el .resultado.txt está en .gitignore: no se sube al repo)
   ===================================================================== */

SET NOCOUNT ON;

IF DB_NAME() <> N'DMC_Core'
    PRINT N'AVISO: estás conectado a ' + DB_NAME() + N', no a DMC_Core. Los resultados serán de esa base.';

/* 01 · Servidor ---------------------------------------------------------- */
SELECT '01 servidor' AS seccion,
       CONVERT(varchar(20), SERVERPROPERTY('ProductVersion')) AS version,
       CONVERT(varchar(60), SERVERPROPERTY('Edition')) AS edicion,
       DB_NAME() AS base,
       (SELECT compatibility_level FROM sys.databases WHERE name = DB_NAME()) AS nivel_compatibilidad;

/* 02 · Tablas y su cliente_id -------------------------------------------- */
SELECT '02 tablas' AS seccion, s.name AS esquema, t.name AS tabla,
       (SELECT SUM(p.rows) FROM sys.partitions p WHERE p.object_id = t.object_id AND p.index_id IN (0, 1)) AS filas,
       CASE WHEN c.column_id IS NULL THEN 'SIN cliente_id' ELSE 'tiene' END AS cliente_id,
       ty.name AS tipo,
       CASE WHEN c.column_id IS NULL THEN NULL WHEN c.is_nullable = 1 THEN 'NULL' ELSE 'NOT NULL' END AS nulos
  FROM sys.tables  AS t
  JOIN sys.schemas AS s ON s.schema_id = t.schema_id
  LEFT JOIN sys.columns AS c  ON c.object_id = t.object_id AND c.name = N'cliente_id'
  LEFT JOIN sys.types   AS ty ON ty.user_type_id = c.user_type_id
 WHERE s.name IN (N'clientes', N'tecnico', N'seguridad', N'portal', N'tickets', N'dmc_old')
 ORDER BY s.name, t.name;

/* 03 · Foráneas de cliente_id -------------------------------------------- */
SELECT '03 foraneas' AS seccion,
       OBJECT_SCHEMA_NAME(fk.parent_object_id) + N'.' + OBJECT_NAME(fk.parent_object_id) AS tabla,
       fk.name AS restriccion,
       OBJECT_SCHEMA_NAME(fk.referenced_object_id) + N'.' + OBJECT_NAME(fk.referenced_object_id) AS apunta_a,
       fk.delete_referential_action_desc AS al_borrar, fk.is_disabled AS desactivada
  FROM sys.foreign_keys AS fk
  JOIN sys.foreign_key_columns AS fc ON fc.constraint_object_id = fk.object_id
 WHERE COL_NAME(fc.parent_object_id, fc.parent_column_id) = N'cliente_id'
 ORDER BY tabla, fk.name;

/* 04 · Índices que empiezan por cliente_id ------------------------------- */
SELECT '04 indices' AS seccion,
       OBJECT_SCHEMA_NAME(i.object_id) + N'.' + OBJECT_NAME(i.object_id) AS tabla,
       i.name AS indice, i.type_desc AS tipo, i.is_unique AS unico, i.filter_definition AS filtro
  FROM sys.indexes AS i
  JOIN sys.index_columns AS ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.key_ordinal = 1
 WHERE i.type > 0 AND OBJECTPROPERTY(i.object_id, 'IsUserTable') = 1
   AND COL_NAME(ic.object_id, ic.column_id) = N'cliente_id'
 ORDER BY tabla, i.name;

/* 05 · Row-Level Security existente -------------------------------------- */
SELECT '05 politicas' AS seccion, SCHEMA_NAME(sp.schema_id) + N'.' + sp.name AS politica,
       sp.is_enabled AS activa, sp.is_schema_bound AS enlazada
  FROM sys.security_policies AS sp;

SELECT '05 predicados' AS seccion, SCHEMA_NAME(sp.schema_id) + N'.' + sp.name AS politica,
       pr.predicate_type_desc AS tipo,
       OBJECT_SCHEMA_NAME(pr.target_object_id) + N'.' + OBJECT_NAME(pr.target_object_id) AS tabla,
       pr.predicate_definition AS definicion
  FROM sys.security_predicates AS pr
  JOIN sys.security_policies   AS sp ON sp.object_id = pr.object_id
 ORDER BY politica, tabla;

/* 06 · Calidad de datos de cliente_id (solo conteos) --------------------- */
IF OBJECT_ID('tempdb..#calidad') IS NOT NULL DROP TABLE #calidad;
CREATE TABLE #calidad (tabla sysname, filas bigint, con_cliente_null bigint, clientes_distintos bigint, huerfanas bigint);

DECLARE @esq sysname, @tab sysname, @q nvarchar(max);
DECLARE cur CURSOR LOCAL FAST_FORWARD READ_ONLY FOR
    SELECT s.name, t.name
      FROM sys.tables t
      JOIN sys.schemas s ON s.schema_id = t.schema_id
      JOIN sys.columns c ON c.object_id = t.object_id AND c.name = N'cliente_id'
     WHERE s.name IN (N'clientes', N'tecnico', N'seguridad', N'portal', N'tickets');
OPEN cur;
FETCH NEXT FROM cur INTO @esq, @tab;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @q = N'SELECT N''' + @esq + N'.' + @tab + N''', COUNT_BIG(*), SUM(CASE WHEN x.cliente_id IS NULL THEN 1 ELSE 0 END), '
           + N'COUNT(DISTINCT x.cliente_id), '
           + N'SUM(CASE WHEN x.cliente_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM clientes.cliente k WHERE k.id = x.cliente_id) THEN 1 ELSE 0 END) '
           + N'FROM ' + QUOTENAME(@esq) + N'.' + QUOTENAME(@tab) + N' AS x;';
    BEGIN TRY
        INSERT INTO #calidad EXEC sys.sp_executesql @q;
    END TRY
    BEGIN CATCH
        INSERT INTO #calidad (tabla) VALUES (@esq + N'.' + @tab + N' — no se pudo leer: ' + LEFT(ERROR_MESSAGE(), 120));
    END CATCH;
    FETCH NEXT FROM cur INTO @esq, @tab;
END;
CLOSE cur; DEALLOCATE cur;

SELECT '06 calidad' AS seccion, tabla, filas, con_cliente_null, clientes_distintos, huerfanas
  FROM #calidad ORDER BY tabla;
DROP TABLE #calidad;

/* 07 · Clientes y su tamaño (solo ids y conteos) ------------------------- */
SELECT '07 clientes' AS seccion, c.id AS cliente_id, c.activo,
       (SELECT COUNT(*) FROM clientes.sucursal s WHERE s.cliente_id = c.id) AS sucursales,
       (SELECT COUNT(*) FROM tecnico.visita v WHERE v.cliente_id = c.id) AS visitas,
       (SELECT COUNT(*) FROM seguridad.usuario_cliente u WHERE u.cliente_id = c.id) AS cuentas
  FROM clientes.cliente AS c
 ORDER BY c.id;

/* 08 · Permisos de quien corre esto -------------------------------------- */
SELECT '08 permisos' AS seccion, USER_NAME() AS usuario_bd, SUSER_NAME() AS login,
       IS_MEMBER('db_owner') AS es_db_owner, IS_MEMBER('db_datareader') AS es_datareader,
       IS_MEMBER('db_datawriter') AS es_datawriter, IS_MEMBER('db_securityadmin') AS es_securityadmin,
       IS_MEMBER('db_ddladmin') AS es_ddladmin;

SELECT '08 permisos_base' AS seccion, permission_name
  FROM sys.fn_my_permissions(NULL, 'DATABASE')
 WHERE permission_name IN (N'ALTER ANY SECURITY POLICY', N'ALTER', N'CREATE TABLE', N'CREATE VIEW',
                           N'CREATE FUNCTION', N'ALTER ANY SCHEMA', N'VIEW DEFINITION', N'CONTROL')
 ORDER BY permission_name;

/* 09 · Código de vistas portal y de RLS ---------------------------------- */
SELECT '09 codigo' AS seccion, OBJECT_SCHEMA_NAME(m.object_id) + N'.' + OBJECT_NAME(m.object_id) AS objeto,
       o.type_desc AS tipo, o.modify_date AS modificado, m.definition AS codigo
  FROM sys.sql_modules AS m
  JOIN sys.objects     AS o ON o.object_id = m.object_id
 WHERE OBJECT_SCHEMA_NAME(m.object_id) = N'portal'
    OR OBJECT_NAME(m.object_id) LIKE N'%rls%'
 ORDER BY o.type_desc, objeto;

/* 10 · Versión del esquema del portal ------------------------------------ */
IF OBJECT_ID(N'portal.schema_version') IS NOT NULL
    SELECT '10 schema_version' AS seccion, * FROM portal.schema_version ORDER BY 2;
ELSE
    SELECT '10 schema_version' AS seccion, N'portal.schema_version no existe' AS nota;
