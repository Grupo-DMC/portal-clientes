/* =====================================================================
   DMC Portal Clientes · migración 008 — trabajos planificados (lo que decide el cliente)
   Microsoft SQL Server 2022 · base DMC_Core

   Un trabajo planificado ES una tecnico.visita con estado PROGRAMADA (decisión
   D3 del plan). Lo que la visita no guarda —si el cliente la confirmó, si pidió
   otra fecha y por qué— va aquí, 1:1 con la visita. Nunca se agregan columnas a
   tecnico.visita (es de sys_tecnicos).

     portal.trabajo .......... una fila por visita sobre la que el cliente hizo algo.
                                Sin fila = «DMC propone la fecha» (espera confirmación).
     portal.trabajo_evento ... historial: confirmó, pidió otra fecha, DMC la reprogramó.

   Aislamiento: el cliente_id de la fila DEBE ser el de la visita (un trigger lo
   comprueba) y lleva llave foránea a clientes.cliente e índice.

   ¿Seguro en producción?  Sí: solo crea tablas nuevas. Segundos.
   Aviso: la llave foránea hacia tecnico.visita impide borrarla/recrearla con
          DROP TABLE (p. ej. con migracion/reconstruir.ps1). Ver sql/LEEME.md.
   Requisito: migración 007 aplicada. Es idempotente. Va en una transacción.

   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/migracion-008-trabajos-planificados.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

USE DMC_Core;
GO

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 7)
    THROW 50008, 'Falta aplicar la migración 007 antes que esta.', 1;
GO

BEGIN TRY
BEGIN TRAN;

IF OBJECT_ID('portal.trabajo', 'U') IS NULL
    CREATE TABLE portal.trabajo (
        visita_id       bigint         NOT NULL CONSTRAINT pk_portal_trabajo PRIMARY KEY
            CONSTRAINT fk_portal_trabajo_visita REFERENCES tecnico.visita (id),
        cliente_id      bigint         NOT NULL CONSTRAINT fk_portal_trabajo_cliente REFERENCES clientes.cliente (id),
        estado          varchar(4)     NOT NULL CONSTRAINT df_portal_trabajo_estado DEFAULT ('prop')
            CONSTRAINT ck_portal_trabajo_estado CHECK (estado IN ('prop', 'conf', 'repr')),
        duracion_min    smallint       NULL CONSTRAINT ck_portal_trabajo_duracion CHECK (duracion_min IS NULL OR duracion_min BETWEEN 15 AND 1440),
        confirmado_en   datetime2(0)   NULL,
        confirmado_por  bigint         NULL,    -- seguridad.usuario_cliente.id
        pedido_fecha    date           NULL,
        pedido_motivo   nvarchar(300)  NULL,
        pedido_en       datetime2(0)   NULL,
        pedido_por      bigint         NULL,    -- seguridad.usuario_cliente.id
        actualizado_en  datetime2(0)   NOT NULL CONSTRAINT df_portal_trabajo_actualizado DEFAULT (SYSDATETIME()),
        CONSTRAINT ck_portal_trabajo_repr CHECK (estado <> 'repr' OR (pedido_fecha IS NOT NULL AND pedido_motivo IS NOT NULL)),
        INDEX ix_portal_trabajo_cliente (cliente_id, estado)
    );

IF OBJECT_ID('portal.trabajo_evento', 'U') IS NULL
    CREATE TABLE portal.trabajo_evento (
        id          bigint         IDENTITY(1, 1) NOT NULL CONSTRAINT pk_portal_trabajo_evento PRIMARY KEY,
        visita_id   bigint         NOT NULL CONSTRAINT fk_portal_trabajo_evento_trabajo REFERENCES portal.trabajo (visita_id) ON DELETE CASCADE,
        cliente_id  bigint         NOT NULL CONSTRAINT fk_portal_trabajo_evento_cliente REFERENCES clientes.cliente (id),
        tipo        varchar(14)    NOT NULL CONSTRAINT ck_portal_trabajo_evento_tipo CHECK (tipo IN ('CONFIRMADO', 'PIDE_FECHA', 'REPROGRAMADO', 'CANCELADO')),
        texto       nvarchar(300)  NOT NULL CONSTRAINT df_portal_trabajo_evento_texto DEFAULT (N''),
        actor       nvarchar(120)  NULL,
        creado_en   datetime2(0)   NOT NULL CONSTRAINT df_portal_trabajo_evento_creado DEFAULT (SYSDATETIME()),
        INDEX ix_portal_trabajo_evento_visita (visita_id, creado_en),
        INDEX ix_portal_trabajo_evento_cliente (cliente_id)
    );

IF OBJECT_ID('portal.tg_trabajo_mismo_cliente', 'TR') IS NULL
    EXEC (N'CREATE TRIGGER portal.tg_trabajo_mismo_cliente ON portal.trabajo AFTER INSERT, UPDATE AS
    BEGIN
        SET NOCOUNT ON;
        IF EXISTS (SELECT 1 FROM inserted i JOIN tecnico.visita v ON v.id = i.visita_id WHERE v.cliente_id <> i.cliente_id)
            THROW 50081, N''La visita pertenece a otro cliente: portal.trabajo.cliente_id debe coincidir con tecnico.visita.cliente_id.'', 1;
    END');

IF OBJECT_ID('portal.tg_trabajo_evento_mismo_cliente', 'TR') IS NULL
    EXEC (N'CREATE TRIGGER portal.tg_trabajo_evento_mismo_cliente ON portal.trabajo_evento AFTER INSERT, UPDATE AS
    BEGIN
        SET NOCOUNT ON;
        IF EXISTS (SELECT 1 FROM inserted i JOIN portal.trabajo t ON t.visita_id = i.visita_id WHERE t.cliente_id <> i.cliente_id)
            THROW 50082, N''El evento pertenece a otro cliente que su trabajo.'', 1;
    END');

GRANT SELECT, INSERT, UPDATE ON portal.trabajo        TO sys_clientes_app;
GRANT SELECT, INSERT         ON portal.trabajo_evento TO sys_clientes_app;

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 8)
    INSERT INTO portal.schema_version (version, descripcion)
    VALUES (8, N'Multicliente: trabajos planificados 1:1 con tecnico.visita (portal.trabajo, trabajo_evento)');

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 008 aplicada.';
GO
