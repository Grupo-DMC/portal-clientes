/* =====================================================================
   DMC Portal Clientes · migración 016 — cotizaciones
   Microsoft SQL Server 2022 · base DMC_Core

   El sistema antiguo de cotizaciones (dmc_old) no es visible para el portal y
   se integra después. Mientras, las cotizaciones nacen aquí:

     portal.producto .............. catálogo que usa «Nueva cotización». Maestro
                                    de DMC, sin cliente_id. NACE VACÍO: no se
                                    cargan datos de ejemplo (ver sql/LEEME.md).
     portal.cotizacion ............ cotizaciones y solicitudes del cliente (una
                                    solicitud es una fila con estado 'sol'; al
                                    cotizarla, esa misma fila recibe folio COT
                                    y pasa a 'pend').
     portal.cotizacion_item ....... líneas, con copia de código, descripción y
                                    precio (cambiar el catálogo no cambia lo ya
                                    cotizado). Descuento máximo 50 %.
     portal.cotizacion_evento ..... historial: preguntas, recordatorios,
                                    extensiones, aprobación, rechazo…
     portal.sp_folio_cotizacion ... folio ÚNICO GLOBAL: COT-AAAA-NNNN (o
                                    SOL-AAAA-NNNN). Usa dos secuencias, no
                                    portal.sp_siguiente_folio (que es por
                                    cliente y repetiría folios entre clientes).
     portal.v_cotizacion .......... la cotización con estado vigente ('venc' no
                                    se guarda: es 'pend' con vence < hoy) y
                                    totales (IVA 19 %).

   Ejecutivo = una cuenta del equipo (seguridad.usuario), con copia de nombre y
   correo. Estados guardados: sol, pend, aprob, rech, anul, desc (solicitud
   descartada: no se borra, se oculta). Sin DELETE para la app.

   Aislamiento: cliente_id NOT NULL + llave foránea + índice, hijas atadas por
   (cotizacion_id, cliente_id), trigger «mismo cliente» y RLS en
   portal.politica_cliente_portal.

   ¿Seguro en producción?  Sí: solo crea objetos nuevos del portal.
   Requisito: migración 015 aplicada. Permiso db_owner. Es idempotente. Va en
              una transacción.

   Uso:  sqlcmd -S servidor -d DMC_Core -f 65001 -i sql/migracion-016-cotizaciones.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

USE DMC_Core;
GO

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 15)
    THROW 50016, 'Falta aplicar la migración 015 antes que esta.', 1;
IF DATABASE_PRINCIPAL_ID('sys_clientes_app') IS NULL
    THROW 50161, 'No existe el rol sys_clientes_app (migración 003).', 1;
IF NOT EXISTS (SELECT 1 FROM sys.security_policies WHERE name = 'politica_cliente_portal' AND schema_id = SCHEMA_ID('portal'))
    THROW 50162, 'Falta la política portal.politica_cliente_portal (migración 011).', 1;
GO

BEGIN TRY
BEGIN TRAN;

/* ---- Catálogo ---------------------------------------------------------- */
IF OBJECT_ID('portal.producto', 'U') IS NULL
    CREATE TABLE portal.producto (
        id              bigint         IDENTITY(1, 1) NOT NULL CONSTRAINT pk_portal_producto PRIMARY KEY,
        codigo          varchar(20)    NOT NULL CONSTRAINT uq_portal_producto_codigo UNIQUE,
        nombre          nvarchar(200)  NOT NULL,
        unidad          nvarchar(20)   NOT NULL CONSTRAINT df_portal_producto_unidad DEFAULT (N'unidad'),
        precio          int            NOT NULL CONSTRAINT ck_portal_producto_precio CHECK (precio >= 0),   -- neto, pesos
        servicio        bit            NOT NULL CONSTRAINT df_portal_producto_servicio DEFAULT (0),          -- 1 = no se despacha
        activo          bit            NOT NULL CONSTRAINT df_portal_producto_activo DEFAULT (1),
        creado_en       datetime2(0)   NOT NULL CONSTRAINT df_portal_producto_creado DEFAULT (SYSDATETIME()),
        actualizado_en  datetime2(0)   NOT NULL CONSTRAINT df_portal_producto_actualizado DEFAULT (SYSDATETIME())
    );

/* ---- Cotización y solicitud ------------------------------------------- */
IF OBJECT_ID('portal.cotizacion', 'U') IS NULL
    CREATE TABLE portal.cotizacion (
        id                   bigint         IDENTITY(1, 1) NOT NULL CONSTRAINT pk_portal_cotizacion PRIMARY KEY,
        cliente_id           bigint         NOT NULL CONSTRAINT fk_portal_cotizacion_cliente REFERENCES clientes.cliente (id),
        folio                varchar(16)    NOT NULL CONSTRAINT uq_portal_cotizacion_folio UNIQUE
            CONSTRAINT ck_portal_cotizacion_folio CHECK (folio LIKE 'COT-[0-9][0-9][0-9][0-9]-%' OR folio LIKE 'SOL-[0-9][0-9][0-9][0-9]-%'),
        sucursal_id          bigint         NULL CONSTRAINT fk_portal_cotizacion_sucursal REFERENCES clientes.sucursal (id),
        titulo               nvarchar(160)  NOT NULL,
        estado               varchar(5)     NOT NULL CONSTRAINT df_portal_cotizacion_estado DEFAULT ('pend')
            CONSTRAINT ck_portal_cotizacion_estado CHECK (estado IN ('sol', 'pend', 'aprob', 'rech', 'anul', 'desc')),
        emitida_en           datetime2(0)   NULL,
        vence                date           NULL,
        ejecutivo_id         bigint         NULL CONSTRAINT fk_portal_cotizacion_ejecutivo REFERENCES seguridad.usuario (id),
        ejecutivo_nombre     nvarchar(120)  NOT NULL CONSTRAINT df_portal_cotizacion_ejnombre DEFAULT (N''),
        ejecutivo_correo     nvarchar(160)  NOT NULL CONSTRAINT df_portal_cotizacion_ejcorreo DEFAULT (N''),
        observaciones        nvarchar(1000) NOT NULL CONSTRAINT df_portal_cotizacion_obs DEFAULT (N''),
        -- Aprobación (la hace el cliente, o DMC la registra con «cómo aprobó»).
        aprobada_en          datetime2(0)   NULL,
        aprobada_por         nvarchar(200)  NULL,
        aprobada_cuenta_id   bigint         NULL,    -- seguridad.usuario_cliente.id si aprobó en el portal
        aprobacion_via       nvarchar(30)   NULL,    -- «Orden de compra», «Correo», «Teléfono» (registro de DMC)
        oc                   varchar(20)    NULL CONSTRAINT ck_portal_cotizacion_oc
            CHECK (oc IS NULL OR (LEN(oc) >= 3 AND oc NOT LIKE '%[^A-Za-z0-9-]%')),
        horario              nvarchar(80)   NULL,    -- horario de recepción que pidió el cliente
        rechazada_en         datetime2(0)   NULL,
        rechazada_por        nvarchar(120)  NULL,
        rechazo_motivo       nvarchar(60)   NULL,
        rechazo_comentario   nvarchar(500)  NULL,
        anulada_en           datetime2(0)   NULL,
        anulada_por          nvarchar(160)  NULL,
        recordada_en         datetime2(0)   NULL,
        descartada_en        datetime2(0)   NULL,
        -- Lo que pidió el cliente (solicitud). Se conserva después de cotizarla.
        sol_folio            varchar(16)    NULL,    -- SOL-AAAA-NNNN original
        sol_que              nvarchar(300)  NULL,    -- opciones marcadas, separadas por «|»
        sol_detalle          nvarchar(1000) NULL,
        sol_cuando           nvarchar(60)   NULL,
        sol_por              nvarchar(160)  NULL,
        sol_cuenta_id        bigint         NULL,    -- seguridad.usuario_cliente.id
        sol_en               datetime2(0)   NULL,
        creado_por_usuario   bigint         NULL,    -- seguridad.usuario.id si la creó DMC
        creado_en            datetime2(0)   NOT NULL CONSTRAINT df_portal_cotizacion_creado DEFAULT (SYSDATETIME()),
        actualizado_en       datetime2(0)   NOT NULL CONSTRAINT df_portal_cotizacion_actualizado DEFAULT (SYSDATETIME()),
        CONSTRAINT ck_portal_cotizacion_sol CHECK (estado <> 'sol'
            OR (sucursal_id IS NOT NULL AND sol_detalle IS NOT NULL AND sol_que IS NOT NULL AND sol_en IS NOT NULL)),
        CONSTRAINT ck_portal_cotizacion_emitida CHECK (estado IN ('sol', 'desc') OR (emitida_en IS NOT NULL AND vence IS NOT NULL)),
        CONSTRAINT ck_portal_cotizacion_aprob CHECK (estado <> 'aprob' OR (aprobada_en IS NOT NULL AND aprobada_por IS NOT NULL)),
        CONSTRAINT ck_portal_cotizacion_rech CHECK (estado <> 'rech' OR (rechazada_en IS NOT NULL AND rechazo_motivo IS NOT NULL)),
        CONSTRAINT ck_portal_cotizacion_anul CHECK (estado <> 'anul' OR anulada_en IS NOT NULL),
        CONSTRAINT ck_portal_cotizacion_desc CHECK (estado <> 'desc' OR descartada_en IS NOT NULL),
        CONSTRAINT uq_portal_cotizacion_id_cliente UNIQUE (id, cliente_id),   -- destino de las FK compuestas
        INDEX ix_portal_cotizacion_cliente (cliente_id, estado),
        INDEX ix_portal_cotizacion_sucursal (sucursal_id)
    );

IF OBJECT_ID('portal.cotizacion_item', 'U') IS NULL
    CREATE TABLE portal.cotizacion_item (
        id             bigint         IDENTITY(1, 1) NOT NULL CONSTRAINT pk_portal_cotizacion_item PRIMARY KEY,
        cotizacion_id  bigint         NOT NULL,
        cliente_id     bigint         NOT NULL CONSTRAINT fk_portal_cotizacion_item_cliente REFERENCES clientes.cliente (id),
        orden          smallint       NOT NULL,
        producto_id    bigint         NULL CONSTRAINT fk_portal_cotizacion_item_producto REFERENCES portal.producto (id),
        codigo         varchar(20)    NOT NULL,
        descripcion    nvarchar(200)  NOT NULL,
        cantidad       int            NOT NULL CONSTRAINT ck_portal_cotizacion_item_cant CHECK (cantidad > 0),
        precio         int            NOT NULL CONSTRAINT ck_portal_cotizacion_item_precio CHECK (precio >= 0),
        descuento      decimal(5, 2)  NOT NULL CONSTRAINT df_portal_cotizacion_item_dsc DEFAULT (0)
            CONSTRAINT ck_portal_cotizacion_item_dsc CHECK (descuento BETWEEN 0 AND 50),
        servicio       bit            NOT NULL CONSTRAINT df_portal_cotizacion_item_serv DEFAULT (0),
        CONSTRAINT uq_portal_cotizacion_item_orden UNIQUE (cotizacion_id, orden),
        CONSTRAINT fk_portal_cotizacion_item_cot FOREIGN KEY (cotizacion_id, cliente_id)
            REFERENCES portal.cotizacion (id, cliente_id) ON DELETE CASCADE,
        INDEX ix_portal_cotizacion_item_cliente (cliente_id)
    );

IF OBJECT_ID('portal.cotizacion_evento', 'U') IS NULL
    CREATE TABLE portal.cotizacion_evento (
        id             bigint         IDENTITY(1, 1) NOT NULL CONSTRAINT pk_portal_cotizacion_evento PRIMARY KEY,
        cotizacion_id  bigint         NOT NULL,
        cliente_id     bigint         NOT NULL CONSTRAINT fk_portal_cotizacion_evento_cliente REFERENCES clientes.cliente (id),
        tipo           varchar(12)    NOT NULL CONSTRAINT ck_portal_cotizacion_evento_tipo CHECK (tipo IN
            ('SOLICITUD', 'EMITIDA', 'PREGUNTA', 'RECORDATORIO', 'EXTENDIDA', 'REACTIVADA', 'APROBADA', 'RECHAZADA', 'ANULADA', 'DESCARTADA')),
        texto          nvarchar(1000) NOT NULL CONSTRAINT df_portal_cotizacion_evento_texto DEFAULT (N''),
        actor          nvarchar(160)  NULL,
        actor_tipo     char(1)        NULL CONSTRAINT ck_portal_cotizacion_evento_atipo CHECK (actor_tipo IN ('C', 'E')),
        actor_id       bigint         NULL,
        creado_en      datetime2(0)   NOT NULL CONSTRAINT df_portal_cotizacion_evento_creado DEFAULT (SYSDATETIME()),
        CONSTRAINT fk_portal_cotizacion_evento_cot FOREIGN KEY (cotizacion_id, cliente_id)
            REFERENCES portal.cotizacion (id, cliente_id) ON DELETE CASCADE,
        INDEX ix_portal_cotizacion_evento_cot (cotizacion_id, creado_en),
        INDEX ix_portal_cotizacion_evento_cliente (cliente_id)
    );

/* NOT EXISTS (y no «existe uno distinto»): con el contexto de un cliente el RLS
   oculta las sucursales ajenas y la comprobación tiene que fallar igual. */
IF OBJECT_ID('portal.tg_cotizacion_mismo_cliente', 'TR') IS NULL
    EXEC (N'CREATE TRIGGER portal.tg_cotizacion_mismo_cliente ON portal.cotizacion AFTER INSERT, UPDATE AS
    BEGIN
        SET NOCOUNT ON;
        IF EXISTS (SELECT 1 FROM inserted i
                    WHERE i.sucursal_id IS NOT NULL
                      AND NOT EXISTS (SELECT 1 FROM clientes.sucursal s WHERE s.id = i.sucursal_id AND s.cliente_id = i.cliente_id))
            THROW 50163, N''La sucursal de la cotización no existe o es de otro cliente.'', 1;
    END');

/* ---- Folios únicos globales -------------------------------------------- */
IF OBJECT_ID('portal.seq_cotizacion', 'SO') IS NULL
    EXEC (N'CREATE SEQUENCE portal.seq_cotizacion AS int START WITH 1 INCREMENT BY 1 NO CACHE');
IF OBJECT_ID('portal.seq_solicitud', 'SO') IS NULL
    EXEC (N'CREATE SEQUENCE portal.seq_solicitud AS int START WITH 1 INCREMENT BY 1 NO CACHE');

IF OBJECT_ID('portal.sp_folio_cotizacion', 'P') IS NULL
    EXEC (N'CREATE PROCEDURE portal.sp_folio_cotizacion @tipo varchar(3), @folio varchar(16) OUTPUT AS
    BEGIN
        SET NOCOUNT ON;
        DECLARE @n int;
        IF @tipo = ''COT'' SET @n = NEXT VALUE FOR portal.seq_cotizacion;
        ELSE IF @tipo = ''SOL'' SET @n = NEXT VALUE FOR portal.seq_solicitud;
        ELSE THROW 50164, N''sp_folio_cotizacion: el tipo es COT o SOL.'', 1;
        SET @folio = CONCAT(@tipo, ''-'', YEAR(SYSDATETIME()), ''-'', FORMAT(@n, ''0000''));
    END');

/* ---- Vista con estado vigente y totales --------------------------------- */
EXEC (N'CREATE OR ALTER VIEW portal.v_cotizacion AS
SELECT c.id, c.cliente_id, c.folio, c.sucursal_id, c.titulo, c.estado,
       CAST(CASE WHEN c.estado = ''pend'' AND c.vence < CAST(SYSDATETIME() AS date) THEN ''venc'' ELSE c.estado END AS varchar(5)) AS estado_vigente,
       c.emitida_en, c.vence, c.ejecutivo_id, c.ejecutivo_nombre, c.ejecutivo_correo, c.observaciones,
       c.aprobada_en, c.aprobada_por, c.aprobacion_via, c.oc, c.horario,
       c.rechazada_en, c.rechazada_por, c.rechazo_motivo, c.rechazo_comentario,
       c.anulada_en, c.anulada_por, c.recordada_en,
       c.sol_folio, c.sol_que, c.sol_detalle, c.sol_cuando, c.sol_por, c.sol_en,
       c.creado_en, c.actualizado_en,
       t.items, t.neto,
       ROUND(t.neto * 0.19, 0) AS iva,
       t.neto + ROUND(t.neto * 0.19, 0) AS total
  FROM portal.cotizacion c
 CROSS APPLY (SELECT COUNT(*) AS items,
                     ISNULL(SUM(ROUND(CAST(i.cantidad AS decimal(19, 4)) * i.precio * (100 - i.descuento) / 100, 0)), 0) AS neto
                FROM portal.cotizacion_item i
               WHERE i.cotizacion_id = c.id AND i.cliente_id = c.cliente_id) t
 WHERE c.estado <> ''desc''');

/* ---- Permisos (SELECT ya lo da el esquema portal, 003) ------------------ */
GRANT SELECT, INSERT, UPDATE ON portal.producto          TO sys_clientes_app;
GRANT SELECT, INSERT, UPDATE ON portal.cotizacion        TO sys_clientes_app;
GRANT SELECT, INSERT         ON portal.cotizacion_item   TO sys_clientes_app;
GRANT SELECT, INSERT         ON portal.cotizacion_evento TO sys_clientes_app;
GRANT EXECUTE                ON portal.sp_folio_cotizacion TO sys_clientes_app;

/* ---- RLS (portal.producto es un maestro de DMC: sin RLS) ---------------- */
IF NOT EXISTS (SELECT 1 FROM sys.security_predicates pr
                 JOIN sys.security_policies sp ON sp.object_id = pr.object_id
                WHERE sp.name = 'politica_cliente_portal' AND sp.schema_id = SCHEMA_ID('portal')
                  AND pr.target_object_id = OBJECT_ID('portal.cotizacion'))
    EXEC (N'ALTER SECURITY POLICY portal.politica_cliente_portal
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.cotizacion,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.cotizacion AFTER INSERT,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.cotizacion AFTER UPDATE,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.cotizacion_item,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.cotizacion_item AFTER INSERT,
        ADD FILTER PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.cotizacion_evento,
        ADD BLOCK  PREDICATE portal.fn_rls_cliente(cliente_id) ON portal.cotizacion_evento AFTER INSERT');

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 16)
    INSERT INTO portal.schema_version (version, descripcion)
    VALUES (16, N'Cotizaciones: catálogo portal.producto, cotizacion, cotizacion_item, cotizacion_evento y folio global');

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 016 aplicada.';
GO
