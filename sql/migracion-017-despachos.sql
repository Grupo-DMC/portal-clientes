/* =====================================================================
   DMC Portal Clientes · migración 017 — despachos
   Microsoft SQL Server 2022 · base DMC_Core

   Un despacho nace cuando se aprueba una cotización que tiene productos (los
   servicios no se despachan). Mientras no se integre el sistema antiguo, vive
   aquí:

     portal.despacho ........... la guía: estado prep → prog → ruta → entr,
                                 fecha y franja, transporte, seguimiento, quién
                                 recibió, conformidad del cliente y el problema
                                 que haya reportado. visita_id cuando lo lleva
                                 el técnico el día del trabajo. Una guía por
                                 cotización.
     portal.despacho_item ...... copia de los productos despachados.
     portal.despacho_evento .... historial.
     portal.sp_folio_guia ...... guía ÚNICA GLOBAL: GD-NNNNNN (secuencia).

   RUT de quien recibe: se guarda COMPLETO en recibio_rut y la app lo entrega
   enmascarado (salvo «Mostrar RUT completos», auditado). Ninguna consulta
   debe devolverlo completo por defecto.

   Aislamiento: cliente_id NOT NULL + llave foránea + índice, atado a la
   cotización por (cotizacion_id, cliente_id), triggers «mismo cliente» y RLS
   en portal.politica_cliente_portal. Sin DELETE para la app.

   AVISO: la llave foránea hacia tecnico.visita impide borrarla/recrearla con
          DROP TABLE. Ver sql/LEEME.md.
   ¿Seguro en producción?  Sí: solo crea objetos nuevos del portal.
   Requisito: migración 016 aplicada. Permiso db_owner. Es idempotente. Va en
              una transacción.

   Uso:  sqlcmd -S servidor -d DMC_Core -f 65001 -i sql/migracion-017-despachos.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

USE DMC_Core;
GO

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 16)
    THROW 50017, 'Falta aplicar la migración 016 antes que esta.', 1;
IF DATABASE_PRINCIPAL_ID('sys_clientes_app') IS NULL
    THROW 50171, 'No existe el rol sys_clientes_app (migración 003).', 1;
GO

BEGIN TRY
BEGIN TRAN;

IF OBJECT_ID('portal.despacho', 'U') IS NULL
    CREATE TABLE portal.despacho (
        id                    bigint         IDENTITY(1, 1) NOT NULL CONSTRAINT pk_portal_despacho PRIMARY KEY,
        cliente_id            bigint         NOT NULL CONSTRAINT fk_portal_despacho_cliente REFERENCES clientes.cliente (id),
        guia                  varchar(16)    NOT NULL CONSTRAINT uq_portal_despacho_guia UNIQUE,
        cotizacion_id         bigint         NOT NULL,
        sucursal_id           bigint         NULL CONSTRAINT fk_portal_despacho_sucursal REFERENCES clientes.sucursal (id),
        estado                varchar(4)     NOT NULL CONSTRAINT df_portal_despacho_estado DEFAULT ('prep')
            CONSTRAINT ck_portal_despacho_estado CHECK (estado IN ('prep', 'prog', 'ruta', 'entr')),
        fecha                 datetime2(0)   NULL,    -- inicio de la ventana; al entregar, la hora de entrega
        franja                nvarchar(60)   NOT NULL CONSTRAINT df_portal_despacho_franja DEFAULT (N''),
        transporte            nvarchar(40)   NOT NULL CONSTRAINT df_portal_despacho_transporte DEFAULT (N''),
        seguimiento           varchar(20)    NOT NULL CONSTRAINT df_portal_despacho_seguimiento DEFAULT (''),
        visita_id             bigint         NULL CONSTRAINT fk_portal_despacho_visita REFERENCES tecnico.visita (id),
        agendado_en           datetime2(0)   NULL,
        salio_en              datetime2(0)   NULL,
        entregado_en          datetime2(0)   NULL,
        recibio_nombre        nvarchar(120)  NULL,
        recibio_rut           varchar(12)    NULL,    -- completo; se enmascara al leer
        conforme              bit            NULL,    -- NULL = el cliente aún no confirma
        conforme_en           datetime2(0)   NULL,
        conforme_cuenta_id    bigint         NULL,    -- seguridad.usuario_cliente.id
        problema_tipo         nvarchar(60)   NULL,
        problema_detalle      nvarchar(1000) NULL,
        problema_en           datetime2(0)   NULL,
        problema_por          nvarchar(160)  NULL,
        problema_resuelto_en  datetime2(0)   NULL,
        problema_nota         nvarchar(500)  NULL,
        creado_en             datetime2(0)   NOT NULL CONSTRAINT df_portal_despacho_creado DEFAULT (SYSDATETIME()),
        actualizado_en        datetime2(0)   NOT NULL CONSTRAINT df_portal_despacho_actualizado DEFAULT (SYSDATETIME()),
        CONSTRAINT fk_portal_despacho_cotizacion FOREIGN KEY (cotizacion_id, cliente_id) REFERENCES portal.cotizacion (id, cliente_id),
        CONSTRAINT uq_portal_despacho_cotizacion UNIQUE (cotizacion_id),
        CONSTRAINT uq_portal_despacho_id_cliente UNIQUE (id, cliente_id),
        CONSTRAINT ck_portal_despacho_fecha CHECK (estado = 'prep' OR fecha IS NOT NULL),
        CONSTRAINT ck_portal_despacho_entrega CHECK (estado <> 'entr' OR (entregado_en IS NOT NULL AND recibio_nombre IS NOT NULL)),
        CONSTRAINT ck_portal_despacho_conforme CHECK (conforme IS NULL OR estado = 'entr'),
        CONSTRAINT ck_portal_despacho_problema CHECK (conforme IS NULL OR conforme = 1
            OR (problema_tipo IS NOT NULL AND problema_detalle IS NOT NULL AND problema_en IS NOT NULL)),
        CONSTRAINT ck_portal_despacho_resuelto CHECK (problema_resuelto_en IS NULL OR (problema_en IS NOT NULL AND problema_nota IS NOT NULL)),
        INDEX ix_portal_despacho_cliente (cliente_id, estado),
        INDEX ix_portal_despacho_sucursal (sucursal_id),
        INDEX ix_portal_despacho_visita (visita_id)
    );

IF OBJECT_ID('portal.despacho_item', 'U') IS NULL
    CREATE TABLE portal.despacho_item (
        id           bigint         IDENTITY(1, 1) NOT NULL CONSTRAINT pk_portal_despacho_item PRIMARY KEY,
        despacho_id  bigint         NOT NULL,
        cliente_id   bigint         NOT NULL CONSTRAINT fk_portal_despacho_item_cliente REFERENCES clientes.cliente (id),
        orden        smallint       NOT NULL,
        codigo       varchar(20)    NOT NULL,
        descripcion  nvarchar(200)  NOT NULL,
        cantidad     int            NOT NULL CONSTRAINT ck_portal_despacho_item_cant CHECK (cantidad > 0),
        precio       int            NOT NULL CONSTRAINT ck_portal_despacho_item_precio CHECK (precio >= 0),
        descuento    decimal(5, 2)  NOT NULL CONSTRAINT df_portal_despacho_item_dsc DEFAULT (0)
            CONSTRAINT ck_portal_despacho_item_dsc CHECK (descuento BETWEEN 0 AND 50),
        CONSTRAINT uq_portal_despacho_item_orden UNIQUE (despacho_id, orden),
        CONSTRAINT fk_portal_despacho_item_desp FOREIGN KEY (despacho_id, cliente_id)
            REFERENCES portal.despacho (id, cliente_id) ON DELETE CASCADE,
        INDEX ix_portal_despacho_item_cliente (cliente_id)
    );

IF OBJECT_ID('portal.despacho_evento', 'U') IS NULL
    CREATE TABLE portal.despacho_evento (
        id           bigint         IDENTITY(1, 1) NOT NULL CONSTRAINT pk_portal_despacho_evento PRIMARY KEY,
        despacho_id  bigint         NOT NULL,
        cliente_id   bigint         NOT NULL CONSTRAINT fk_portal_despacho_evento_cliente REFERENCES clientes.cliente (id),
        tipo         varchar(12)    NOT NULL CONSTRAINT ck_portal_despacho_evento_tipo CHECK (tipo IN
            ('CREADO', 'AGENDADO', 'REAGENDADO', 'EN_RUTA', 'ENTREGADO', 'CONFORME', 'PROBLEMA', 'RESUELTO')),
        texto        nvarchar(1000) NOT NULL CONSTRAINT df_portal_despacho_evento_texto DEFAULT (N''),
        actor        nvarchar(160)  NULL,
        actor_tipo   char(1)        NULL CONSTRAINT ck_portal_despacho_evento_atipo CHECK (actor_tipo IN ('C', 'E')),
        actor_id     bigint         NULL,
        creado_en    datetime2(0)   NOT NULL CONSTRAINT df_portal_despacho_evento_creado DEFAULT (SYSDATETIME()),
        CONSTRAINT fk_portal_despacho_evento_desp FOREIGN KEY (despacho_id, cliente_id)
            REFERENCES portal.despacho (id, cliente_id) ON DELETE CASCADE,
        INDEX ix_portal_despacho_evento_desp (despacho_id, creado_en),
        INDEX ix_portal_despacho_evento_cliente (cliente_id)
    );

/* NOT EXISTS: con el contexto de un cliente el RLS oculta lo ajeno y la
   comprobación tiene que fallar igual. */
IF OBJECT_ID('portal.tg_despacho_mismo_cliente', 'TR') IS NULL
    EXEC (N'CREATE TRIGGER portal.tg_despacho_mismo_cliente ON portal.despacho AFTER INSERT, UPDATE AS
    BEGIN
        SET NOCOUNT ON;
        IF EXISTS (SELECT 1 FROM inserted i
                    WHERE i.sucursal_id IS NOT NULL
                      AND NOT EXISTS (SELECT 1 FROM clientes.sucursal s WHERE s.id = i.sucursal_id AND s.cliente_id = i.cliente_id))
            THROW 50172, N''La sucursal del despacho no existe o es de otro cliente.'', 1;
        IF EXISTS (SELECT 1 FROM inserted i
                    WHERE i.visita_id IS NOT NULL
                      AND NOT EXISTS (SELECT 1 FROM tecnico.visita v WHERE v.id = i.visita_id AND v.cliente_id = i.cliente_id))
            THROW 50173, N''La visita del despacho no existe o es de otro cliente.'', 1;
    END');

IF OBJECT_ID('portal.seq_guia', 'SO') IS NULL
    EXEC (N'CREATE SEQUENCE portal.seq_guia AS int START WITH 1 INCREMENT BY 1 NO CACHE');

IF OBJECT_ID('portal.sp_folio_guia', 'P') IS NULL
    EXEC (N'CREATE PROCEDURE portal.sp_folio_guia @guia varchar(16) OUTPUT AS
    BEGIN
        SET NOCOUNT ON;
        DECLARE @n int = NEXT VALUE FOR portal.seq_guia;
        SET @guia = CONCAT(''GD-'', FORMAT(@n, ''000000''));
    END');

GRANT SELECT, INSERT, UPDATE ON portal.despacho        TO sys_clientes_app;
GRANT SELECT, INSERT         ON portal.despacho_item   TO sys_clientes_app;
GRANT SELECT, INSERT         ON portal.despacho_evento TO sys_clientes_app;
GRANT EXECUTE                ON portal.sp_folio_guia   TO sys_clientes_app;

IF NOT EXISTS (SELECT 1 FROM sys.security_predicates pr
                 JOIN sys.security_policies sp ON sp.object_id = pr.object_id
                WHERE sp.name = 'politica_cliente_portal' AND sp.schema_id = SCHEMA_ID('portal')
                  AND pr.target_object_id = OBJECT_ID('portal.despacho'))
    EXEC (N'ALTER SECURITY POLICY portal.politica_cliente_portal
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.despacho,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.despacho AFTER INSERT,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.despacho AFTER UPDATE,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.despacho_item,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.despacho_item AFTER INSERT,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.despacho_evento,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.despacho_evento AFTER INSERT');

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 17)
    INSERT INTO portal.schema_version (version, descripcion)
    VALUES (17, N'Despachos: portal.despacho, despacho_item, despacho_evento y guía global');

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 017 aplicada.';
GO
