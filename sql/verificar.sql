/* =====================================================================
   DMC Portal Clientes · verificación del multicliente
   Microsoft SQL Server 2022 · base DMC_Core

   SOLO LECTURA (no crea, no modifica, no borra). Usa dos clientes REALES de la
   base —los dos con más sucursales—, nada de datos de prueba. Corre cada vez
   que apliques una migración 005 a 017 y antes de activar la 013.

   Cada resultado tiene la columna «resultado»: OK, FALLA u OMITIDA (con el
   motivo). TODO debe decir OK; una OMITIDA es normal si el RLS de las tablas
   compartidas aún está apagado (antes de la 013).

   Qué comprueba:
     1  Migraciones aplicadas (005 a 017)
     2  Cada tabla con datos de cliente: cliente_id NOT NULL, llave foránea a
        clientes.cliente e índice que empieza por cliente_id
     3  No hay filas sin cliente_id ni con un cliente que no existe
     4  Row-Level Security: políticas, estado y tablas cubiertas
     5  Aislamiento real, como la cuenta de la app (dmc_app_portal) y con el
        contexto de cada cliente: el cliente A ve exactamente sus filas y
        ninguna del B (y al revés); sin contexto no ve nada; el admin ve todo
     6  Cada cliente tiene sus roles base (portal.sp_preparar_cliente)
     7  Tickets, escritura en tecnico.*, cotizaciones y despachos (014 a 017):
        permisos del rol, objetos nuevos y bloqueos RLS
     8  portal.v_ticket aísla los tickets de cada cliente

   Requisito: correrlo con una cuenta db_owner (para suplantar a la cuenta de
              la app con EXECUTE AS). Cambia @cuenta_app si tu cuenta se llama otro.

   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/verificar.sql -o verificar.resultado.txt -W -s "|"
   ===================================================================== */

SET NOCOUNT ON;
USE DMC_Core;
GO

DECLARE @cuenta_app sysname = N'dmc_app_portal';

/* ---- 1 · Migraciones ------------------------------------------------ */
SELECT '1 migraciones' AS seccion, v.n AS version,
       CASE WHEN s.version IS NOT NULL THEN 'OK'
            WHEN v.n = 13 THEN 'OMITIDA (la 013 se aplica después de publicar la app nueva)'
            ELSE 'FALLA: no aplicada' END AS resultado
  FROM (VALUES (5), (6), (7), (8), (9), (10), (11), (12), (13), (14), (15), (16), (17)) AS v (n)
  LEFT JOIN portal.schema_version s ON s.version = v.n
 ORDER BY v.n;

/* ---- Tablas con datos de un cliente --------------------------------- */
DECLARE @t TABLE (esq sysname, tabla sysname, col sysname, acepta_null bit, politica sysname, hija_de_visita bit);
INSERT INTO @t (esq, tabla, col, acepta_null, politica, hija_de_visita) VALUES
 ('portal','rol','cliente_id',0,'politica_cliente_portal',0),
 ('portal','rol_permiso','cliente_id',0,'politica_cliente_portal',0),
 ('portal','cuenta','cliente_id',0,'politica_cliente_portal',0),
 ('portal','cuenta_region','cliente_id',0,'politica_cliente_portal',0),
 ('portal','cuenta_sucursal','cliente_id',0,'politica_cliente_portal',0),
 ('portal','cuenta_bitacora','cliente_id',0,'politica_cliente_portal',0),
 ('portal','cuenta_token','cliente_id',0,'politica_cliente_portal',0),
 ('portal','notificacion','cliente_id',1,'politica_cliente_portal',0),
 ('portal','notificacion_lectura','cliente_id',0,'politica_cliente_portal',0),
 ('portal','notificacion_preferencia','cliente_id',1,'politica_cliente_portal',0),
 ('portal','sesion','cliente_id',1,'politica_cliente_portal',0),
 ('portal','cliente_contador','cliente_id',0,'politica_cliente_portal',0),
 ('portal','trabajo','cliente_id',0,'politica_cliente_portal',0),
 ('portal','trabajo_evento','cliente_id',0,'politica_cliente_portal',0),
 ('portal','cotizacion','cliente_id',0,'politica_cliente_portal',0),
 ('portal','cotizacion_item','cliente_id',0,'politica_cliente_portal',0),
 ('portal','cotizacion_evento','cliente_id',0,'politica_cliente_portal',0),
 ('portal','despacho','cliente_id',0,'politica_cliente_portal',0),
 ('portal','despacho_item','cliente_id',0,'politica_cliente_portal',0),
 ('portal','despacho_evento','cliente_id',0,'politica_cliente_portal',0),
 ('clientes','sucursal','cliente_id',0,'politica_cliente_compartida',0),
 ('clientes','marca','cliente_id',0,'politica_cliente_compartida',0),
 ('clientes','cliente_logo','cliente_id',0,'politica_cliente_compartida',0),
 ('seguridad','usuario_cliente','cliente_id',0,'politica_cliente_compartida',0),
 ('seguridad','usuario_cliente_foto','cliente_id',0,'politica_cliente_compartida',0),
 ('tecnico','visita','cliente_id',0,'politica_cliente_compartida',0),
 ('tickets','notificacion','cliente_id',0,'politica_cliente_compartida',0);

/* ---- 2 · Columna, llave foránea e índice ---------------------------- */
SELECT '2 estructura' AS seccion, t.esq + N'.' + t.tabla AS tabla,
       CASE WHEN o.object_id IS NULL THEN 'FALLA: la tabla no existe'
            WHEN c.column_id IS NULL THEN 'FALLA: sin cliente_id'
            WHEN c.is_nullable = 1 AND t.acepta_null = 0 THEN 'FALLA: cliente_id admite NULL'
            WHEN NOT EXISTS (SELECT 1 FROM sys.foreign_key_columns fc
                               JOIN sys.foreign_keys fk ON fk.object_id = fc.constraint_object_id
                              WHERE fc.parent_object_id = o.object_id AND fc.parent_column_id = c.column_id
                                AND fk.referenced_object_id = OBJECT_ID('clientes.cliente')) THEN 'FALLA: sin llave foránea a clientes.cliente'
            WHEN NOT EXISTS (SELECT 1 FROM sys.index_columns ic WHERE ic.object_id = o.object_id AND ic.column_id = c.column_id AND ic.key_ordinal = 1)
                 AND NOT EXISTS (SELECT 1 FROM sys.indexes i WHERE i.object_id = o.object_id AND i.is_primary_key = 1
                                   AND EXISTS (SELECT 1 FROM sys.index_columns ic2 WHERE ic2.object_id = i.object_id AND ic2.index_id = i.index_id AND ic2.column_id = c.column_id AND ic2.key_ordinal = 1)) THEN 'FALLA: sin índice que empiece por cliente_id'
            ELSE 'OK' END AS resultado
  FROM @t t
  LEFT JOIN sys.objects o ON o.object_id = OBJECT_ID(QUOTENAME(t.esq) + N'.' + QUOTENAME(t.tabla)) AND o.type = 'U'
  LEFT JOIN sys.columns c ON c.object_id = o.object_id AND c.name = t.col
 ORDER BY t.esq, t.tabla;

/* ---- 3 · Filas sin cliente o con cliente inexistente ---------------- */
DECLARE @r TABLE (tabla nvarchar(200), filas bigint, sin_cliente bigint, huerfanas bigint);
DECLARE @esq sysname, @tab sysname, @col sysname, @q nvarchar(max);
DECLARE c3 CURSOR LOCAL FAST_FORWARD FOR SELECT esq, tabla, col FROM @t WHERE OBJECT_ID(QUOTENAME(esq) + N'.' + QUOTENAME(tabla)) IS NOT NULL
                                           AND COL_LENGTH(esq + N'.' + tabla, col) IS NOT NULL;
OPEN c3; FETCH NEXT FROM c3 INTO @esq, @tab, @col;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @q = N'SELECT N''' + @esq + N'.' + @tab + N''', COUNT_BIG(*), SUM(CASE WHEN x.' + QUOTENAME(@col) + N' IS NULL THEN 1 ELSE 0 END), '
           + N'SUM(CASE WHEN x.' + QUOTENAME(@col) + N' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM clientes.cliente k WHERE k.id = x.' + QUOTENAME(@col) + N') THEN 1 ELSE 0 END) '
           + N'FROM ' + QUOTENAME(@esq) + N'.' + QUOTENAME(@tab) + N' AS x;';
    INSERT INTO @r EXEC sys.sp_executesql @q;
    FETCH NEXT FROM c3 INTO @esq, @tab, @col;
END;
CLOSE c3; DEALLOCATE c3;

SELECT '3 filas sin cliente_id' AS seccion, r.tabla, r.filas, r.sin_cliente, r.huerfanas,
       CASE WHEN r.huerfanas > 0 THEN 'FALLA: cliente inexistente'
            WHEN r.sin_cliente > 0 AND NOT EXISTS (SELECT 1 FROM @t t WHERE t.esq + N'.' + t.tabla = r.tabla AND t.acepta_null = 1) THEN 'FALLA: filas sin cliente_id'
            ELSE 'OK' END AS resultado
  FROM @r r ORDER BY r.tabla;

/* ---- 4 · Row-Level Security ------------------------------------------ */
SELECT '4 politicas' AS seccion, sp.name AS politica,
       CASE WHEN sp.is_enabled = 1 THEN 'ACTIVA' ELSE 'apagada' END AS estado,
       CASE WHEN sp.name = 'politica_cliente_portal' AND sp.is_enabled = 0 THEN 'FALLA: debe estar activa'
            WHEN sp.name = 'politica_cliente_compartida' AND sp.is_enabled = 0 THEN 'OMITIDA (se enciende con la 013)'
            ELSE 'OK' END AS resultado
  FROM sys.security_policies sp WHERE sp.schema_id = SCHEMA_ID('portal')
UNION ALL
SELECT '4 politicas', p.n, 'no existe',
       CASE WHEN p.n = 'politica_cliente_portal' OR EXISTS (SELECT 1 FROM portal.schema_version WHERE version >= 11) THEN 'FALLA: falta la política' ELSE 'OMITIDA (aún no aplicas la 011)' END
  FROM (VALUES ('politica_cliente_portal'), ('politica_cliente_compartida')) AS p (n)
 WHERE NOT EXISTS (SELECT 1 FROM sys.security_policies sp WHERE sp.name = p.n AND sp.schema_id = SCHEMA_ID('portal'));

SELECT '4 cobertura' AS seccion, t.esq + N'.' + t.tabla AS tabla,
       CASE WHEN EXISTS (SELECT 1 FROM sys.security_predicates pr
                           JOIN sys.security_policies sp ON sp.object_id = pr.object_id
                          WHERE pr.target_object_id = OBJECT_ID(QUOTENAME(t.esq) + N'.' + QUOTENAME(t.tabla)) AND pr.predicate_type_desc = 'FILTER')
            THEN 'OK' ELSE 'FALLA: sin filtro RLS' END AS resultado
  FROM @t t WHERE OBJECT_ID(QUOTENAME(t.esq) + N'.' + QUOTENAME(t.tabla)) IS NOT NULL
 ORDER BY t.esq, t.tabla;

/* ---- 5 · Aislamiento real entre dos clientes ------------------------- */
IF DATABASE_PRINCIPAL_ID(@cuenta_app) IS NULL
BEGIN
    SELECT '5 aislamiento' AS seccion, N'No existe el usuario ' + @cuenta_app + N': cambia @cuenta_app.' AS resultado;
    RETURN;
END;

DECLARE @A bigint, @B bigint;
SELECT TOP 1 @A = cliente_id FROM (SELECT cliente_id, COUNT(*) n FROM clientes.sucursal GROUP BY cliente_id) x ORDER BY n DESC, cliente_id;
SELECT TOP 1 @B = cliente_id FROM (SELECT cliente_id, COUNT(*) n FROM clientes.sucursal WHERE cliente_id <> @A GROUP BY cliente_id) x ORDER BY n DESC, cliente_id;
SELECT '5 clientes de la prueba' AS seccion, @A AS cliente_A, @B AS cliente_B;

DECLARE @pruebas TABLE (prueba nvarchar(60), tabla nvarchar(200), esperado bigint, obtenido bigint, estado nvarchar(60));
DECLARE @ambito nvarchar(20), @cli bigint, @esperado bigint, @obtenido bigint, @activa bit, @sqlx nvarchar(max), @hija bit;

DECLARE c5 CURSOR LOCAL FAST_FORWARD FOR
    SELECT a.ambito, a.cli, t.esq, t.tabla, t.col, t.politica
      FROM (VALUES (N'cliente A', @A), (N'cliente B', @B), (N'sin contexto', NULL), (N'admin', NULL)) AS a (ambito, cli)
     CROSS JOIN @t t
     WHERE OBJECT_ID(QUOTENAME(t.esq) + N'.' + QUOTENAME(t.tabla)) IS NOT NULL AND COL_LENGTH(t.esq + N'.' + t.tabla, t.col) IS NOT NULL
     ORDER BY a.ambito, t.esq, t.tabla;
DECLARE @e sysname, @tb sysname, @cl sysname, @pol sysname;
OPEN c5; FETCH NEXT FROM c5 INTO @ambito, @cli, @e, @tb, @cl, @pol;
WHILE @@FETCH_STATUS = 0
BEGIN
    SELECT @activa = ISNULL((SELECT sp.is_enabled FROM sys.security_policies sp WHERE sp.name = @pol AND sp.schema_id = SCHEMA_ID('portal')), 0);

    -- Esperado, calculado como DBA (sin contexto: ve todo).
    SET @sqlx = N'SELECT @n = COUNT_BIG(*) FROM ' + QUOTENAME(@e) + N'.' + QUOTENAME(@tb)
              + CASE WHEN @ambito = N'admin' OR @ambito = N'sin contexto' THEN N'' ELSE N' WHERE ' + QUOTENAME(@cl) + N' = @c' END;
    EXEC sys.sp_executesql @sqlx, N'@n bigint OUTPUT, @c bigint', @n = @esperado OUTPUT, @c = @cli;
    IF @ambito = N'sin contexto' SET @esperado = 0;

    -- Obtenido, como la cuenta de la app y con el contexto del ámbito.
    SET @sqlx = N'EXECUTE AS USER = N''' + REPLACE(@cuenta_app, N'''', N'''''') + N''';'
              + CASE @ambito
                  WHEN N'cliente A' THEN N'EXEC sp_set_session_context N''cliente_id'', @c, 0; EXEC sp_set_session_context N''es_admin'', NULL, 0;'
                  WHEN N'cliente B' THEN N'EXEC sp_set_session_context N''cliente_id'', @c, 0; EXEC sp_set_session_context N''es_admin'', NULL, 0;'
                  WHEN N'admin'     THEN N'EXEC sp_set_session_context N''cliente_id'', NULL, 0; EXEC sp_set_session_context N''es_admin'', 1, 0;'
                  ELSE                   N'EXEC sp_set_session_context N''cliente_id'', NULL, 0; EXEC sp_set_session_context N''es_admin'', NULL, 0;' END
              + N' SELECT @n = COUNT_BIG(*) FROM ' + QUOTENAME(@e) + N'.' + QUOTENAME(@tb) + N'; REVERT;'
              + N' EXEC sp_set_session_context N''cliente_id'', NULL, 0; EXEC sp_set_session_context N''es_admin'', NULL, 0;';
    BEGIN TRY
        EXEC sys.sp_executesql @sqlx, N'@n bigint OUTPUT, @c bigint', @n = @obtenido OUTPUT, @c = @cli;
        INSERT INTO @pruebas VALUES (@ambito, @e + N'.' + @tb, @esperado, @obtenido,
            CASE WHEN @activa = 0 THEN N'OMITIDA (RLS apagado: ' + @pol + N')'
                 WHEN @obtenido = @esperado THEN N'OK' ELSE N'FALLA' END);
    END TRY
    BEGIN CATCH
        REVERT;   -- por si el error ocurrió con la cuenta suplantada (sin suplantación no hace nada)
        INSERT INTO @pruebas VALUES (@ambito, @e + N'.' + @tb, @esperado, NULL, N'FALLA: ' + LEFT(ERROR_MESSAGE(), 150));
    END CATCH;
    FETCH NEXT FROM c5 INTO @ambito, @cli, @e, @tb, @cl, @pol;
END;
CLOSE c5; DEALLOCATE c5;

SELECT '5 aislamiento' AS seccion, prueba AS ambito, tabla, esperado AS filas_esperadas, obtenido AS filas_vistas, estado AS resultado
  FROM @pruebas ORDER BY prueba, tabla;

SELECT '5 resumen' AS seccion,
       SUM(CASE WHEN estado = N'OK' THEN 1 ELSE 0 END) AS ok,
       SUM(CASE WHEN estado LIKE N'FALLA%' THEN 1 ELSE 0 END) AS fallas,
       SUM(CASE WHEN estado LIKE N'OMITIDA%' THEN 1 ELSE 0 END) AS omitidas
  FROM @pruebas;

/* ---- 5b · Hijas de la visita (acta, fotos…): aisladas por su visita --- */
DECLARE @h TABLE (tabla sysname, col sysname);
INSERT INTO @h VALUES ('visita_ejecucion','visita_id'), ('visita_trabajo','visita_id'), ('visita_foto','visita_id'),
                      ('visita_video','visita_id'), ('visita_firma','visita_id'), ('problema','visita_id');
DECLARE @res2 TABLE (ambito nvarchar(20), tabla nvarchar(200), esperado bigint, obtenido bigint, estado nvarchar(60));
DECLARE @activa2 bit = ISNULL((SELECT is_enabled FROM sys.security_policies WHERE name = 'politica_cliente_compartida' AND schema_id = SCHEMA_ID('portal')), 0);
DECLARE @tab2 sysname, @col2 sysname, @amb2 nvarchar(20), @cli2 bigint, @esp2 bigint, @obt2 bigint;
DECLARE c6 CURSOR LOCAL FAST_FORWARD FOR
    SELECT a.ambito, a.cli, h.tabla, h.col FROM (VALUES (N'cliente A', @A), (N'cliente B', @B)) AS a (ambito, cli) CROSS JOIN @h h
     WHERE OBJECT_ID(N'tecnico.' + h.tabla) IS NOT NULL;
OPEN c6; FETCH NEXT FROM c6 INTO @amb2, @cli2, @tab2, @col2;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @sqlx = N'SELECT @n = COUNT_BIG(*) FROM tecnico.' + QUOTENAME(@tab2) + N' x JOIN tecnico.visita v ON v.id = x.' + QUOTENAME(@col2) + N' WHERE v.cliente_id = @c';
    EXEC sys.sp_executesql @sqlx, N'@n bigint OUTPUT, @c bigint', @n = @esp2 OUTPUT, @c = @cli2;
    SET @sqlx = N'EXECUTE AS USER = N''' + REPLACE(@cuenta_app, N'''', N'''''') + N'''; EXEC sp_set_session_context N''cliente_id'', @c, 0; EXEC sp_set_session_context N''es_admin'', NULL, 0;'
              + N' SELECT @n = COUNT_BIG(*) FROM tecnico.' + QUOTENAME(@tab2) + N'; REVERT; EXEC sp_set_session_context N''cliente_id'', NULL, 0;';
    BEGIN TRY
        EXEC sys.sp_executesql @sqlx, N'@n bigint OUTPUT, @c bigint', @n = @obt2 OUTPUT, @c = @cli2;
        INSERT INTO @res2 VALUES (@amb2, N'tecnico.' + @tab2, @esp2, @obt2,
            CASE WHEN @activa2 = 0 THEN N'OMITIDA (RLS apagado: politica_cliente_compartida)' WHEN @obt2 = @esp2 THEN N'OK' ELSE N'FALLA' END);
    END TRY
    BEGIN CATCH
        REVERT;   -- por si el error ocurrió con la cuenta suplantada (sin suplantación no hace nada)
        INSERT INTO @res2 VALUES (@amb2, N'tecnico.' + @tab2, @esp2, NULL, N'FALLA: ' + LEFT(ERROR_MESSAGE(), 150));
    END CATCH;
    FETCH NEXT FROM c6 INTO @amb2, @cli2, @tab2, @col2;
END;
CLOSE c6; DEALLOCATE c6;

SELECT '5b hijas de visita' AS seccion, ambito, tabla, esperado AS filas_esperadas, obtenido AS filas_vistas, estado AS resultado
  FROM @res2 ORDER BY ambito, tabla;

/* ---- 6 · Roles base de cada cliente ----------------------------------- */
SELECT '6 clientes sin roles base' AS seccion, COUNT(*) AS clientes_incompletos,
       CASE WHEN COUNT(*) = 0 THEN 'OK' ELSE 'FALLA: corre portal.sp_preparar_cliente para ellos' END AS resultado
  FROM clientes.cliente c
 WHERE (SELECT COUNT(*) FROM portal.rol r WHERE r.cliente_id = c.id AND r.es_base = 1) <> 4;

SELECT '6 cuentas sin portal.cuenta' AS seccion, COUNT(*) AS cuentas,
       CASE WHEN COUNT(*) = 0 THEN 'OK' ELSE 'FALLA: corre la migración 010 con @aplicar = 1' END AS resultado
  FROM seguridad.usuario_cliente u WHERE NOT EXISTS (SELECT 1 FROM portal.cuenta c WHERE c.cuenta_id = u.id);

/* ---- 7 · Permisos y objetos de las migraciones 014 a 017 --------------
   Se comprueba lo que tiene el ROL sys_clientes_app: los permisos sueltos que
   sys_tickets le da a la cuenta no cuentan. */
DECLARE @rol int = DATABASE_PRINCIPAL_ID('sys_clientes_app');
DECLARE @p TABLE (mig int, objeto sysname, clase varchar(6), permiso varchar(10), columna sysname NULL);
INSERT INTO @p (mig, objeto, clase, permiso, columna) VALUES
 (14,'tickets','SCHEMA','SELECT',NULL),
 (14,'tickets.ticket','OBJECT','INSERT',NULL), (14,'tickets.ticket','OBJECT','UPDATE',NULL),
 (14,'tickets.ticket_adjunto','OBJECT','INSERT',NULL), (14,'tickets.ticket_adjunto','OBJECT','UPDATE',NULL),
 (14,'tickets.ticket_evento','OBJECT','INSERT',NULL), (14,'tickets.ticket_comentario','OBJECT','INSERT',NULL),
 (14,'tickets.ticket_tipo','OBJECT','INSERT',NULL), (14,'tickets.sp_siguiente_folio_ticket','OBJECT','EXECUTE',NULL),
 (15,'tecnico.visita','OBJECT','INSERT',NULL),
 (15,'tecnico.visita','OBJECT','UPDATE','estado'), (15,'tecnico.visita','OBJECT','UPDATE','tecnico_id'),
 (15,'tecnico.visita','OBJECT','UPDATE','tecnico_ayudante_id'), (15,'tecnico.visita','OBJECT','UPDATE','fecha_programada'),
 (15,'tecnico.visita','OBJECT','UPDATE','hora_programada'), (15,'tecnico.visita','OBJECT','UPDATE','fecha_hasta'),
 (15,'tecnico.visita','OBJECT','UPDATE','trabajo_solicitado'),
 (15,'tecnico.visita_estado_historial','OBJECT','INSERT',NULL),
 (15,'tecnico.visita_estado_historial','OBJECT','UPDATE','motivo'), (15,'tecnico.visita_estado_historial','OBJECT','UPDATE','origen'),
 (15,'tecnico.visita_estado_historial','OBJECT','UPDATE','usuario_id'),
 (15,'tecnico.visita_motivo','OBJECT','INSERT',NULL), (15,'tecnico.reagendamiento','OBJECT','INSERT',NULL),
 (15,'tecnico.visita_ejecucion','OBJECT','UPDATE','hora_termino'),
 (15,'tecnico.problema','OBJECT','UPDATE','estado'), (15,'tecnico.problema','OBJECT','UPDATE','tipo_codigo'),
 (15,'tecnico.problema','OBJECT','UPDATE','resuelto_en'),
 (15,'tecnico.problema_historial','OBJECT','INSERT',NULL),
 (15,'tecnico.problema_visita_resolucion','OBJECT','INSERT',NULL),
 (15,'tecnico.problema_visita_resolucion','OBJECT','UPDATE','resultado'),
 (15,'tecnico.problema_visita_resolucion','OBJECT','UPDATE','respondido_en'),
 (16,'portal.producto','OBJECT','INSERT',NULL), (16,'portal.producto','OBJECT','UPDATE',NULL),
 (16,'portal.cotizacion','OBJECT','INSERT',NULL), (16,'portal.cotizacion','OBJECT','UPDATE',NULL),
 (16,'portal.cotizacion_item','OBJECT','INSERT',NULL), (16,'portal.cotizacion_evento','OBJECT','INSERT',NULL),
 (16,'portal.sp_folio_cotizacion','OBJECT','EXECUTE',NULL),
 (17,'portal.despacho','OBJECT','INSERT',NULL), (17,'portal.despacho','OBJECT','UPDATE',NULL),
 (17,'portal.despacho_item','OBJECT','INSERT',NULL), (17,'portal.despacho_evento','OBJECT','INSERT',NULL),
 (17,'portal.sp_folio_guia','OBJECT','EXECUTE',NULL);

SELECT '7 permisos del rol' AS seccion, e.mig AS migracion, e.objeto, e.permiso, e.columna,
       CASE WHEN NOT EXISTS (SELECT 1 FROM portal.schema_version s WHERE s.version = e.mig) THEN 'FALLA: migración no aplicada'
            WHEN EXISTS (SELECT 1 FROM sys.database_permissions p
                          WHERE p.grantee_principal_id = @rol AND p.state = 'G' AND p.permission_name COLLATE DATABASE_DEFAULT = e.permiso COLLATE DATABASE_DEFAULT
                            AND (   (e.clase = 'SCHEMA' AND p.class = 3 AND p.major_id = SCHEMA_ID(e.objeto))
                                 OR (e.clase = 'OBJECT' AND p.class = 1 AND p.major_id = OBJECT_ID(e.objeto)
                                     AND (p.minor_id = 0 OR p.minor_id = COLUMNPROPERTY(OBJECT_ID(e.objeto), e.columna, 'ColumnId')))))
            THEN 'OK' ELSE 'FALLA: falta el permiso' END AS resultado
  FROM @p e ORDER BY e.mig, e.objeto, e.permiso, e.columna;

-- La app no borra nada en las tablas de otros sistemas.
SELECT '7 sin DELETE ajeno' AS seccion, COUNT(*) AS permisos_delete,
       CASE WHEN COUNT(*) = 0 THEN 'OK' ELSE 'FALLA: el rol tiene DELETE en tickets.* o tecnico.*' END AS resultado
  FROM sys.database_permissions p
  LEFT JOIN sys.objects o ON p.class = 1 AND o.object_id = p.major_id
 WHERE p.grantee_principal_id = @rol AND p.permission_name = 'DELETE' AND p.state IN ('G', 'W')
   AND (   (p.class = 1 AND o.schema_id IN (SCHEMA_ID('tickets'), SCHEMA_ID('tecnico')))
        OR (p.class = 3 AND p.major_id IN (SCHEMA_ID('tickets'), SCHEMA_ID('tecnico'))));

SELECT '7 secreto de credenciales' AS seccion,
       CASE WHEN OBJECT_ID('tickets.credencial_local') IS NULL THEN 'OMITIDA (no existe la tabla)'
            WHEN EXISTS (SELECT 1 FROM sys.database_permissions p
                          WHERE p.grantee_principal_id = @rol AND p.class = 1 AND p.state = 'D' AND p.permission_name = 'SELECT'
                            AND p.major_id = OBJECT_ID('tickets.credencial_local')
                            AND p.minor_id = COLUMNPROPERTY(OBJECT_ID('tickets.credencial_local'), 'secreto_cifrado', 'ColumnId'))
            THEN 'OK' ELSE 'FALLA: falta el DENY sobre secreto_cifrado' END AS resultado;

SELECT '7 objetos' AS seccion, v.objeto,
       CASE WHEN OBJECT_ID(v.objeto) IS NOT NULL THEN 'OK' ELSE 'FALLA: no existe' END AS resultado
  FROM (VALUES ('portal.v_ticket'), ('portal.v_ticket_movimiento'), ('portal.tg_trabajo_referencias'),
               ('portal.producto'), ('portal.v_cotizacion'), ('portal.seq_cotizacion'), ('portal.seq_solicitud'),
               ('portal.seq_guia'), ('portal.tg_cotizacion_mismo_cliente'), ('portal.tg_despacho_mismo_cliente')) AS v (objeto);

SELECT '7 columnas de portal.trabajo' AS seccion, v.col,
       CASE WHEN COL_LENGTH('portal.trabajo', v.col) IS NOT NULL THEN 'OK' ELSE 'FALLA: no existe' END AS resultado
  FROM (VALUES ('origen'), ('referencia'), ('ticket_id'), ('titulo'), ('tareas'), ('agendado_por')) AS v (col);

SELECT '7 folio de visita' AS seccion, QUOTENAME(SCHEMA_NAME(s.schema_id)) + N'.' + QUOTENAME(s.name) AS secuencia,
       CASE WHEN EXISTS (SELECT 1 FROM sys.database_permissions p
                          WHERE p.grantee_principal_id = @rol AND p.class = 1 AND p.major_id = s.object_id
                            AND p.permission_name = 'UPDATE' AND p.state = 'G')
            THEN 'OK' ELSE 'FALLA: sin UPDATE sobre la secuencia' END AS resultado
  FROM sys.sequences s
 CROSS JOIN (SELECT d.definition FROM sys.default_constraints d
               JOIN sys.columns c ON c.object_id = d.parent_object_id AND c.column_id = d.parent_column_id
              WHERE d.parent_object_id = OBJECT_ID('tecnico.visita') AND c.name = 'folio') AS f
 WHERE CHARINDEX(QUOTENAME(s.name) COLLATE DATABASE_DEFAULT, f.definition COLLATE DATABASE_DEFAULT) > 0;

SELECT '7 bloqueo RLS' AS seccion, v.tabla, v.esperados,
       (SELECT COUNT(*) FROM sys.security_predicates pr JOIN sys.security_policies sp ON sp.object_id = pr.object_id
         WHERE sp.name = 'politica_cliente_compartida' AND sp.schema_id = SCHEMA_ID('portal')
           AND pr.target_object_id = OBJECT_ID(v.tabla) AND pr.predicate_type_desc = 'BLOCK') AS encontrados,
       CASE WHEN (SELECT COUNT(*) FROM sys.security_predicates pr JOIN sys.security_policies sp ON sp.object_id = pr.object_id
                   WHERE sp.name = 'politica_cliente_compartida' AND sp.schema_id = SCHEMA_ID('portal')
                     AND pr.target_object_id = OBJECT_ID(v.tabla) AND pr.predicate_type_desc = 'BLOCK') = v.esperados
            THEN 'OK' ELSE 'FALLA: faltan predicados de bloqueo (015)' END AS resultado
  FROM (VALUES ('tecnico.visita', 2), ('tecnico.problema', 1)) AS v (tabla, esperados);

/* ---- 8 · portal.v_ticket aísla por cliente (vía el RLS de clientes.sucursal) */
IF OBJECT_ID('portal.v_ticket') IS NULL
    SELECT '8 tickets por cliente' AS seccion, 'FALLA: no existe portal.v_ticket (014)' AS resultado;
ELSE
BEGIN
    DECLARE @res3 TABLE (ambito nvarchar(20), vista nvarchar(200), esperado bigint, obtenido bigint, estado nvarchar(200));
    DECLARE @amb3 nvarchar(20), @cli3 bigint, @vista sysname, @esp3 bigint, @obt3 bigint;
    DECLARE c8 CURSOR LOCAL FAST_FORWARD FOR
        SELECT a.ambito, a.cli, v.vista FROM (VALUES (N'cliente A', @A), (N'cliente B', @B)) AS a (ambito, cli)
         CROSS JOIN (VALUES (N'portal.v_ticket'), (N'portal.v_ticket_movimiento')) AS v (vista);
    OPEN c8; FETCH NEXT FROM c8 INTO @amb3, @cli3, @vista;
    WHILE @@FETCH_STATUS = 0
    BEGIN
        SET @sqlx = N'SELECT @n = COUNT_BIG(*) FROM ' + @vista + N' WHERE cliente_id = @c';
        EXEC sys.sp_executesql @sqlx, N'@n bigint OUTPUT, @c bigint', @n = @esp3 OUTPUT, @c = @cli3;
        -- Sin filtro en la consulta: es el RLS el que debe dejar solo las filas del cliente.
        SET @sqlx = N'EXECUTE AS USER = N''' + REPLACE(@cuenta_app, N'''', N'''''') + N'''; EXEC sp_set_session_context N''cliente_id'', @c, 0; EXEC sp_set_session_context N''es_admin'', NULL, 0;'
                  + N' SELECT @n = COUNT_BIG(*) FROM ' + @vista + N'; REVERT; EXEC sp_set_session_context N''cliente_id'', NULL, 0;';
        BEGIN TRY
            EXEC sys.sp_executesql @sqlx, N'@n bigint OUTPUT, @c bigint', @n = @obt3 OUTPUT, @c = @cli3;
            INSERT INTO @res3 VALUES (@amb3, @vista, @esp3, @obt3,
                CASE WHEN @activa2 = 0 THEN N'OMITIDA (RLS apagado: politica_cliente_compartida)' WHEN @obt3 = @esp3 THEN N'OK' ELSE N'FALLA' END);
        END TRY
        BEGIN CATCH
            REVERT;
            INSERT INTO @res3 VALUES (@amb3, @vista, @esp3, NULL, N'FALLA: ' + LEFT(ERROR_MESSAGE(), 150));
        END CATCH;
        FETCH NEXT FROM c8 INTO @amb3, @cli3, @vista;
    END;
    CLOSE c8; DEALLOCATE c8;

    SELECT '8 tickets por cliente' AS seccion, ambito, vista, esperado AS filas_esperadas, obtenido AS filas_vistas, estado AS resultado
      FROM @res3 ORDER BY ambito, vista;
END;
GO
