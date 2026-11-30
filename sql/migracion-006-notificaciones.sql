/* =====================================================================
   DMC Portal Clientes · migración 006 — notificaciones (la campanita)
   Microsoft SQL Server 2022 · base DMC_Core

   Qué agrega (todas con cliente_id, llave foránea a clientes.cliente e índice):

     portal.notificacion ............ cada aviso o «Mis cambios». Pertenece a UN
                                       cliente. destino = 'CLIENTE' (lo ven las
                                       cuentas de ese cliente) o 'ADMIN' (lo ve
                                       solo el equipo DMC; igual dice de qué
                                       cliente es).
     portal.notificacion_lectura .... qué cuenta leyó cada aviso, uno por uno.
     portal.notificacion_preferencia  qué hace la campana con cada evento, por
                                       cuenta y por modo (cliente / admin).

   Por qué tablas propias y no tickets.notificacion: esa es de sys_tickets, solo
   sirve a clientes, acepta 6 tipos y marca «leído hasta» un id, no uno por uno.

   Cuentas del equipo DMC (admin): su cuenta_tipo es 'E' y no tienen cliente
   propio; por eso en notificacion_lectura el cliente_id es el del aviso, en
   notificacion_preferencia es NULL solo para 'E' y, en notificacion, solo sus
   «Mis cambios» pueden no tener cliente (un CHECK lo exige en cada caso).

   ¿Seguro en producción?  Sí: solo crea tablas nuevas. Segundos. No bloquea nada
                            existente.
   Requisito: migraciones 004 y 005 aplicadas.
   Es idempotente. Va en una transacción.

   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/migracion-006-notificaciones.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

USE DMC_Core;
GO

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 5)
    THROW 50006, 'Falta aplicar la migración 005 antes que esta.', 1;
GO

BEGIN TRY
BEGIN TRAN;

IF OBJECT_ID('portal.notificacion', 'U') IS NULL
    CREATE TABLE portal.notificacion (
        id            bigint          IDENTITY(1, 1) NOT NULL CONSTRAINT pk_portal_notificacion PRIMARY KEY,
        -- NOT NULL salvo «Mis cambios» del equipo DMC, que no pertenecen a ningún cliente (ver el CHECK de abajo).
        cliente_id    bigint          NULL CONSTRAINT fk_portal_notificacion_cliente REFERENCES clientes.cliente (id),
        -- Sucursal a la que se refiere (NULL = general). Un jefe de zona solo ve los avisos de sus tiendas.
        sucursal_id   bigint          NULL CONSTRAINT fk_portal_notificacion_sucursal REFERENCES clientes.sucursal (id),
        -- Clave natural del aviso (p. ej. 'vis:V-123'): el mismo hecho no se avisa dos veces.
        ref           varchar(60)     NULL,
        destino       varchar(7)      NOT NULL CONSTRAINT ck_portal_notificacion_destino CHECK (destino IN ('CLIENTE', 'ADMIN')),
        -- Clave del evento del catálogo (lib/notificaciones/comun.ts): completa, agenda, ticket…; 'mio' = «Mis cambios».
        evento        varchar(30)     NOT NULL,
        actor_nombre  nvarchar(120)   NOT NULL CONSTRAINT df_portal_notificacion_actor DEFAULT (N''),
        actor_clase   varchar(3)      NOT NULL CONSTRAINT df_portal_notificacion_clase DEFAULT ('')
            CONSTRAINT ck_portal_notificacion_clase CHECK (actor_clase IN ('', 'sis', 'yo')),
        -- Texto con <b> como único marcado; los nombres ya vienen escapados.
        html          nvarchar(1000)  NOT NULL,
        sub           nvarchar(300)   NOT NULL CONSTRAINT df_portal_notificacion_sub DEFAULT (N''),
        detalle       nvarchar(1000)  NOT NULL CONSTRAINT df_portal_notificacion_detalle DEFAULT (N''),
        etiqueta      nvarchar(60)    NOT NULL CONSTRAINT df_portal_notificacion_etiqueta DEFAULT (N''),
        origen        nvarchar(40)    NOT NULL CONSTRAINT df_portal_notificacion_origen DEFAULT (N''),
        enlace        varchar(200)    NULL,
        -- Solo «Mis cambios»: la cuenta que lo hizo (cuenta_tipo 'C' = seguridad.usuario_cliente, 'E' = seguridad.usuario).
        autor_tipo    char(1)         NULL CONSTRAINT ck_portal_notificacion_autor_tipo CHECK (autor_tipo IN ('C', 'E')),
        autor_id      bigint          NULL,
        creado_en     datetime2(0)    NOT NULL CONSTRAINT df_portal_notificacion_creado DEFAULT (SYSDATETIME()),
        CONSTRAINT ck_portal_notificacion_mio CHECK (evento <> 'mio' OR (autor_tipo IS NOT NULL AND autor_id IS NOT NULL)),
        CONSTRAINT ck_portal_notificacion_cliente CHECK (cliente_id IS NOT NULL OR (evento = 'mio' AND autor_tipo = 'E')),
        CONSTRAINT uq_portal_notificacion_id_cliente UNIQUE (id, cliente_id),
        INDEX ix_portal_notificacion_cliente (cliente_id, destino, creado_en DESC),
        INDEX ix_portal_notificacion_autor (autor_tipo, autor_id, creado_en DESC)
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ux_portal_notificacion_ref' AND object_id = OBJECT_ID('portal.notificacion'))
    CREATE UNIQUE INDEX ux_portal_notificacion_ref ON portal.notificacion (cliente_id, destino, evento, ref) WHERE ref IS NOT NULL;

IF OBJECT_ID('portal.notificacion_lectura', 'U') IS NULL
    CREATE TABLE portal.notificacion_lectura (
        notificacion_id  bigint        NOT NULL,
        cliente_id       bigint        NOT NULL CONSTRAINT fk_portal_notificacion_lectura_cliente REFERENCES clientes.cliente (id),
        cuenta_tipo      char(1)       NOT NULL CONSTRAINT ck_portal_notificacion_lectura_tipo CHECK (cuenta_tipo IN ('C', 'E')),
        cuenta_id        bigint        NOT NULL,
        leida_en         datetime2(0)  NOT NULL CONSTRAINT df_portal_notificacion_lectura_en DEFAULT (SYSDATETIME()),
        CONSTRAINT pk_portal_notificacion_lectura PRIMARY KEY (notificacion_id, cuenta_tipo, cuenta_id),
        CONSTRAINT fk_portal_notificacion_lectura_aviso FOREIGN KEY (notificacion_id, cliente_id)
            REFERENCES portal.notificacion (id, cliente_id) ON DELETE CASCADE,
        INDEX ix_portal_notificacion_lectura_cuenta (cuenta_tipo, cuenta_id),
        INDEX ix_portal_notificacion_lectura_cliente (cliente_id)
    );

IF OBJECT_ID('portal.notificacion_preferencia', 'U') IS NULL
    CREATE TABLE portal.notificacion_preferencia (
        cuenta_tipo   char(1)         NOT NULL CONSTRAINT ck_portal_notificacion_pref_tipo CHECK (cuenta_tipo IN ('C', 'E')),
        cuenta_id     bigint          NOT NULL,
        modo          varchar(7)      NOT NULL CONSTRAINT ck_portal_notificacion_pref_modo CHECK (modo IN ('cliente', 'admin')),
        -- Cliente de la cuenta ('C'); NULL solo para el equipo DMC ('E').
        cliente_id    bigint          NULL CONSTRAINT fk_portal_notificacion_pref_cliente REFERENCES clientes.cliente (id),
        propios       bit             NOT NULL CONSTRAINT df_portal_notificacion_pref_propios DEFAULT (1),
        navegador     bit             NOT NULL CONSTRAINT df_portal_notificacion_pref_nav DEFAULT (0),
        sonido        bit             NOT NULL CONSTRAINT df_portal_notificacion_pref_sonido DEFAULT (0),
        -- { "completa": "avisar", "inicia": "mostrar", … }; lo que falta usa el valor por defecto del catálogo.
        eventos       nvarchar(2000)  NOT NULL CONSTRAINT df_portal_notificacion_pref_eventos DEFAULT (N'{}')
            CONSTRAINT ck_portal_notificacion_pref_json CHECK (ISJSON(eventos) = 1),
        -- { "visitas": true, "tickets": true, "garantia": false } (Mi perfil → avisos por correo).
        avisos_correo nvarchar(500)   NOT NULL CONSTRAINT df_portal_notificacion_pref_correo DEFAULT (N'{}')
            CONSTRAINT ck_portal_notificacion_pref_correo_json CHECK (ISJSON(avisos_correo) = 1),
        actualizado_en datetime2(0)   NOT NULL CONSTRAINT df_portal_notificacion_pref_act DEFAULT (SYSDATETIME()),
        CONSTRAINT pk_portal_notificacion_preferencia PRIMARY KEY (cuenta_tipo, cuenta_id, modo),
        CONSTRAINT ck_portal_notificacion_pref_cliente CHECK ((cuenta_tipo = 'C' AND cliente_id IS NOT NULL AND modo = 'cliente')
                                                           OR (cuenta_tipo = 'E' AND cliente_id IS NULL)),
        INDEX ix_portal_notificacion_pref_cliente (cliente_id)
    );

GRANT SELECT, INSERT         ON portal.notificacion             TO sys_clientes_app;
GRANT SELECT, INSERT, UPDATE ON portal.notificacion_lectura     TO sys_clientes_app;
GRANT SELECT, INSERT, UPDATE ON portal.notificacion_preferencia TO sys_clientes_app;

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 6)
    INSERT INTO portal.schema_version (version, descripcion)
    VALUES (6, N'Multicliente: notificaciones, lecturas y preferencias de la campanita');

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 006 aplicada.';
GO
