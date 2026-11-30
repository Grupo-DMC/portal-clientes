/* =====================================================================
   DMC Portal Clientes · consulta 002 — estructura de seguridad.* y cot.*
   Microsoft SQL Server 2022 · base DMC_Core

   SOLO LECTURA. Son puros SELECT sobre INFORMATION_SCHEMA y las vistas de
   catálogo, más 5 filas de ejemplo por tabla. No crea, no modifica y no
   borra nada. No es una migración: no se registra en portal.schema_version.

   Para qué: ajustar el modelo de datos del portal (cuentas, sesiones, 2FA,
   login por usuario, teléfono y cargo del perfil, solicitudes de clave,
   auditoría) y saber qué trae el legacy de cotizaciones (cot.*), que el
   portal lee sin cambiarle la estructura.

   Qué muestra (cada resultado trae una columna «seccion»):
     01 Esquemas y tablas: seguridad, cot, más si ya existen tk, bod y las
        tablas de portal
     02 Columnas (INFORMATION_SCHEMA.COLUMNS) con tipo, largo, nulos y default
     03 Llaves primarias, únicas y foráneas (con la tabla a la que apuntan)
     04 CHECK y DEFAULT
     05 Índices (columnas, incluidas, filtro)
     06 Triggers (con su código)
     07 Catálogos de estado y gestión de problemas (tecnico.catalogo_problema_estado
        y catalogo_problema_gestion, completos: son pocas filas)
     08 Cinco filas de ejemplo por tabla de seguridad y cot. NUNCA trae
        columnas de contraseña, hash, clave, secreto, token, salt u OTP; de
        las binarias muestra solo el tamaño, y los textos largos se cortan
        a 200 caracteres.

   Ojo: la sección 08 muestra datos reales (nombres y correos de cuentas).
   Pásame el resultado por un canal privado.

   Requisito: correrlo conectado a DMC_Core con una cuenta que pueda leer
   seguridad.* y cot.* (la del portal, dmc_app_portal, alcanza para seguridad).

   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/consulta-002-esquemas-seguridad-y-cot.sql -o esquemas.txt -W -s "|"
         (o ábrelo en SSMS conectado a DMC_Core y exporta los resultados)
   ===================================================================== */

SET NOCOUNT ON;

IF DB_NAME() <> N'DMC_Core'
    PRINT N'AVISO: estás conectado a ' + DB_NAME() + N', no a DMC_Core. Los resultados serán de esa base.';

/* 01 · Esquemas y tablas ----------------------------------------------- */
SELECT '01 esquemas' AS seccion, v.esquema,
       CASE WHEN SCHEMA_ID(v.esquema) IS NULL THEN 'NO EXISTE' ELSE 'existe' END AS estado,
       (SELECT COUNT(*) FROM sys.tables t WHERE t.schema_id = SCHEMA_ID(v.esquema)) AS tablas,
       (SELECT COUNT(*) FROM sys.views  w WHERE w.schema_id = SCHEMA_ID(v.esquema)) AS vistas
  FROM (VALUES (N'seguridad'), (N'cot'), (N'portal'), (N'tk'), (N'bod')) AS v (esquema);

SELECT '01 tablas' AS seccion, s.name AS esquema, t.name AS tabla,
       (SELECT SUM(p.rows) FROM sys.partitions p WHERE p.object_id = t.object_id AND p.index_id IN (0, 1)) AS filas,
       t.create_date AS creada, t.modify_date AS modificada
  FROM sys.tables  AS t
  JOIN sys.schemas AS s ON s.schema_id = t.schema_id
 WHERE s.name IN (N'seguridad', N'cot', N'portal', N'tk', N'bod')
 ORDER BY s.name, t.name;

SELECT '01 vistas' AS seccion, s.name AS esquema, v.name AS vista, v.modify_date AS modificada
  FROM sys.views   AS v
  JOIN sys.schemas AS s ON s.schema_id = v.schema_id
 WHERE s.name IN (N'seguridad', N'cot', N'tk', N'bod')
 ORDER BY s.name, v.name;

/* 02 · Columnas -------------------------------------------------------- */
SELECT '02 columnas' AS seccion, c.TABLE_SCHEMA AS esquema, c.TABLE_NAME AS tabla, c.ORDINAL_POSITION AS n,
       c.COLUMN_NAME AS columna, c.DATA_TYPE AS tipo,
       CASE WHEN c.CHARACTER_MAXIMUM_LENGTH = -1 THEN 'max' ELSE CONVERT(varchar(10), c.CHARACTER_MAXIMUM_LENGTH) END AS largo,
       c.NUMERIC_PRECISION AS precision_, c.NUMERIC_SCALE AS escala, c.DATETIME_PRECISION AS prec_fecha,
       c.IS_NULLABLE AS nulos, c.COLUMN_DEFAULT AS default_,
       COLUMNPROPERTY(OBJECT_ID(QUOTENAME(c.TABLE_SCHEMA) + N'.' + QUOTENAME(c.TABLE_NAME)), c.COLUMN_NAME, 'IsIdentity') AS identidad,
       COLUMNPROPERTY(OBJECT_ID(QUOTENAME(c.TABLE_SCHEMA) + N'.' + QUOTENAME(c.TABLE_NAME)), c.COLUMN_NAME, 'IsComputed') AS calculada,
       c.COLLATION_NAME AS intercalacion
  FROM INFORMATION_SCHEMA.COLUMNS AS c
  JOIN INFORMATION_SCHEMA.TABLES  AS t ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME AND t.TABLE_TYPE = 'BASE TABLE'
 WHERE c.TABLE_SCHEMA IN (N'seguridad', N'cot', N'tk', N'bod')
    OR (c.TABLE_SCHEMA = N'portal' AND c.TABLE_NAME <> N'schema_version')
 ORDER BY c.TABLE_SCHEMA, c.TABLE_NAME, c.ORDINAL_POSITION;

/* 03 · Llaves ---------------------------------------------------------- */
SELECT '03 llaves' AS seccion, tc.TABLE_SCHEMA AS esquema, tc.TABLE_NAME AS tabla, tc.CONSTRAINT_NAME AS restriccion,
       tc.CONSTRAINT_TYPE AS tipo,
       STUFF((SELECT N', ' + k.COLUMN_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE k
               WHERE k.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA AND k.CONSTRAINT_NAME = tc.CONSTRAINT_NAME
               ORDER BY k.ORDINAL_POSITION FOR XML PATH('')), 1, 2, N'') AS columnas
  FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS AS tc
 WHERE tc.CONSTRAINT_TYPE IN ('PRIMARY KEY', 'UNIQUE', 'FOREIGN KEY')
   AND (tc.TABLE_SCHEMA IN (N'seguridad', N'cot', N'tk', N'bod') OR tc.TABLE_SCHEMA = N'portal')
 ORDER BY tc.TABLE_SCHEMA, tc.TABLE_NAME, tc.CONSTRAINT_TYPE, tc.CONSTRAINT_NAME;

SELECT '03 foraneas' AS seccion, OBJECT_SCHEMA_NAME(fk.parent_object_id) + N'.' + OBJECT_NAME(fk.parent_object_id) AS tabla,
       fk.name AS restriccion,
       STUFF((SELECT N', ' + COL_NAME(fc.parent_object_id, fc.parent_column_id) FROM sys.foreign_key_columns fc
               WHERE fc.constraint_object_id = fk.object_id ORDER BY fc.constraint_column_id FOR XML PATH('')), 1, 2, N'') AS columnas,
       OBJECT_SCHEMA_NAME(fk.referenced_object_id) + N'.' + OBJECT_NAME(fk.referenced_object_id) AS apunta_a,
       STUFF((SELECT N', ' + COL_NAME(fc.referenced_object_id, fc.referenced_column_id) FROM sys.foreign_key_columns fc
               WHERE fc.constraint_object_id = fk.object_id ORDER BY fc.constraint_column_id FOR XML PATH('')), 1, 2, N'') AS columnas_destino,
       fk.delete_referential_action_desc AS al_borrar, fk.update_referential_action_desc AS al_actualizar, fk.is_disabled AS deshabilitada
  FROM sys.foreign_keys AS fk
 WHERE OBJECT_SCHEMA_NAME(fk.parent_object_id) IN (N'seguridad', N'cot', N'portal', N'tk', N'bod')
    OR OBJECT_SCHEMA_NAME(fk.referenced_object_id) IN (N'seguridad', N'cot')
 ORDER BY tabla, fk.name;

/* 04 · CHECK y DEFAULT ------------------------------------------------- */
SELECT '04 check' AS seccion, OBJECT_SCHEMA_NAME(ck.parent_object_id) + N'.' + OBJECT_NAME(ck.parent_object_id) AS tabla,
       ck.name AS restriccion, COL_NAME(ck.parent_object_id, ck.parent_column_id) AS columna,
       ck.definition AS definicion, ck.is_disabled AS deshabilitada
  FROM sys.check_constraints AS ck
 WHERE OBJECT_SCHEMA_NAME(ck.parent_object_id) IN (N'seguridad', N'cot', N'portal', N'tk', N'bod')
 ORDER BY tabla, ck.name;

SELECT '04 default' AS seccion, OBJECT_SCHEMA_NAME(df.parent_object_id) + N'.' + OBJECT_NAME(df.parent_object_id) AS tabla,
       df.name AS restriccion, COL_NAME(df.parent_object_id, df.parent_column_id) AS columna, df.definition AS definicion
  FROM sys.default_constraints AS df
 WHERE OBJECT_SCHEMA_NAME(df.parent_object_id) IN (N'seguridad', N'cot', N'portal', N'tk', N'bod')
 ORDER BY tabla, columna;

/* 05 · Índices --------------------------------------------------------- */
SELECT '05 indices' AS seccion, OBJECT_SCHEMA_NAME(i.object_id) + N'.' + OBJECT_NAME(i.object_id) AS tabla,
       i.name AS indice, i.type_desc AS tipo, i.is_unique AS unico, i.is_primary_key AS pk,
       STUFF((SELECT N', ' + COL_NAME(ic.object_id, ic.column_id) + CASE WHEN ic.is_descending_key = 1 THEN N' DESC' ELSE N'' END
                FROM sys.index_columns ic WHERE ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.is_included_column = 0
               ORDER BY ic.key_ordinal FOR XML PATH('')), 1, 2, N'') AS columnas,
       STUFF((SELECT N', ' + COL_NAME(ic.object_id, ic.column_id)
                FROM sys.index_columns ic WHERE ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.is_included_column = 1
               FOR XML PATH('')), 1, 2, N'') AS incluidas,
       i.filter_definition AS filtro, i.is_disabled AS deshabilitado
  FROM sys.indexes AS i
 WHERE i.type > 0
   AND OBJECTPROPERTY(i.object_id, 'IsUserTable') = 1
   AND OBJECT_SCHEMA_NAME(i.object_id) IN (N'seguridad', N'cot', N'portal', N'tk', N'bod')
 ORDER BY tabla, i.index_id;

/* 06 · Triggers -------------------------------------------------------- */
SELECT '06 triggers' AS seccion, OBJECT_SCHEMA_NAME(tr.parent_id) + N'.' + OBJECT_NAME(tr.parent_id) AS tabla,
       tr.name AS trigger_, tr.is_disabled AS deshabilitado,
       STUFF((SELECT N', ' + te.type_desc FROM sys.trigger_events te WHERE te.object_id = tr.object_id FOR XML PATH('')), 1, 2, N'') AS eventos,
       OBJECT_DEFINITION(tr.object_id) AS codigo
  FROM sys.triggers AS tr
 WHERE tr.parent_class = 1
   AND OBJECT_SCHEMA_NAME(tr.parent_id) IN (N'seguridad', N'cot', N'portal', N'tk', N'bod')
 ORDER BY tabla, tr.name;

/* 07 · Catálogos de problemas (P27) ----------------------------------- */
IF OBJECT_ID(N'tecnico.catalogo_problema_estado', 'U') IS NOT NULL
    EXEC (N'SELECT ''07 estados de problema'' AS seccion, * FROM tecnico.catalogo_problema_estado ORDER BY 2;');
IF OBJECT_ID(N'tecnico.catalogo_problema_gestion', 'U') IS NOT NULL
    EXEC (N'SELECT ''07 gestiones de problema'' AS seccion, * FROM tecnico.catalogo_problema_gestion ORDER BY 2;');
IF OBJECT_ID(N'tecnico.problema', 'U') IS NOT NULL
    EXEC (N'SELECT ''07 problemas por estado'' AS seccion, estado, COUNT(*) AS problemas FROM tecnico.problema GROUP BY estado ORDER BY estado;');

/* 08 · Cinco filas de ejemplo por tabla (sin secretos) ----------------- */
-- Arma un SELECT TOP (5) por tabla con las columnas permitidas. El cursor
-- solo recorre nombres de tablas; cada consulta que ejecuta es un SELECT.
DECLARE @esq sysname, @tab sysname, @cols nvarchar(max), @q nvarchar(max);

DECLARE tablas CURSOR LOCAL FAST_FORWARD READ_ONLY FOR
    SELECT s.name, t.name
      FROM sys.tables  AS t
      JOIN sys.schemas AS s ON s.schema_id = t.schema_id
     WHERE s.name IN (N'seguridad', N'cot')
     ORDER BY s.name, t.name;

OPEN tablas;
FETCH NEXT FROM tablas INTO @esq, @tab;
WHILE @@FETCH_STATUS = 0
BEGIN
    SELECT @cols = STRING_AGG(CONVERT(nvarchar(max),
               CASE
                 WHEN ty.name IN (N'varbinary', N'binary', N'image', N'timestamp', N'rowversion')
                   THEN N'DATALENGTH(' + QUOTENAME(c.name) + N') AS ' + QUOTENAME(c.name + N'_bytes')
                 WHEN ty.name IN (N'xml', N'text', N'ntext', N'geography', N'geometry', N'hierarchyid', N'sql_variant')
                      OR (ty.name IN (N'varchar', N'nvarchar') AND c.max_length = -1)
                   THEN N'LEFT(CONVERT(nvarchar(max), ' + QUOTENAME(c.name) + N'), 200) AS ' + QUOTENAME(c.name)
                 ELSE QUOTENAME(c.name)
               END), N', ') WITHIN GROUP (ORDER BY c.column_id)
      FROM sys.columns AS c
      JOIN sys.types   AS ty ON ty.user_type_id = c.user_type_id
     WHERE c.object_id = OBJECT_ID(QUOTENAME(@esq) + N'.' + QUOTENAME(@tab))
       AND c.name NOT LIKE N'%password%' AND c.name NOT LIKE N'%contrase%'
       AND c.name NOT LIKE N'%hash%'     AND c.name NOT LIKE N'%clave%'
       AND c.name NOT LIKE N'%secret%'   AND c.name NOT LIKE N'%secreto%'
       AND c.name NOT LIKE N'%token%'    AND c.name NOT LIKE N'%salt%'
       AND c.name NOT LIKE N'%otp%'      AND c.name NOT LIKE N'%pin%'
       AND c.name NOT LIKE N'%codigo_recuperacion%';

    SET @q = N'SELECT TOP (5) ''08 ejemplo'' AS seccion, N''' + @esq + N'.' + @tab + N''' AS tabla'
           + CASE WHEN @cols IS NULL THEN N'' ELSE N', ' + @cols END
           + N' FROM ' + QUOTENAME(@esq) + N'.' + QUOTENAME(@tab)
           -- La 3.ª columna es la primera de la tabla (suele ser el id): las 5 más recientes.
           + CASE WHEN @cols IS NULL THEN N'' ELSE N' ORDER BY 3 DESC' END + N';';
    BEGIN TRY
        EXEC sys.sp_executesql @q;
    END TRY
    BEGIN CATCH
        SELECT '08 ejemplo' AS seccion, @esq + N'.' + @tab AS tabla, N'No se pudo leer: ' + ERROR_MESSAGE() AS nota;
    END CATCH;

    FETCH NEXT FROM tablas INTO @esq, @tab;
END
CLOSE tablas;
DEALLOCATE tablas;

PRINT N'Consulta 002 terminada (solo lectura).';
