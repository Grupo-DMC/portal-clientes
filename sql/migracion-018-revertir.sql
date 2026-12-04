/* =====================================================================
   DMC Portal Clientes · revierte la migración 018 — corregir el cliente de las visitas
   Desde portal.correccion_visita_cliente, deja cada fila como estaba:
   - tecnico.visita, portal.trabajo, portal.trabajo_evento y portal.notificacion
     vuelven a su cliente anterior (solo si siguen con el que puso la 018:
     lo que alguien cambió después no se pisa);
   - repone las lecturas de avisos que borró la 018. Las lecturas que el
     cliente nuevo hizo después sobre esos avisos se borran (son de sus
     cuentas y la llave del aviso no deja moverlo con ellas).
   - Borra portal.correccion_visita_cliente y quita la fila de versión 18.

   OJO: deja otra vez las visitas con un cliente distinto al de su sucursal
   (el estado anterior a la 018). Si después de la 018 se crearon trabajos,
   eventos o despachos del cliente nuevo sobre esas visitas, el script SE
   DETIENE: quedarían con otro cliente que su visita; revísalos a mano. Los
   avisos que la campana anotó después al cliente nuevo no se tocan.

   Revierte antes las migraciones posteriores (019 en adelante).
   Va en una transacción. Es idempotente.
   Uso:  sqlcmd -S servidor -d DMC_Core -f 65001 -i sql/migracion-018-revertir.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;   -- portal.notificacion tiene un índice filtrado
SET ANSI_NULLS ON;
GO

USE DMC_Core;
GO

IF SESSION_CONTEXT(N'cliente_id') IS NOT NULL OR SESSION_CONTEXT(N'es_admin') IS NOT NULL
    OR SESSION_CONTEXT(N'modo') IS NOT NULL OR ISNULL(IS_MEMBER(N'sys_clientes_app'), 0) = 1
    THROW 50185, 'La sesión trae contexto del portal o es del rol sys_clientes_app: el RLS ocultaría filas. Córrelo con una cuenta db_owner en una sesión nueva.', 1;
GO

BEGIN TRY
BEGIN TRAN;

IF EXISTS (SELECT 1 FROM portal.schema_version WHERE version > 18)
    THROW 50186, 'Hay migraciones posteriores a la 018 aplicadas: revierte primero esas.', 1;

-- SQL dinámico: la tabla del registro puede no existir (ya revertida) y el lote debe compilar igual.
IF OBJECT_ID('portal.correccion_visita_cliente', 'U') IS NOT NULL
    EXEC (N'
    -- Lo que se va a restaurar (solo informa).
    SELECT ''revertir 018'' AS que, r.tabla, COUNT(*) AS filas
      FROM portal.correccion_visita_cliente r
     GROUP BY r.tabla
     ORDER BY r.tabla;

    -- 1) Lecturas hechas después por el cliente nuevo sobre los avisos movidos.
    DELETE l
      FROM portal.notificacion_lectura l
      JOIN portal.correccion_visita_cliente r ON r.tabla = ''portal.notificacion'' AND r.fila_id = l.notificacion_id
     WHERE l.cliente_id = r.cliente_nuevo;

    -- 2) La visita (primero: los triggers de portal.trabajo comparan con ella).
    UPDATE v SET cliente_id = r.cliente_anterior, actualizado_en = SYSDATETIME()
      FROM tecnico.visita v
      JOIN portal.correccion_visita_cliente r ON r.tabla = ''tecnico.visita'' AND r.fila_id = v.id
     WHERE v.cliente_id = r.cliente_nuevo;

    -- 3) Trabajo y su historial, en ese orden.
    UPDATE t SET cliente_id = r.cliente_anterior
      FROM portal.trabajo t
      JOIN portal.correccion_visita_cliente r ON r.tabla = ''portal.trabajo'' AND r.fila_id = t.visita_id
     WHERE t.cliente_id = r.cliente_nuevo;

    UPDATE e SET cliente_id = r.cliente_anterior
      FROM portal.trabajo_evento e
      JOIN portal.correccion_visita_cliente r ON r.tabla = ''portal.trabajo_evento'' AND r.fila_id = e.id
     WHERE e.cliente_id = r.cliente_nuevo;

    -- 4) Avisos de la campana y sus lecturas originales.
    UPDATE n SET cliente_id = r.cliente_anterior
      FROM portal.notificacion n
      JOIN portal.correccion_visita_cliente r ON r.tabla = ''portal.notificacion'' AND r.fila_id = n.id
     WHERE n.cliente_id = r.cliente_nuevo;

    INSERT INTO portal.notificacion_lectura (notificacion_id, cliente_id, cuenta_tipo, cuenta_id, leida_en)
    SELECT r.fila_id, r.cliente_anterior, r.cuenta_tipo, r.cuenta_id, r.leida_en
      FROM portal.correccion_visita_cliente r
      JOIN portal.notificacion n ON n.id = r.fila_id AND n.cliente_id = r.cliente_anterior
     WHERE r.tabla = ''portal.notificacion_lectura''
       AND NOT EXISTS (SELECT 1 FROM portal.notificacion_lectura l
                        WHERE l.notificacion_id = r.fila_id AND l.cuenta_tipo = r.cuenta_tipo AND l.cuenta_id = r.cuenta_id);

    -- Comprobación: nada del portal puede quedar con otro cliente que su visita.
    IF EXISTS (SELECT 1 FROM portal.trabajo t JOIN tecnico.visita v ON v.id = t.visita_id
                WHERE t.cliente_id <> v.cliente_id
                  AND t.visita_id IN (SELECT visita_id FROM portal.correccion_visita_cliente))
        OR EXISTS (SELECT 1 FROM portal.trabajo_evento e JOIN portal.trabajo t ON t.visita_id = e.visita_id
                    WHERE e.cliente_id <> t.cliente_id
                      AND e.visita_id IN (SELECT visita_id FROM portal.correccion_visita_cliente))
        OR EXISTS (SELECT 1 FROM portal.despacho d JOIN tecnico.visita v ON v.id = d.visita_id
                    WHERE d.cliente_id <> v.cliente_id
                      AND d.visita_id IN (SELECT visita_id FROM portal.correccion_visita_cliente))
        THROW 50187, ''Después de la 018 se crearon trabajos, eventos o despachos del cliente nuevo sobre estas visitas: revísalos a mano. No se revirtió nada.'', 1;
    ');

DROP TABLE IF EXISTS portal.correccion_visita_cliente;

DELETE FROM portal.schema_version WHERE version = 18;

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 018 revertida.';
GO
