/* =====================================================================
   DMC Portal Clientes · migración 015 — problemas y agenda: escribir en tecnico.*
   Microsoft SQL Server 2022 · base DMC_Core

   El portal cambia estado/tipo de los problemas, agenda la visita que los
   resuelve y agenda, reprograma y cancela trabajos DIRECTO en tecnico.* (de
   sys_tecnicos), con las mismas reglas que usa sys_tecnicos. Permisos al rol
   sys_clientes_app, y solo estos (sin DELETE):

     tecnico.visita ...................... INSERT; UPDATE de estado, tecnico_id,
                                           tecnico_ayudante_id, fecha_programada,
                                           hora_programada, fecha_hasta,
                                           trabajo_solicitado
     tecnico.visita_estado_historial ..... INSERT; UPDATE de motivo, origen,
                                           usuario_id (completar la fila que deja
                                           el trigger tg_visita_cambio)
     tecnico.visita_motivo ............... INSERT
     tecnico.reagendamiento .............. INSERT
     tecnico.visita_ejecucion ............ UPDATE de hora_termino (cancelar)
     tecnico.problema .................... UPDATE de estado, tipo_codigo, resuelto_en
     tecnico.problema_historial .......... INSERT
     tecnico.problema_visita_resolucion .. INSERT; UPDATE de resultado, respondido_en
     secuencia del folio de visita ....... UPDATE (la que usa df_visita_folio; el
                                           folio V-AAAA-NNNNN lo pone la base)

   Además, sin tocar la estructura de tecnico.*:
     - agrega predicados de BLOQUEO a portal.politica_cliente_compartida: con el
       contexto de un cliente no se puede crear ni mover una visita a otro
       cliente, ni cambiar un problema ajeno. sys_tecnicos no cambia (no fija
       contexto ni es miembro del rol: la función lo deja pasar, como el filtro);
     - amplía portal.trabajo (tabla del portal) con lo que la visita no guarda:
       origen, referencia, ticket_id (sin FK a propósito), título, tareas y quién
       lo agendó; y admite el evento AGENDADO en portal.trabajo_evento.

   ¿Seguro en producción?  Sí. ALTER de dos tablas pequeñas del portal (columnas
                            NULL) y de la política RLS: segundos.
   AVISO: avisa a quien mantiene sys_tecnicos: desde aquí otra aplicación crea
          visitas y cambia problemas. Prueba después con su cuenta que sigue
          creando y reprogramando visitas.
   Requisito: migración 014 aplicada. Permiso db_owner. Es idempotente. Va en
              una transacción.

   Uso:  sqlcmd -S servidor -d DMC_Core -f 65001 -i sql/migracion-015-escritura-en-tecnico.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

USE DMC_Core;
GO

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 14)
    THROW 50015, 'Falta aplicar la migración 014 antes que esta.', 1;
IF DATABASE_PRINCIPAL_ID('sys_clientes_app') IS NULL
    THROW 50151, 'No existe el rol sys_clientes_app (migración 003).', 1;
IF OBJECT_ID('tecnico.visita', 'U') IS NULL OR OBJECT_ID('tecnico.visita_estado_historial', 'U') IS NULL
    OR OBJECT_ID('tecnico.visita_motivo', 'U') IS NULL OR OBJECT_ID('tecnico.reagendamiento', 'U') IS NULL
    OR OBJECT_ID('tecnico.visita_ejecucion', 'U') IS NULL OR OBJECT_ID('tecnico.problema', 'U') IS NULL
    OR OBJECT_ID('tecnico.problema_historial', 'U') IS NULL OR OBJECT_ID('tecnico.problema_visita_resolucion', 'U') IS NULL
    THROW 50152, 'Faltan tablas de tecnico.*: revisa la versión del esquema de sys_tecnicos.', 1;
IF OBJECT_ID('tecnico.tg_visita_cambio', 'TR') IS NULL OR OBJECT_ID('tecnico.tg_problema_cambio', 'TR') IS NULL
    THROW 50153, 'Faltan los triggers tecnico.tg_visita_cambio o tg_problema_cambio.', 1;
IF NOT EXISTS (SELECT 1 FROM sys.default_constraints d
                 JOIN sys.columns c ON c.object_id = d.parent_object_id AND c.column_id = d.parent_column_id
                WHERE d.parent_object_id = OBJECT_ID('tecnico.visita') AND c.name = 'folio')
    THROW 50154, 'tecnico.visita.folio no tiene valor por defecto: la app no sabe generar folios de visita.', 1;
IF NOT EXISTS (SELECT 1 FROM sys.security_policies WHERE name = 'politica_cliente_compartida' AND schema_id = SCHEMA_ID('portal'))
    THROW 50155, 'Falta la política portal.politica_cliente_compartida (migración 011).', 1;
GO

BEGIN TRY
BEGIN TRAN;

/* ---- Visitas ---------------------------------------------------------- */
GRANT INSERT ON tecnico.visita TO sys_clientes_app;
GRANT UPDATE (estado, tecnico_id, tecnico_ayudante_id, fecha_programada, hora_programada, fecha_hasta, trabajo_solicitado)
    ON tecnico.visita TO sys_clientes_app;
GRANT INSERT ON tecnico.visita_estado_historial TO sys_clientes_app;
GRANT UPDATE (motivo, origen, usuario_id) ON tecnico.visita_estado_historial TO sys_clientes_app;
GRANT INSERT ON tecnico.visita_motivo  TO sys_clientes_app;
GRANT INSERT ON tecnico.reagendamiento TO sys_clientes_app;
GRANT UPDATE (hora_termino) ON tecnico.visita_ejecucion TO sys_clientes_app;

/* ---- Problemas -------------------------------------------------------- */
GRANT UPDATE (estado, tipo_codigo, resuelto_en) ON tecnico.problema TO sys_clientes_app;
GRANT INSERT ON tecnico.problema_historial         TO sys_clientes_app;
GRANT INSERT ON tecnico.problema_visita_resolucion TO sys_clientes_app;
GRANT UPDATE (resultado, respondido_en) ON tecnico.problema_visita_resolucion TO sys_clientes_app;

/* ---- Folio de visita: UPDATE sobre la secuencia del DEFAULT -------------
   Con el mismo dueño (dbo) el encadenamiento de propiedad ya bastaría; se
   otorga explícito por si la secuencia tiene otro dueño. */
DECLARE @def nvarchar(max) =
    (SELECT d.definition FROM sys.default_constraints d
       JOIN sys.columns c ON c.object_id = d.parent_object_id AND c.column_id = d.parent_column_id
      WHERE d.parent_object_id = OBJECT_ID('tecnico.visita') AND c.name = 'folio');
IF @def IS NULL
    THROW 50156, 'No se puede leer la definición del folio de visita: corre el script con una cuenta db_owner.', 1;
IF @def LIKE N'%NEXT VALUE FOR%'
BEGIN
    DECLARE @g nvarchar(max) = N'';
    SELECT @g += N'GRANT UPDATE ON OBJECT::' + QUOTENAME(SCHEMA_NAME(s.schema_id)) + N'.' + QUOTENAME(s.name) + N' TO sys_clientes_app; '
      FROM sys.sequences s
     WHERE CHARINDEX(QUOTENAME(s.name), @def) > 0;   -- por nombre: el texto puede nombrar el esquema anterior
    IF @g = N''
        THROW 50157, 'No encontré la secuencia del folio de visita que nombra df_visita_folio.', 1;
    EXEC sys.sp_executesql @g;
END;

/* ---- RLS: bloqueo de escritura cruzada en lo que ahora se escribe ------- */
IF NOT EXISTS (SELECT 1 FROM sys.security_predicates pr
                 JOIN sys.security_policies sp ON sp.object_id = pr.object_id
                WHERE sp.name = 'politica_cliente_compartida' AND sp.schema_id = SCHEMA_ID('portal')
                  AND pr.target_object_id = OBJECT_ID('tecnico.visita') AND pr.predicate_type_desc = 'BLOCK')
    EXEC (N'ALTER SECURITY POLICY portal.politica_cliente_compartida
        ADD BLOCK PREDICATE portal.fn_rls_cliente(cliente_id) ON tecnico.visita AFTER INSERT,
        ADD BLOCK PREDICATE portal.fn_rls_cliente(cliente_id) ON tecnico.visita AFTER UPDATE');

IF NOT EXISTS (SELECT 1 FROM sys.security_predicates pr
                 JOIN sys.security_policies sp ON sp.object_id = pr.object_id
                WHERE sp.name = 'politica_cliente_compartida' AND sp.schema_id = SCHEMA_ID('portal')
                  AND pr.target_object_id = OBJECT_ID('tecnico.problema') AND pr.predicate_type_desc = 'BLOCK')
    EXEC (N'ALTER SECURITY POLICY portal.politica_cliente_compartida
        ADD BLOCK PREDICATE portal.fn_rls_visita(visita_id) ON tecnico.problema AFTER UPDATE');

/* ---- portal.trabajo: lo que la visita no guarda ------------------------- */
IF COL_LENGTH('portal.trabajo', 'origen') IS NULL
    ALTER TABLE portal.trabajo ADD origen varchar(4) NULL
        CONSTRAINT ck_portal_trabajo_origen CHECK (origen IN ('plan', 'cot', 'tk', 'prob'));
IF COL_LENGTH('portal.trabajo', 'referencia') IS NULL
    ALTER TABLE portal.trabajo ADD referencia nvarchar(30) NULL;   -- folio de cotización o de ticket, como se muestra
IF COL_LENGTH('portal.trabajo', 'ticket_id') IS NULL
    ALTER TABLE portal.trabajo ADD ticket_id bigint NULL;          -- tickets.ticket.id, sin FK (tabla de sys_tickets)
IF COL_LENGTH('portal.trabajo', 'titulo') IS NULL
    ALTER TABLE portal.trabajo ADD titulo nvarchar(160) NULL;
IF COL_LENGTH('portal.trabajo', 'tareas') IS NULL
    ALTER TABLE portal.trabajo ADD tareas nvarchar(2000) NULL;     -- una por línea
IF COL_LENGTH('portal.trabajo', 'agendado_por') IS NULL
    ALTER TABLE portal.trabajo ADD agendado_por bigint NULL;       -- seguridad.usuario.id (equipo DMC)

IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id = OBJECT_ID('portal.trabajo_evento')
             AND name = 'ck_portal_trabajo_evento_tipo' AND definition NOT LIKE N'%''AGENDADO''%')
    ALTER TABLE portal.trabajo_evento DROP CONSTRAINT ck_portal_trabajo_evento_tipo;
IF OBJECT_ID('portal.ck_portal_trabajo_evento_tipo', 'C') IS NULL
    ALTER TABLE portal.trabajo_evento WITH CHECK ADD CONSTRAINT ck_portal_trabajo_evento_tipo
        CHECK (tipo IN ('CONFIRMADO', 'PIDE_FECHA', 'REPROGRAMADO', 'CANCELADO', 'AGENDADO'));

/* NOT EXISTS (y no «existe uno distinto»): con el contexto de un cliente el RLS
   oculta las filas ajenas y la comprobación tiene que fallar igual. */
IF OBJECT_ID('portal.tg_trabajo_referencias', 'TR') IS NULL
    EXEC (N'CREATE TRIGGER portal.tg_trabajo_referencias ON portal.trabajo AFTER INSERT, UPDATE AS
    BEGIN
        SET NOCOUNT ON;
        IF EXISTS (SELECT 1 FROM inserted i
                    WHERE NOT EXISTS (SELECT 1 FROM tecnico.visita v WHERE v.id = i.visita_id AND v.cliente_id = i.cliente_id))
            THROW 50158, N''La visita del trabajo no existe o es de otro cliente.'', 1;
        IF EXISTS (SELECT 1 FROM inserted i
                    WHERE i.ticket_id IS NOT NULL
                      AND NOT EXISTS (SELECT 1 FROM tickets.ticket t JOIN clientes.sucursal s ON s.id = t.sucursal_id
                                       WHERE t.id = i.ticket_id AND s.cliente_id = i.cliente_id))
            THROW 50159, N''El ticket del trabajo no existe o es de otro cliente.'', 1;
    END');

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 15)
    INSERT INTO portal.schema_version (version, descripcion)
    VALUES (15, N'Problemas y agenda: escritura en tecnico.* (rol sys_clientes_app), bloqueo RLS y datos del trabajo en portal.trabajo');

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 015 aplicada.';
GO
