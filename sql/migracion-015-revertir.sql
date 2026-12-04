/* =====================================================================
   DMC Portal Clientes · revierte la migración 015 — escritura en tecnico.*
   Quita al rol sys_clientes_app los permisos de escritura sobre tecnico.*,
   quita los predicados de bloqueo que agregó a la política compartida, deja
   portal.trabajo y portal.trabajo_evento como en la 008 y quita la fila de
   versión 15.

   Las visitas, historiales y cambios de problemas hechos desde el portal se
   quedan en tecnico.* (son datos reales).

   SEGURIDAD: si portal.trabajo tiene datos en las columnas nuevas o hay eventos
   AGENDADO, el script SE DETIENE (respáldalos o pon @forzar = 1).
   Revierte antes las migraciones posteriores (016 en adelante).

   Va en una transacción. Es idempotente.
   Uso:  sqlcmd -S servidor -d DMC_Core -f 65001 -i sql/migracion-015-revertir.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

USE DMC_Core;
GO

DECLARE @forzar bit = 0;   -- ← 1 = borrar aunque haya datos (irreversible)

BEGIN TRY
BEGIN TRAN;

IF EXISTS (SELECT 1 FROM portal.schema_version WHERE version > 15)
    THROW 50150, 'Hay migraciones posteriores a la 015 aplicadas: revierte primero esas.', 1;

IF @forzar = 0
BEGIN
    DECLARE @filas bigint = 0, @n bigint;
    IF COL_LENGTH('portal.trabajo', 'origen') IS NOT NULL
    BEGIN
        -- SQL dinámico: si las columnas ya no existen, el lote debe compilar igual.
        EXEC sys.sp_executesql N'SELECT @n = COUNT_BIG(*) FROM portal.trabajo
             WHERE origen IS NOT NULL OR referencia IS NOT NULL OR ticket_id IS NOT NULL
                OR titulo IS NOT NULL OR tareas IS NOT NULL OR agendado_por IS NOT NULL', N'@n bigint OUTPUT', @n = @n OUTPUT;
        SET @filas += @n;
    END;
    IF OBJECT_ID('portal.trabajo_evento', 'U') IS NOT NULL
        SELECT @filas += COUNT_BIG(*) FROM portal.trabajo_evento WHERE tipo = 'AGENDADO';
    IF @filas > 0
        THROW 50160, 'portal.trabajo tiene datos que la 015 agregó: respáldalos o pon @forzar = 1 para borrarlos.', 1;
END;

/* ---- portal.trabajo como en la 008 ------------------------------------ */
DROP TRIGGER IF EXISTS portal.tg_trabajo_referencias;

DELETE FROM portal.trabajo_evento WHERE tipo = 'AGENDADO';
IF OBJECT_ID('portal.ck_portal_trabajo_evento_tipo', 'C') IS NOT NULL
    ALTER TABLE portal.trabajo_evento DROP CONSTRAINT ck_portal_trabajo_evento_tipo;
ALTER TABLE portal.trabajo_evento WITH CHECK ADD CONSTRAINT ck_portal_trabajo_evento_tipo
    CHECK (tipo IN ('CONFIRMADO', 'PIDE_FECHA', 'REPROGRAMADO', 'CANCELADO'));

IF OBJECT_ID('portal.ck_portal_trabajo_origen', 'C') IS NOT NULL
    ALTER TABLE portal.trabajo DROP CONSTRAINT ck_portal_trabajo_origen;
ALTER TABLE portal.trabajo DROP COLUMN IF EXISTS origen, referencia, ticket_id, titulo, tareas, agendado_por;

/* ---- RLS: fuera los bloqueos ------------------------------------------ */
IF EXISTS (SELECT 1 FROM sys.security_predicates pr
             JOIN sys.security_policies sp ON sp.object_id = pr.object_id
            WHERE sp.name = 'politica_cliente_compartida' AND sp.schema_id = SCHEMA_ID('portal')
              AND pr.target_object_id = OBJECT_ID('tecnico.visita') AND pr.predicate_type_desc = 'BLOCK')
    EXEC (N'ALTER SECURITY POLICY portal.politica_cliente_compartida
        DROP BLOCK PREDICATE ON tecnico.visita AFTER INSERT,
        DROP BLOCK PREDICATE ON tecnico.visita AFTER UPDATE');
IF EXISTS (SELECT 1 FROM sys.security_predicates pr
             JOIN sys.security_policies sp ON sp.object_id = pr.object_id
            WHERE sp.name = 'politica_cliente_compartida' AND sp.schema_id = SCHEMA_ID('portal')
              AND pr.target_object_id = OBJECT_ID('tecnico.problema') AND pr.predicate_type_desc = 'BLOCK')
    EXEC (N'ALTER SECURITY POLICY portal.politica_cliente_compartida
        DROP BLOCK PREDICATE ON tecnico.problema AFTER UPDATE');

/* ---- Permisos --------------------------------------------------------- */
IF DATABASE_PRINCIPAL_ID('sys_clientes_app') IS NOT NULL
BEGIN
    REVOKE INSERT ON tecnico.visita FROM sys_clientes_app;
    REVOKE UPDATE (estado, tecnico_id, tecnico_ayudante_id, fecha_programada, hora_programada, fecha_hasta, trabajo_solicitado)
        ON tecnico.visita FROM sys_clientes_app;
    REVOKE INSERT ON tecnico.visita_estado_historial FROM sys_clientes_app;
    REVOKE UPDATE (motivo, origen, usuario_id) ON tecnico.visita_estado_historial FROM sys_clientes_app;
    REVOKE INSERT ON tecnico.visita_motivo  FROM sys_clientes_app;
    REVOKE INSERT ON tecnico.reagendamiento FROM sys_clientes_app;
    REVOKE UPDATE (hora_termino) ON tecnico.visita_ejecucion FROM sys_clientes_app;
    REVOKE UPDATE (estado, tipo_codigo, resuelto_en) ON tecnico.problema FROM sys_clientes_app;
    REVOKE INSERT ON tecnico.problema_historial         FROM sys_clientes_app;
    REVOKE INSERT ON tecnico.problema_visita_resolucion FROM sys_clientes_app;
    REVOKE UPDATE (resultado, respondido_en) ON tecnico.problema_visita_resolucion FROM sys_clientes_app;

    DECLARE @def nvarchar(max) =
        (SELECT d.definition FROM sys.default_constraints d
           JOIN sys.columns c ON c.object_id = d.parent_object_id AND c.column_id = d.parent_column_id
          WHERE d.parent_object_id = OBJECT_ID('tecnico.visita') AND c.name = 'folio');
    DECLARE @g nvarchar(max) = N'';
    SELECT @g += N'REVOKE UPDATE ON OBJECT::' + QUOTENAME(SCHEMA_NAME(s.schema_id)) + N'.' + QUOTENAME(s.name) + N' FROM sys_clientes_app; '
      FROM sys.sequences s
     WHERE CHARINDEX(QUOTENAME(s.name), @def) > 0;   -- por nombre: el texto puede nombrar el esquema anterior
    IF @g <> N'' EXEC sys.sp_executesql @g;
END;

DELETE FROM portal.schema_version WHERE version = 15;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 015 revertida.';
GO
