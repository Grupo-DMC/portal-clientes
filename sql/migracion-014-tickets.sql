/* =====================================================================
   DMC Portal Clientes · migración 014 — tickets directo en tickets.* (sys_tickets)
   Microsoft SQL Server 2022 · base DMC_Core

   El portal y el panel crean y gestionan los tickets en las tablas de
   sys_tickets. Hoy la cuenta de la app (dmc_app_portal) puede hacerlo solo
   porque sys_tickets le dio permisos SUELTOS (su 002 y 003): la 004 ya mostró
   que eso se pierde o se repone sin que nadie lo note. Aquí quedan escritos en
   el rol sys_clientes_app, con lo mismo que usa sys_tickets:

     Lectura ............ SELECT en el esquema tickets (menos
                          credencial_local.secreto_cifrado, que sigue negado).
     tickets.ticket ............ INSERT, UPDATE
     tickets.ticket_adjunto .... INSERT, UPDATE
     tickets.ticket_evento ..... INSERT  (historial: solo se agrega)
     tickets.ticket_comentario . INSERT  (historial: solo se agrega)
     tickets.ticket_tipo ....... INSERT
     tickets.sp_siguiente_folio_ticket . EXECUTE  (folio TKT-AAAA-NNNN)

   Sin DELETE. No se altera NINGUNA tabla de tickets.* ni se les pone RLS
   (sys_tickets no declara es_admin y dejaría de ver sus propios datos). El
   aislamiento por cliente va por dos vistas del portal, que llevan cliente_id
   (sale de clientes.sucursal) y heredan el RLS de esa tabla (013):

     portal.v_ticket ............. un ticket con todo resuelto para pintarlo.
     portal.v_ticket_movimiento .. línea de tiempo que PUEDE VER EL CLIENTE:
                                   eventos (menos los de tipo 'nota', que solo
                                   acompañan a un comentario y podrían ser
                                   internos) + comentarios con interno = 0.

   OJO: tickets.ticket no tiene cliente_id ni RLS. Toda lectura de un cliente
   pasa por estas vistas (o une con clientes.sucursal) y filtra cliente_id.

   ¿Seguro en producción?  Sí: solo agrega permisos y dos vistas.
   Requisito: migración 013 aplicada y el esquema tickets de sys_tickets con sus
              scripts 001 a 004 (columnas solucion, desde, ticket_anterior_id y
              tabla ticket_tipo). Permiso db_owner.
   Es idempotente. Va en una transacción.

   Uso:  sqlcmd -S servidor -d DMC_Core -f 65001 -i sql/migracion-014-tickets.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

USE DMC_Core;
GO

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 13)
    THROW 50014, 'Falta aplicar la migración 013 antes que esta.', 1;
IF DATABASE_PRINCIPAL_ID('sys_clientes_app') IS NULL
    THROW 50141, 'No existe el rol sys_clientes_app (migración 003).', 1;
IF OBJECT_ID('tickets.ticket', 'U') IS NULL OR OBJECT_ID('tickets.ticket_evento', 'U') IS NULL
    OR OBJECT_ID('tickets.ticket_comentario', 'U') IS NULL OR OBJECT_ID('tickets.ticket_adjunto', 'U') IS NULL
    THROW 50142, 'Faltan las tablas de tickets.*: aplica antes los scripts de sys_tickets.', 1;
IF OBJECT_ID('tickets.ticket_tipo', 'U') IS NULL OR COL_LENGTH('tickets.ticket', 'solucion') IS NULL
    OR COL_LENGTH('tickets.ticket', 'desde') IS NULL OR COL_LENGTH('tickets.ticket', 'ticket_anterior_id') IS NULL
    THROW 50143, 'Faltan tickets.ticket_tipo o las columnas solucion/desde/ticket_anterior_id: aplica antes sys_tickets 003 y 004.', 1;
IF OBJECT_ID('tickets.sp_siguiente_folio_ticket', 'P') IS NULL
    THROW 50144, 'Falta tickets.sp_siguiente_folio_ticket (sys_tickets 001).', 1;
GO

BEGIN TRY
BEGIN TRAN;

GRANT SELECT ON SCHEMA::tickets TO sys_clientes_app;
IF OBJECT_ID('tickets.credencial_local', 'U') IS NOT NULL
    DENY SELECT ON tickets.credencial_local (secreto_cifrado) TO sys_clientes_app;

GRANT INSERT, UPDATE ON tickets.ticket            TO sys_clientes_app;
GRANT INSERT, UPDATE ON tickets.ticket_adjunto    TO sys_clientes_app;
GRANT INSERT         ON tickets.ticket_evento     TO sys_clientes_app;
GRANT INSERT         ON tickets.ticket_comentario TO sys_clientes_app;
GRANT INSERT         ON tickets.ticket_tipo       TO sys_clientes_app;
GRANT EXECUTE        ON tickets.sp_siguiente_folio_ticket TO sys_clientes_app;

/* ---- Vistas del portal ------------------------------------------------
   Sin SCHEMABINDING a propósito: no deben impedir que sys_tickets recree sus
   tablas. CREATE OR ALTER exige ser la primera sentencia: va en EXEC. */
EXEC (N'CREATE OR ALTER VIEW portal.v_ticket AS
SELECT t.id, t.folio, s.cliente_id, t.sucursal_id, s.nombre AS sucursal,
       t.equipo_id, e.serie AS equipo_serie, e.modelo_codigo AS equipo_modelo, e.ubicacion AS equipo_ubicacion,
       t.tipo_falla_codigo, tf.nombre AS tipo_falla,
       -- Todas las fallas marcadas, la principal primero (códigos separados por coma).
       ISNULL((SELECT STRING_AGG(CAST(tt.tipo_falla_codigo AS varchar(max)), '','') WITHIN GROUP (ORDER BY tt.orden)
                 FROM tickets.ticket_tipo tt WHERE tt.ticket_id = t.id), t.tipo_falla_codigo) AS tipos,
       t.subcategoria_id, sc.nombre AS subcategoria,
       t.prioridad_codigo, pr.nombre AS prioridad, pr.sla_horas,
       t.estado_codigo, es.nombre AS estado, es.abierto,
       t.descripcion, t.desde, t.ctx_enciende, t.ctx_alarma, t.ctx_reinicio, t.ctx_obras,
       t.contacto_nombre, t.contacto_cargo, t.contacto_telefono, t.contacto_horario,
       t.tecnico_id, tec.nombre_completo AS tecnico,
       t.visita_id, v.folio AS visita_folio,
       t.creado_por, t.creado_por_cliente,
       COALESCE(uc.nombre, u.nombre, N''Grupo DMC'') AS creado_por_nombre,
       t.creado_en, t.actualizado_en, t.asignado_en,
       (SELECT MIN(ev.creado_en) FROM tickets.ticket_evento ev WHERE ev.ticket_id = t.id AND ev.tipo = ''visita'') AS en_tienda_en,
       t.resuelto_en, t.cerrado_en, t.solucion, t.valoracion, t.valorado_en,
       t.ticket_anterior_id, ant.folio AS anterior_folio,
       -- No cuenta los adjuntos de notas internas.
       (SELECT COUNT(*) FROM tickets.ticket_adjunto a
          LEFT JOIN tickets.ticket_comentario c ON c.id = a.comentario_id
         WHERE a.ticket_id = t.id AND a.activo = 1 AND ISNULL(c.interno, 0) = 0) AS adjuntos
  FROM tickets.ticket t
  JOIN clientes.sucursal s                    ON s.id = t.sucursal_id
  JOIN tickets.catalogo_tipo_falla tf         ON tf.codigo = t.tipo_falla_codigo
  JOIN tickets.catalogo_prioridad pr          ON pr.codigo = t.prioridad_codigo
  JOIN tickets.catalogo_estado es             ON es.codigo = t.estado_codigo
  LEFT JOIN tickets.catalogo_subcategoria sc  ON sc.id = t.subcategoria_id
  LEFT JOIN tickets.equipo e                  ON e.id = t.equipo_id
  LEFT JOIN tecnico.tecnico tec               ON tec.id = t.tecnico_id
  LEFT JOIN tecnico.visita v                  ON v.id = t.visita_id
  LEFT JOIN seguridad.usuario_cliente uc      ON uc.id = t.creado_por_cliente
  LEFT JOIN seguridad.usuario u               ON u.id = t.creado_por
  LEFT JOIN tickets.ticket ant                ON ant.id = t.ticket_anterior_id
 WHERE t.activo = 1');

EXEC (N'CREATE OR ALTER VIEW portal.v_ticket_movimiento AS
SELECT ev.ticket_id, t.folio, s.cliente_id, t.sucursal_id,
       CAST(''evento'' AS varchar(10)) AS clase, ev.id AS origen_id,
       CAST(ev.tipo AS varchar(10)) AS tipo,
       CAST(ev.titulo AS nvarchar(2000)) AS texto,
       ev.autor,
       CAST(CASE WHEN ev.usuario_cliente_id IS NOT NULL THEN ''CLIENTE''
                 WHEN ev.usuario_id IS NOT NULL THEN ''SOPORTE_DMC''
                 ELSE ''SISTEMA'' END AS varchar(12)) AS autor_origen,
       ev.usuario_id AS autor_usuario_id, ev.usuario_cliente_id AS autor_cliente_id,
       ev.creado_en
  FROM tickets.ticket_evento ev
  JOIN tickets.ticket t     ON t.id = ev.ticket_id AND t.activo = 1
  JOIN clientes.sucursal s  ON s.id = t.sucursal_id
 WHERE ev.tipo <> ''nota''
UNION ALL
SELECT c.ticket_id, t.folio, s.cliente_id, t.sucursal_id,
       CAST(''comentario'' AS varchar(10)), c.id,
       CAST(''comentario'' AS varchar(10)),
       c.texto,
       c.autor_nombre,
       CAST(c.origen AS varchar(12)),
       c.autor_usuario_id, c.autor_cliente_id,
       c.creado_en
  FROM tickets.ticket_comentario c
  JOIN tickets.ticket t     ON t.id = c.ticket_id AND t.activo = 1
  JOIN clientes.sucursal s  ON s.id = t.sucursal_id
 WHERE c.interno = 0');

-- El rol ya lee todo el esquema portal (003): las vistas no necesitan GRANT propio.

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 14)
    INSERT INTO portal.schema_version (version, descripcion)
    VALUES (14, N'Tickets: permisos de tickets.* en el rol sys_clientes_app y vistas portal.v_ticket, v_ticket_movimiento');

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 014 aplicada.';
GO
