/* =====================================================================
   DMC Portal Clientes · consulta 003 — estructura de tickets.* y dmc_old.*
   Microsoft SQL Server 2022 · base DMC_Core

   SOLO LECTURA. Son puros SELECT sobre INFORMATION_SCHEMA, las vistas de
   catálogo y conteos agregados. No crea, no modifica y no borra nada.
   No es una migración: no se registra en portal.schema_version.

   Para qué:
     - tickets.* (lo creó sys_tickets): saber sus columnas reales en
       producción (difieren del 001_tickets_esquema.sql de ese repo) para
       reutilizarlo en vez de crear tablas nuevas: tickets, perfiles y tiendas
       de las cuentas de cliente, notificaciones, cotizaciones y despachos.
     - dmc_old.*: es donde está el legacy de cotizaciones (cot no existe).
       Hace falta su estructura para documentar qué leería y qué escribiría
       el portal el día que se encienda PORTAL_COTIZACIONES_EDITABLE.

   Qué muestra (cada resultado trae una columna «seccion»):
     01 Tablas y vistas de tickets y dmc_old, con cantidad de filas
     02 Columnas
     03 Llaves primarias, únicas y foráneas
     04 CHECK y DEFAULT
     05 Índices
     06 Triggers, vistas y procedimientos (con su código)
     07 Catálogos de tickets completos (tickets.catalogo_*: solo códigos y nombres)
     08 Conteos agregados que no traen datos personales: perfiles de cuenta,
        tickets por estado y prioridad, cotizaciones y despachos por estado,
        y documentos de dmc_old por tipo
   NO trae filas de ejemplo de ninguna tabla: dmc_old tiene una tabla de
   usuarios con contraseñas y tickets tiene datos de personas.

   Requisito: correrlo conectado a DMC_Core con una cuenta que pueda leer
   tickets.* y dmc_old.* y ver definiciones (VIEW DEFINITION).

   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/consulta-003-esquemas-tickets-y-dmc-old.sql -o esquemas-tickets.resultado.txt -W -s "|"
   ===================================================================== */

SET NOCOUNT ON;

IF DB_NAME() <> N'DMC_Core'
    PRINT N'AVISO: estás conectado a ' + DB_NAME() + N', no a DMC_Core. Los resultados serán de esa base.';

/* 01 · Tablas y vistas ------------------------------------------------- */
SELECT '01 tablas' AS seccion, s.name AS esquema, t.name AS tabla,
       (SELECT SUM(p.rows) FROM sys.partitions p WHERE p.object_id = t.object_id AND p.index_id IN (0, 1)) AS filas,
       t.create_date AS creada, t.modify_date AS modificada
  FROM sys.tables  AS t
  JOIN sys.schemas AS s ON s.schema_id = t.schema_id
 WHERE s.name IN (N'tickets', N'dmc_old')
 ORDER BY s.name, t.name;

SELECT '01 vistas' AS seccion, s.name AS esquema, v.name AS vista, v.modify_date AS modificada
  FROM sys.views   AS v
  JOIN sys.schemas AS s ON s.schema_id = v.schema_id
 WHERE s.name IN (N'tickets', N'dmc_old')
 ORDER BY s.name, v.name;

/* 02 · Columnas -------------------------------------------------------- */
SELECT '02 columnas' AS seccion, c.TABLE_SCHEMA AS esquema, c.TABLE_NAME AS tabla, c.ORDINAL_POSITION AS n,
       c.COLUMN_NAME AS columna, c.DATA_TYPE AS tipo,
       CASE WHEN c.CHARACTER_MAXIMUM_LENGTH = -1 THEN 'max' ELSE CONVERT(varchar(10), c.CHARACTER_MAXIMUM_LENGTH) END AS largo,
       c.NUMERIC_PRECISION AS precision_, c.NUMERIC_SCALE AS escala,
       c.IS_NULLABLE AS nulos, c.COLUMN_DEFAULT AS default_,
       COLUMNPROPERTY(OBJECT_ID(QUOTENAME(c.TABLE_SCHEMA) + N'.' + QUOTENAME(c.TABLE_NAME)), c.COLUMN_NAME, 'IsIdentity') AS identidad,
       COLUMNPROPERTY(OBJECT_ID(QUOTENAME(c.TABLE_SCHEMA) + N'.' + QUOTENAME(c.TABLE_NAME)), c.COLUMN_NAME, 'IsComputed') AS calculada
  FROM INFORMATION_SCHEMA.COLUMNS AS c
  JOIN INFORMATION_SCHEMA.TABLES  AS t ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME AND t.TABLE_TYPE = 'BASE TABLE'
 WHERE c.TABLE_SCHEMA IN (N'tickets', N'dmc_old')
 ORDER BY c.TABLE_SCHEMA, c.TABLE_NAME, c.ORDINAL_POSITION;

/* 03 · Llaves ---------------------------------------------------------- */
SELECT '03 llaves' AS seccion, tc.TABLE_SCHEMA AS esquema, tc.TABLE_NAME AS tabla, tc.CONSTRAINT_NAME AS restriccion,
       tc.CONSTRAINT_TYPE AS tipo,
       STUFF((SELECT N', ' + k.COLUMN_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE k
               WHERE k.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA AND k.CONSTRAINT_NAME = tc.CONSTRAINT_NAME
               ORDER BY k.ORDINAL_POSITION FOR XML PATH('')), 1, 2, N'') AS columnas
  FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS AS tc
 WHERE tc.CONSTRAINT_TYPE IN ('PRIMARY KEY', 'UNIQUE', 'FOREIGN KEY')
   AND tc.TABLE_SCHEMA IN (N'tickets', N'dmc_old')
 ORDER BY tc.TABLE_SCHEMA, tc.TABLE_NAME, tc.CONSTRAINT_TYPE, tc.CONSTRAINT_NAME;

SELECT '03 foraneas' AS seccion, OBJECT_SCHEMA_NAME(fk.parent_object_id) + N'.' + OBJECT_NAME(fk.parent_object_id) AS tabla,
       fk.name AS restriccion,
       STUFF((SELECT N', ' + COL_NAME(fc.parent_object_id, fc.parent_column_id) FROM sys.foreign_key_columns fc
               WHERE fc.constraint_object_id = fk.object_id ORDER BY fc.constraint_column_id FOR XML PATH('')), 1, 2, N'') AS columnas,
       OBJECT_SCHEMA_NAME(fk.referenced_object_id) + N'.' + OBJECT_NAME(fk.referenced_object_id) AS apunta_a,
       STUFF((SELECT N', ' + COL_NAME(fc.referenced_object_id, fc.referenced_column_id) FROM sys.foreign_key_columns fc
               WHERE fc.constraint_object_id = fk.object_id ORDER BY fc.constraint_column_id FOR XML PATH('')), 1, 2, N'') AS columnas_destino,
       fk.delete_referential_action_desc AS al_borrar
  FROM sys.foreign_keys AS fk
 WHERE OBJECT_SCHEMA_NAME(fk.parent_object_id) IN (N'tickets', N'dmc_old')
    OR OBJECT_SCHEMA_NAME(fk.referenced_object_id) IN (N'tickets', N'dmc_old')
 ORDER BY tabla, fk.name;

/* 04 · CHECK y DEFAULT ------------------------------------------------- */
SELECT '04 check' AS seccion, OBJECT_SCHEMA_NAME(ck.parent_object_id) + N'.' + OBJECT_NAME(ck.parent_object_id) AS tabla,
       ck.name AS restriccion, COL_NAME(ck.parent_object_id, ck.parent_column_id) AS columna, ck.definition AS definicion
  FROM sys.check_constraints AS ck
 WHERE OBJECT_SCHEMA_NAME(ck.parent_object_id) IN (N'tickets', N'dmc_old')
 ORDER BY tabla, ck.name;

SELECT '04 default' AS seccion, OBJECT_SCHEMA_NAME(df.parent_object_id) + N'.' + OBJECT_NAME(df.parent_object_id) AS tabla,
       df.name AS restriccion, COL_NAME(df.parent_object_id, df.parent_column_id) AS columna, df.definition AS definicion
  FROM sys.default_constraints AS df
 WHERE OBJECT_SCHEMA_NAME(df.parent_object_id) IN (N'tickets', N'dmc_old')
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
       i.filter_definition AS filtro
  FROM sys.indexes AS i
 WHERE i.type > 0
   AND OBJECTPROPERTY(i.object_id, 'IsUserTable') = 1
   AND OBJECT_SCHEMA_NAME(i.object_id) IN (N'tickets', N'dmc_old')
 ORDER BY tabla, i.index_id;

/* 06 · Código: triggers, vistas, procedimientos y funciones ----------- */
SELECT '06 codigo' AS seccion, OBJECT_SCHEMA_NAME(m.object_id) + N'.' + OBJECT_NAME(m.object_id) AS objeto,
       o.type_desc AS tipo, o.modify_date AS modificado, m.definition AS codigo
  FROM sys.sql_modules AS m
  JOIN sys.objects     AS o ON o.object_id = m.object_id
 WHERE OBJECT_SCHEMA_NAME(m.object_id) IN (N'tickets', N'dmc_old')
 ORDER BY o.type_desc, objeto;

/* 07 · Catálogos de tickets (completos) -------------------------------- */
-- Son tablas de códigos (estados, prioridades, tipos de falla…): no traen
-- personas. Se recorren todas las tickets.catalogo_*.
DECLARE @tab sysname, @q nvarchar(max);
DECLARE catalogos CURSOR LOCAL FAST_FORWARD READ_ONLY FOR
    SELECT t.name FROM sys.tables t
     WHERE t.schema_id = SCHEMA_ID(N'tickets') AND t.name LIKE N'catalogo[_]%'
     ORDER BY t.name;
OPEN catalogos;
FETCH NEXT FROM catalogos INTO @tab;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @q = N'SELECT TOP (200) ''07 catalogo'' AS seccion, N''tickets.' + @tab + N''' AS tabla, * FROM tickets.' + QUOTENAME(@tab) + N';';
    BEGIN TRY
        EXEC sys.sp_executesql @q;
    END TRY
    BEGIN CATCH
        SELECT '07 catalogo' AS seccion, N'tickets.' + @tab AS tabla, N'No se pudo leer: ' + ERROR_MESSAGE() AS nota;
    END CATCH;
    FETCH NEXT FROM catalogos INTO @tab;
END
CLOSE catalogos;
DEALLOCATE catalogos;

/* 08 · Conteos agregados (sin datos personales) ------------------------ */
-- Cada uno se arma solo si la tabla y la columna existen.
DECLARE @t sysname, @c sysname, @e varchar(60);
DECLARE conteos CURSOR LOCAL FAST_FORWARD READ_ONLY FOR
    SELECT tabla, columna, etiqueta FROM (VALUES
        (N'tickets.usuario_perfil', N'perfil',            '08 perfiles de cuenta'),
        (N'tickets.ticket',         N'estado_codigo',     '08 tickets por estado'),
        (N'tickets.ticket',         N'prioridad_codigo',  '08 tickets por prioridad'),
        (N'tickets.ticket',         N'tipo_falla_codigo', '08 tickets por tipo de falla'),
        (N'tickets.ticket_evento',  N'tipo',              '08 eventos de ticket por tipo'),
        (N'tickets.notificacion',   N'tipo',              '08 notificaciones por tipo'),
        (N'tickets.cotizacion',     N'estado',            '08 cotizaciones (tickets) por estado'),
        (N'tickets.despacho',       N'estado',            '08 despachos (tickets) por estado'),
        (N'dmc_old.DOC_ADMINISTRATIVO', N'SERCUE',        '08 documentos dmc_old por tipo (SERCUE)')
    ) AS v (tabla, columna, etiqueta);
OPEN conteos;
FETCH NEXT FROM conteos INTO @t, @c, @e;
WHILE @@FETCH_STATUS = 0
BEGIN
    IF OBJECT_ID(@t, 'U') IS NOT NULL AND COL_LENGTH(@t, @c) IS NOT NULL
    BEGIN
        SET @q = N'SELECT ''' + @e + N''' AS seccion, ' + QUOTENAME(@c) + N' AS valor, COUNT(*) AS filas FROM '
               + QUOTENAME(PARSENAME(@t, 2)) + N'.' + QUOTENAME(PARSENAME(@t, 1))
               + N' GROUP BY ' + QUOTENAME(@c) + N' ORDER BY filas DESC;';
        BEGIN TRY
            EXEC sys.sp_executesql @q;
        END TRY
        BEGIN CATCH
            SELECT @e AS seccion, N'No se pudo leer: ' + ERROR_MESSAGE() AS nota;
        END CATCH;
    END
    ELSE
        SELECT @e AS seccion, N'No existe ' + @t + N'.' + @c AS nota;
    FETCH NEXT FROM conteos INTO @t, @c, @e;
END
CLOSE conteos;
DEALLOCATE conteos;

-- Tipos de documento del legacy (catálogo SII), si existe: solo código y descripción.
IF OBJECT_ID(N'dmc_old.COD_SII', 'U') IS NOT NULL
    EXEC (N'SELECT TOP (200) ''08 tipos de documento (dmc_old.COD_SII)'' AS seccion, * FROM dmc_old.COD_SII;');

PRINT N'Consulta 003 terminada (solo lectura).';
