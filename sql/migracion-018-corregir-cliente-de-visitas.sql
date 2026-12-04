/* =====================================================================
   DMC Portal Clientes · migración 018 — corregir el cliente de las visitas
   Microsoft SQL Server 2022 · base DMC_Core

   Hay visitas cuyo tecnico.visita.cliente_id NO es el dueño de su sucursal
   (clientes.sucursal.cliente_id). En el portal, el cliente que figura en la
   visita la ve «corrupta» (la sucursal no es suya) y el dueño real de la
   sucursal no la ve. Caso conocido: V-2026-01032 (id 10932) quedó con el
   cliente 8 y su sucursal 10454 es del cliente 7. El script es genérico:
   corrige TODAS las visitas con v.cliente_id <> s.cliente_id (activas o no).

   Regla: el cliente correcto es el DUEÑO DE LA SUCURSAL.

   PASO 1 (siempre): muestra, sin cambiar nada,
       - cuántas visitas están incoherentes y su detalle (folio, fecha,
         estado, cliente actual, cliente correcto y sucursal),
       - qué filas del portal que copian el cliente de la visita se corrigen
         con ella y qué impide aplicar (debe ser 0 en «bloquea»).
   PASO 2 (solo si @aplicar = 1): lo aplica, en una transacción:
       a) crea portal.correccion_visita_cliente: registro de cada fila
          cambiada (tabla, fila, visita, cliente anterior y nuevo) para que
          migracion-018-revertir.sql pueda deshacerlo exacto;
       b) tecnico.visita.cliente_id = cliente de la sucursal (actualizado_en
          lo sella además el trigger tecnico.tg_visita_cambio);
       c) lo que el portal guarda con el cliente de la visita:
            portal.trabajo y portal.trabajo_evento (sus triggers exigen el
            mismo cliente que la visita), y los avisos de la campana
            (portal.notificacion) de esas visitas: refs vis:/prob:/tp: y
            enlaces a la visita o a su trabajo planificado. Las lecturas de
            esos avisos (portal.notificacion_lectura) son de cuentas del
            cliente anterior: se borran (quedan en el registro).
          No se tocan: los «Mis cambios» (evento 'mio', son del historial de
          quien los hizo), las hijas de la visita en tecnico.* (no tienen
          cliente_id: se aíslan por la visita) ni tickets.* (se aíslan por la
          sucursal, que ya es del cliente correcto).
          Se DETIENE si un despacho (portal.despacho) va con una de estas
          visitas: está atado a su cotización y se revisa a mano.

   RLS: como las demás migraciones, NO fija contexto. Corriendo con una
   cuenta db_owner que no es miembro de sys_clientes_app y sin contexto,
   portal.fn_rls_cliente deja ver y escribir todo. Si la sesión trae un
   contexto o es del rol de la app, el script se detiene (vería solo parte).

   ¿Seguro en producción?  Sí, pero modifica datos: 1 visita hoy (y sus filas
                            del portal). Demora segundos.
   Requisito: migración 017 aplicada. Permiso db_owner.
   Es idempotente: lo ya corregido no aparece en el paso 1 ni se vuelve a tocar.

   Uso:  1) corre así para SOLO ver el paso 1:
            sqlcmd -S servidor -d DMC_Core -f 65001 -i sql/migracion-018-corregir-cliente-de-visitas.sql
         2) revisa el resultado; si está bien, cambia @aplicar a 1 y vuelve a correrlo.
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;   -- portal.notificacion tiene un índice filtrado
SET ANSI_NULLS ON;
GO

USE DMC_Core;
GO

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 17)
    THROW 50018, 'Falta aplicar la migración 017 antes que esta.', 1;
IF SESSION_CONTEXT(N'cliente_id') IS NOT NULL OR SESSION_CONTEXT(N'es_admin') IS NOT NULL
    OR SESSION_CONTEXT(N'modo') IS NOT NULL OR ISNULL(IS_MEMBER(N'sys_clientes_app'), 0) = 1
    THROW 50181, 'La sesión trae contexto del portal o es del rol sys_clientes_app: el RLS ocultaría filas. Córrelo con una cuenta db_owner en una sesión nueva.', 1;
GO

DECLARE @aplicar bit = 0;   -- ← 1 = aplicar los cambios; 0 = solo mostrar qué tocaría

/* Visitas incoherentes y avisos de la campana que van con ellas. */
DECLARE @v TABLE (
    visita_id         bigint      NOT NULL PRIMARY KEY,
    folio             varchar(16) NOT NULL,
    cliente_anterior  bigint      NOT NULL,
    cliente_nuevo     bigint      NOT NULL
);
INSERT INTO @v (visita_id, folio, cliente_anterior, cliente_nuevo)
SELECT v.id, v.folio, v.cliente_id, s.cliente_id
  FROM tecnico.visita v
  JOIN clientes.sucursal s ON s.id = v.sucursal_id
 WHERE v.cliente_id <> s.cliente_id;

DECLARE @n TABLE (
    notificacion_id   bigint NOT NULL PRIMARY KEY,
    visita_id         bigint NOT NULL,
    cliente_nuevo     bigint NOT NULL
);
INSERT INTO @n (notificacion_id, visita_id, cliente_nuevo)
SELECT n.id, x.visita_id, x.cliente_nuevo
  FROM portal.notificacion n
  JOIN @v x ON x.cliente_anterior = n.cliente_id
 WHERE n.evento <> 'mio'
   AND (n.ref IN (CONCAT('vis:', x.folio), CONCAT('prob:', x.folio), CONCAT('tp:', x.visita_id))
        OR n.enlace IN (CONCAT('/portal/visitas/', x.folio),
                        CONCAT('/portal/trabajos-planificados?id=', x.visita_id),
                        CONCAT('/panel/trabajos-planificados?id=', x.visita_id)));

/* ---- PASO 1: SELECT previo (nunca cambia nada) ----------------------- */
SELECT '1 visitas con cliente distinto al de su sucursal' AS que,
       (SELECT COUNT(*) FROM @v) AS filas_que_toca,
       (SELECT COUNT(*) FROM @v x JOIN tecnico.visita v ON v.id = x.visita_id WHERE v.activo = 1) AS activas;

SELECT '1 visitas: detalle' AS que,
       v.id AS visita_id, v.folio, v.fecha_programada AS fecha, v.estado, v.activo,
       x.cliente_anterior AS cliente_actual_id, ca.nombre_fantasia AS cliente_actual,
       x.cliente_nuevo AS cliente_correcto_id, cn.nombre_fantasia AS cliente_correcto,
       v.sucursal_id, s.nombre AS sucursal
  FROM @v x
  JOIN tecnico.visita v     ON v.id = x.visita_id
  JOIN clientes.sucursal s  ON s.id = v.sucursal_id
  JOIN clientes.cliente ca  ON ca.id = x.cliente_anterior
  JOIN clientes.cliente cn  ON cn.id = x.cliente_nuevo
 ORDER BY v.fecha_programada, v.id;

SELECT '1 filas del portal que se corrigen con la visita' AS que, t.tabla, t.filas, t.bloquea
  FROM (
    SELECT 'portal.trabajo' AS tabla,
           (SELECT COUNT(*) FROM portal.trabajo t JOIN @v x ON x.visita_id = t.visita_id WHERE t.cliente_id <> x.cliente_nuevo) AS filas, 0 AS bloquea, 1 AS orden
    UNION ALL
    SELECT 'portal.trabajo_evento',
           (SELECT COUNT(*) FROM portal.trabajo_evento e JOIN @v x ON x.visita_id = e.visita_id WHERE e.cliente_id <> x.cliente_nuevo), 0, 2
    UNION ALL
    SELECT 'portal.notificacion (avisos de la visita)', (SELECT COUNT(*) FROM @n), 0, 3
    UNION ALL
    SELECT 'portal.notificacion_lectura (se borran)',
           (SELECT COUNT(*) FROM portal.notificacion_lectura l JOIN @n y ON y.notificacion_id = l.notificacion_id), 0, 4
    UNION ALL
    -- Bloquean: el despacho va atado a su cotización (otro cliente); y un aviso igual ya anotado al cliente correcto.
    SELECT 'portal.despacho (bloquea: revisar a mano)', 0,
           (SELECT COUNT(*) FROM portal.despacho d JOIN @v x ON x.visita_id = d.visita_id WHERE d.cliente_id <> x.cliente_nuevo), 5
    UNION ALL
    SELECT 'portal.notificacion (bloquea: aviso repetido en el cliente correcto)', 0,
           (SELECT COUNT(*) FROM @n y
              JOIN portal.notificacion n  ON n.id = y.notificacion_id
              JOIN portal.notificacion n2 ON n2.cliente_id = y.cliente_nuevo AND n2.destino = n.destino
                                         AND n2.evento = n.evento AND n2.ref = n.ref
             WHERE n.ref IS NOT NULL), 6
  ) t
 ORDER BY t.orden;

IF @aplicar = 0
BEGIN
    PRINT 'Solo vista previa: no se cambió nada. Cambia @aplicar a 1 para aplicar.';
    RETURN;
END;

IF EXISTS (SELECT 1 FROM portal.despacho d JOIN @v x ON x.visita_id = d.visita_id WHERE d.cliente_id <> x.cliente_nuevo)
    THROW 50182, 'Un despacho va con una visita a corregir: su cotización es del otro cliente. Revísalo a mano antes de seguir.', 1;
IF EXISTS (SELECT 1 FROM @n y
             JOIN portal.notificacion n  ON n.id = y.notificacion_id
             JOIN portal.notificacion n2 ON n2.cliente_id = y.cliente_nuevo AND n2.destino = n.destino
                                        AND n2.evento = n.evento AND n2.ref = n.ref
            WHERE n.ref IS NOT NULL)
    THROW 50183, 'El cliente correcto ya tiene un aviso igual al que se movería: revisa portal.notificacion antes de seguir.', 1;

/* ---- PASO 2: aplicar -------------------------------------------------- */
BEGIN TRY
BEGIN TRAN;

/* a) Registro para el revertir. Solo auditoría: la app no lo usa. La 003 da a
      sys_clientes_app SELECT sobre TODO el esquema portal, así que se le niega
      explícito (guarda ids de cuentas y de clientes distintos); sin GRANT de
      escritura ni RLS. Sin CHECK ni llaves foráneas: se llena con OUTPUT INTO,
      que no las admite en la tabla destino. */
IF OBJECT_ID('portal.correccion_visita_cliente', 'U') IS NULL
    CREATE TABLE portal.correccion_visita_cliente (
        id                bigint        IDENTITY(1, 1) NOT NULL CONSTRAINT pk_portal_correccion_visita_cliente PRIMARY KEY,
        -- tecnico.visita | portal.trabajo | portal.trabajo_evento | portal.notificacion | portal.notificacion_lectura
        tabla             varchar(40)   NOT NULL,
        fila_id           bigint        NOT NULL,   -- id de la fila; en visita y trabajo, el visita_id; en lectura, el notificacion_id
        visita_id         bigint        NOT NULL,
        cliente_anterior  bigint        NOT NULL,
        cliente_nuevo     bigint        NULL,       -- NULL en notificacion_lectura: se borró
        cuenta_tipo       char(1)       NULL,       -- solo notificacion_lectura (para reponerla)
        cuenta_id         bigint        NULL,
        leida_en          datetime2(0)  NULL,
        corregido_en      datetime2(0)  NOT NULL CONSTRAINT df_portal_correccion_visita_cliente_en DEFAULT (SYSDATETIME()),
        INDEX ix_portal_correccion_visita_cliente_visita (visita_id)
    );

IF DATABASE_PRINCIPAL_ID('sys_clientes_app') IS NOT NULL
    DENY SELECT ON portal.correccion_visita_cliente TO sys_clientes_app;

/* b) Lecturas de los avisos que se mueven: son de cuentas del cliente anterior
      y su llave (notificacion_id, cliente_id) impediría mover el aviso. */
DELETE l
OUTPUT 'portal.notificacion_lectura', deleted.notificacion_id, y.visita_id, deleted.cliente_id, NULL,
       deleted.cuenta_tipo, deleted.cuenta_id, deleted.leida_en
  INTO portal.correccion_visita_cliente (tabla, fila_id, visita_id, cliente_anterior, cliente_nuevo, cuenta_tipo, cuenta_id, leida_en)
  FROM portal.notificacion_lectura l
  JOIN @n y ON y.notificacion_id = l.notificacion_id;

/* c) La visita (primero: los triggers de portal.trabajo comparan con ella). */
UPDATE v
   SET cliente_id     = s.cliente_id,
       actualizado_en = SYSDATETIME()
OUTPUT 'tecnico.visita', inserted.id, inserted.id, deleted.cliente_id, inserted.cliente_id
  INTO portal.correccion_visita_cliente (tabla, fila_id, visita_id, cliente_anterior, cliente_nuevo)
  FROM tecnico.visita v
  JOIN @v x                ON x.visita_id = v.id
  JOIN clientes.sucursal s ON s.id = v.sucursal_id
 WHERE v.cliente_id <> s.cliente_id;

/* d) Trabajo planificado 1:1 con la visita y su historial (en ese orden:
      el trigger del evento compara con el trabajo). */
UPDATE t
   SET cliente_id = v.cliente_id
OUTPUT 'portal.trabajo', inserted.visita_id, inserted.visita_id, deleted.cliente_id, inserted.cliente_id
  INTO portal.correccion_visita_cliente (tabla, fila_id, visita_id, cliente_anterior, cliente_nuevo)
  FROM portal.trabajo t
  JOIN @v x             ON x.visita_id = t.visita_id
  JOIN tecnico.visita v ON v.id = t.visita_id
 WHERE t.cliente_id <> v.cliente_id;

UPDATE e
   SET cliente_id = t.cliente_id
OUTPUT 'portal.trabajo_evento', inserted.id, inserted.visita_id, deleted.cliente_id, inserted.cliente_id
  INTO portal.correccion_visita_cliente (tabla, fila_id, visita_id, cliente_anterior, cliente_nuevo)
  FROM portal.trabajo_evento e
  JOIN @v x             ON x.visita_id = e.visita_id
  JOIN portal.trabajo t ON t.visita_id = e.visita_id
 WHERE e.cliente_id <> t.cliente_id;

/* e) Avisos de la campana de esas visitas. */
UPDATE n
   SET cliente_id = y.cliente_nuevo
OUTPUT 'portal.notificacion', inserted.id, y.visita_id, deleted.cliente_id, inserted.cliente_id
  INTO portal.correccion_visita_cliente (tabla, fila_id, visita_id, cliente_anterior, cliente_nuevo)
  FROM portal.notificacion n
  JOIN @n y ON y.notificacion_id = n.id
 WHERE n.cliente_id <> y.cliente_nuevo;

-- Comprobación: nada puede quedar incoherente.
IF EXISTS (SELECT 1 FROM tecnico.visita v JOIN clientes.sucursal s ON s.id = v.sucursal_id WHERE v.cliente_id <> s.cliente_id)
    THROW 50184, 'Quedaron visitas con un cliente distinto al de su sucursal: se deshace todo.', 1;
IF EXISTS (SELECT 1 FROM portal.trabajo t JOIN tecnico.visita v ON v.id = t.visita_id WHERE t.cliente_id <> v.cliente_id)
    OR EXISTS (SELECT 1 FROM portal.trabajo_evento e JOIN portal.trabajo t ON t.visita_id = e.visita_id WHERE e.cliente_id <> t.cliente_id)
    THROW 50184, 'Quedaron trabajos planificados con otro cliente que su visita: se deshace todo.', 1;

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 18)
    INSERT INTO portal.schema_version (version, descripcion)
    VALUES (18, N'Corrige tecnico.visita.cliente_id al dueño de la sucursal (y sus filas del portal); registro en portal.correccion_visita_cliente');

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;

/* ---- Verificación (debe dar 0 en las dos primeras) -------------------- */
SELECT '2 verificación' AS que,
       (SELECT COUNT(*) FROM tecnico.visita v JOIN clientes.sucursal s ON s.id = v.sucursal_id
         WHERE v.cliente_id <> s.cliente_id) AS visitas_incoherentes,
       (SELECT COUNT(*) FROM portal.trabajo t JOIN tecnico.visita v ON v.id = t.visita_id
         WHERE t.cliente_id <> v.cliente_id) AS trabajos_incoherentes,
       (SELECT COUNT(*) FROM portal.correccion_visita_cliente) AS filas_en_el_registro;

SELECT '2 registro' AS que, r.tabla, COUNT(*) AS filas
  FROM portal.correccion_visita_cliente r
 GROUP BY r.tabla
 ORDER BY r.tabla;

PRINT 'Migración 018 aplicada.';
GO
