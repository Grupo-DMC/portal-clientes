/* =====================================================================
   DMC Portal Clientes · migración 010 — backfill: cuentas y fotos que ya existen
   Microsoft SQL Server 2022 · base DMC_Core

   Llena los datos multicliente de lo que YA existe en producción. Es el único
   script que toca filas existentes, por eso va aparte y muestra primero qué va
   a tocar.

   PASO 1 (siempre): muestra, sin cambiar nada,
       - cuántas cuentas de seguridad.usuario_cliente no tienen su fila en
         portal.cuenta y de qué cliente son (solo ids, sin correos),
       - cuántas fotos de perfil no tienen cliente_id,
       - qué quedaría SIN cliente (debe ser 0 en las dos).
   PASO 2 (solo si @aplicar = 1): lo aplica, en una transacción:
       a) portal.cuenta para cada cuenta existente, con el rol «Administrador
          del cliente» (r-adm) y alcance todo. Es EXACTAMENTE lo que ven hoy:
          el portal actual no tiene roles y cada cuenta ve todo su cliente. Si
          alguna debe ser jefe de zona o de tienda, se cambia después desde
          Cuentas del portal (panel) — revisa la lista del paso 1.
       b) seguridad.usuario_cliente_foto.cliente_id: se agrega, se rellena
          desde la cuenta, pasa a NOT NULL, con llave foránea e índice.
          Un trigger INSTEAD OF INSERT lo completa solo, así la app actual (que
          inserta sin cliente_id) no se rompe aunque se publique después.

   ¿Seguro en producción?  Sí, pero modifica datos: 15 cuentas y 1 foto hoy.
                            Demora segundos. Bloquea usuario_cliente_foto
                            mientras se altera (tabla de 1 fila).
   Requisito: migración 009 aplicada. Idempotente: lo ya llenado no se toca.

   Uso:  1) corre así para SOLO ver el paso 1:
            sqlcmd -S servidor -d DMC_Core -i sql/migracion-010-backfill-cuentas-existentes.sql
         2) revisa el resultado; si está bien, cambia @aplicar a 1 y vuelve a correrlo.
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

USE DMC_Core;
GO

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 9)
    THROW 50010, 'Falta aplicar la migración 009 antes que esta.', 1;
GO

DECLARE @aplicar bit = 1;   -- ← 1 = aplicar los cambios; 0 = solo mostrar qué tocaría

/* ---- PASO 1: SELECT previo (nunca cambia nada) ----------------------- */
SELECT '1 cuentas por completar' AS que,
       (SELECT COUNT(*) FROM seguridad.usuario_cliente u WHERE NOT EXISTS (SELECT 1 FROM portal.cuenta c WHERE c.cuenta_id = u.id)) AS filas_que_toca,
       (SELECT COUNT(*) FROM seguridad.usuario_cliente u WHERE u.cliente_id IS NULL) AS quedarian_sin_cliente,
       (SELECT COUNT(*) FROM seguridad.usuario_cliente u WHERE NOT EXISTS (SELECT 1 FROM portal.rol r WHERE r.cliente_id = u.cliente_id AND r.codigo = 'r-adm')) AS sin_rol_adm;

SELECT '1 cuentas: detalle' AS que, u.id AS cuenta_id, u.cliente_id, u.activo
  FROM seguridad.usuario_cliente u
 WHERE NOT EXISTS (SELECT 1 FROM portal.cuenta c WHERE c.cuenta_id = u.id)
 ORDER BY u.cliente_id, u.id;

-- La columna puede no existir todavía: se cuenta con SQL dinámico para que compile igual.
DECLARE @fotos int;
IF COL_LENGTH('seguridad.usuario_cliente_foto', 'cliente_id') IS NULL
    SELECT @fotos = COUNT(*) FROM seguridad.usuario_cliente_foto;
ELSE
    EXEC sp_executesql N'SELECT @n = COUNT(*) FROM seguridad.usuario_cliente_foto WHERE cliente_id IS NULL', N'@n int OUTPUT', @n = @fotos OUTPUT;

SELECT '1 fotos sin cliente_id' AS que, @fotos AS filas_que_toca,
       (SELECT COUNT(*) FROM seguridad.usuario_cliente_foto f
         WHERE NOT EXISTS (SELECT 1 FROM seguridad.usuario_cliente u WHERE u.id = f.usuario_cliente_id)) AS quedarian_sin_cliente;

IF @aplicar = 0
BEGIN
    PRINT 'Solo vista previa: no se cambió nada. Cambia @aplicar a 1 para aplicar.';
    RETURN;
END;

IF EXISTS (SELECT 1 FROM seguridad.usuario_cliente u WHERE NOT EXISTS (SELECT 1 FROM portal.rol r WHERE r.cliente_id = u.cliente_id AND r.codigo = 'r-adm'))
    THROW 50101, 'Hay cuentas de un cliente sin roles base: vuelve a correr la migración 009.', 1;
IF EXISTS (SELECT 1 FROM seguridad.usuario_cliente_foto f WHERE NOT EXISTS (SELECT 1 FROM seguridad.usuario_cliente u WHERE u.id = f.usuario_cliente_id))
    THROW 50102, 'Hay fotos de perfil sin cuenta: no se puede deducir su cliente. Revísalas antes de seguir.', 1;

/* ---- PASO 2: aplicar -------------------------------------------------- */
BEGIN TRY
BEGIN TRAN;

-- a) portal.cuenta para cada cuenta existente (rol Administrador, alcance todo = lo que ven hoy).
INSERT INTO portal.cuenta (cuenta_id, cliente_id, rol_id, alcance_tipo, creada_por_dmc, creada_por)
SELECT u.id, u.cliente_id, r.id, 'todo', 1, N'Migración 010'
  FROM seguridad.usuario_cliente u
  JOIN portal.rol r ON r.cliente_id = u.cliente_id AND r.codigo = 'r-adm'
 WHERE NOT EXISTS (SELECT 1 FROM portal.cuenta c WHERE c.cuenta_id = u.id);

-- b) cliente_id en la foto de perfil.
IF COL_LENGTH('seguridad.usuario_cliente_foto', 'cliente_id') IS NULL
    EXEC (N'ALTER TABLE seguridad.usuario_cliente_foto ADD cliente_id bigint NULL');

EXEC (N'UPDATE f SET cliente_id = u.cliente_id
          FROM seguridad.usuario_cliente_foto f
          JOIN seguridad.usuario_cliente u ON u.id = f.usuario_cliente_id
         WHERE f.cliente_id IS NULL');

IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('seguridad.usuario_cliente_foto') AND name = 'cliente_id' AND is_nullable = 1)
    EXEC (N'ALTER TABLE seguridad.usuario_cliente_foto ALTER COLUMN cliente_id bigint NOT NULL');

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_usuario_cliente_foto_cliente')
    EXEC (N'ALTER TABLE seguridad.usuario_cliente_foto ADD CONSTRAINT fk_usuario_cliente_foto_cliente FOREIGN KEY (cliente_id) REFERENCES clientes.cliente (id)');

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_usuario_cliente_foto_cliente' AND object_id = OBJECT_ID('seguridad.usuario_cliente_foto'))
    EXEC (N'CREATE INDEX ix_usuario_cliente_foto_cliente ON seguridad.usuario_cliente_foto (cliente_id)');

-- La app actual inserta sin cliente_id: el trigger lo completa desde la cuenta.
IF OBJECT_ID('seguridad.tg_usuario_cliente_foto_cliente', 'TR') IS NULL
    EXEC (N'CREATE TRIGGER seguridad.tg_usuario_cliente_foto_cliente ON seguridad.usuario_cliente_foto INSTEAD OF INSERT AS
    BEGIN
        SET NOCOUNT ON;
        INSERT INTO seguridad.usuario_cliente_foto (usuario_cliente_id, cliente_id, mime, contenido, actualizado_en)
        SELECT i.usuario_cliente_id, u.cliente_id, i.mime, i.contenido, COALESCE(i.actualizado_en, SYSDATETIME())
          FROM inserted i
          JOIN seguridad.usuario_cliente u ON u.id = i.usuario_cliente_id;
    END');

-- Comprobación: nada puede quedar sin cliente.
IF EXISTS (SELECT 1 FROM seguridad.usuario_cliente u WHERE NOT EXISTS (SELECT 1 FROM portal.cuenta c WHERE c.cuenta_id = u.id))
    THROW 50103, 'Quedaron cuentas sin portal.cuenta: se deshace todo.', 1;

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 10)
    INSERT INTO portal.schema_version (version, descripcion)
    VALUES (10, N'Multicliente: backfill de portal.cuenta y cliente_id en la foto de perfil');

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;

PRINT 'Migración 010 aplicada.';
GO
