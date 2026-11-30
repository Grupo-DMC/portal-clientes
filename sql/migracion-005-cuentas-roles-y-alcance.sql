/* =====================================================================
   DMC Portal Clientes · migración 005 — roles, cuentas y alcance por cliente
   Microsoft SQL Server 2022 · base DMC_Core

   Qué agrega (esquema portal; TODAS las tablas llevan cliente_id NOT NULL,
   llave foránea a clientes.cliente e índice):

     portal.rol ............ roles de CADA cliente (los 4 base + los propios).
                              Un rol de un cliente jamás lo ve otro.
     portal.rol_permiso .... permisos de cada rol (dash, suc, vis, pdf, tk,
                              cot, cred, usr, rol).
     portal.cuenta ......... datos del portal de cada seguridad.usuario_cliente
                              (rol, usuario de login de las cuentas de local,
                              teléfono, cargo, quién la creó). 1:1 con la cuenta.
     portal.cuenta_region .. regiones que ve un jefe de zona.
     portal.cuenta_sucursal  tiendas que ve un jefe de tienda / cuenta de local.
     portal.cuenta_bitacora  historial de cambios de la cuenta.
     portal.cuenta_token ... invitaciones y enlaces de clave (solo el hash).

   Por qué no se altera seguridad.usuario_cliente: así no depende de que
   migracion/reconstruir.ps1 (que recarga tablas) la deje intacta.

   Aislamiento entre clientes (además del filtro de la app y del RLS de la 011):
     - un rol y una cuenta solo pueden combinarse dentro del MISMO cliente
       (llaves foráneas compuestas rol_id + cliente_id);
     - triggers comprueban que la cuenta y las sucursales asignadas sean del
       cliente de la fila.

   ¿Seguro en producción?  Sí: solo CREA tablas nuevas, no toca datos ni tablas
                            existentes. Demora unos segundos. Bloquea solo los
                            objetos que crea (nadie los usa todavía).
   Requisito: tener aplicada la 004 y una cuenta con CREATE TABLE (la cuenta
              de la app no lo tiene).
   Es idempotente: se puede correr varias veces sin romper nada.
   Va en una transacción: si algo falla, no queda nada a medias.

   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/migracion-005-cuentas-roles-y-alcance.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

USE DMC_Core;
GO

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 4)
    THROW 50005, 'Falta aplicar la migración 004 antes que esta.', 1;
GO

BEGIN TRY
BEGIN TRAN;

/* ---- portal.rol ---------------------------------------------------- */
IF OBJECT_ID('portal.rol', 'U') IS NULL
    CREATE TABLE portal.rol (
        id           bigint         IDENTITY(1, 1) NOT NULL CONSTRAINT pk_portal_rol PRIMARY KEY,
        cliente_id   bigint         NOT NULL CONSTRAINT fk_portal_rol_cliente REFERENCES clientes.cliente (id),
        -- Código que usa la app: r-adm, r-zona, r-tienda, r-local, r-lec o r-<n> si es propio.
        codigo       varchar(30)    NOT NULL,
        nombre       nvarchar(80)   NOT NULL,
        descripcion  nvarchar(200)  NOT NULL CONSTRAINT df_portal_rol_desc DEFAULT (N''),
        alcance      varchar(10)    NOT NULL CONSTRAINT ck_portal_rol_alcance CHECK (alcance IN ('todo', 'varias', 'una', 'libre')),
        es_base      bit            NOT NULL CONSTRAINT df_portal_rol_base DEFAULT (0),
        activo       bit            NOT NULL CONSTRAINT df_portal_rol_activo DEFAULT (1),
        creado_en    datetime2(0)   NOT NULL CONSTRAINT df_portal_rol_creado DEFAULT (SYSDATETIME()),
        CONSTRAINT uq_portal_rol_codigo UNIQUE (cliente_id, codigo),
        CONSTRAINT uq_portal_rol_id_cliente UNIQUE (id, cliente_id),   -- destino de las FK compuestas
        INDEX ix_portal_rol_cliente (cliente_id)
    );

IF OBJECT_ID('portal.rol_permiso', 'U') IS NULL
    CREATE TABLE portal.rol_permiso (
        rol_id      bigint       NOT NULL,
        cliente_id  bigint       NOT NULL CONSTRAINT fk_portal_rol_permiso_cliente REFERENCES clientes.cliente (id),
        permiso     varchar(10)  NOT NULL CONSTRAINT ck_portal_rol_permiso CHECK (permiso IN ('dash', 'suc', 'vis', 'pdf', 'tk', 'cot', 'cred', 'usr', 'rol')),
        CONSTRAINT pk_portal_rol_permiso PRIMARY KEY (rol_id, permiso),
        CONSTRAINT fk_portal_rol_permiso_rol FOREIGN KEY (rol_id, cliente_id) REFERENCES portal.rol (id, cliente_id) ON DELETE CASCADE,
        INDEX ix_portal_rol_permiso_cliente (cliente_id)
    );

/* ---- portal.cuenta -------------------------------------------------- */
IF OBJECT_ID('portal.cuenta', 'U') IS NULL
    CREATE TABLE portal.cuenta (
        cuenta_id        bigint         NOT NULL CONSTRAINT pk_portal_cuenta PRIMARY KEY
            CONSTRAINT fk_portal_cuenta_usuario REFERENCES seguridad.usuario_cliente (id) ON DELETE CASCADE,
        cliente_id       bigint         NOT NULL CONSTRAINT fk_portal_cuenta_cliente REFERENCES clientes.cliente (id),
        rol_id           bigint         NOT NULL,
        -- Solo las cuentas de local entran con usuario; es único en todo el portal (el login no sabe aún el cliente).
        usuario          nvarchar(40)   NULL,
        telefono         varchar(12)    NULL -- +56 y 9 dígitos (móvil o fijo): +56912345678 / +56223456789.
        CONSTRAINT ck_portal_cuenta_tel CHECK (telefono IS NULL OR (LEN(telefono) = 12 AND telefono LIKE '+56[0-9]%' AND telefono NOT LIKE '%[^0-9+]%')),
        cargo            nvarchar(80)   NULL,
        alcance_tipo     varchar(10)    NOT NULL CONSTRAINT df_portal_cuenta_alcance DEFAULT ('todo')
            CONSTRAINT ck_portal_cuenta_alcance CHECK (alcance_tipo IN ('todo', 'regiones', 'sucursales')),
        creada_por_dmc   bit            NOT NULL CONSTRAINT df_portal_cuenta_pordmc DEFAULT (0),
        creada_por       nvarchar(120)  NULL,
        creado_en        datetime2(0)   NOT NULL CONSTRAINT df_portal_cuenta_creado DEFAULT (SYSDATETIME()),
        CONSTRAINT fk_portal_cuenta_rol FOREIGN KEY (rol_id, cliente_id) REFERENCES portal.rol (id, cliente_id),
        CONSTRAINT uq_portal_cuenta_id_cliente UNIQUE (cuenta_id, cliente_id),
        INDEX ix_portal_cuenta_cliente (cliente_id),
        INDEX ix_portal_cuenta_rol (rol_id)
    );

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ux_portal_cuenta_usuario' AND object_id = OBJECT_ID('portal.cuenta'))
    CREATE UNIQUE INDEX ux_portal_cuenta_usuario ON portal.cuenta (usuario) WHERE usuario IS NOT NULL;

IF OBJECT_ID('portal.cuenta_region', 'U') IS NULL
    CREATE TABLE portal.cuenta_region (
        cuenta_id   bigint         NOT NULL,
        cliente_id  bigint         NOT NULL CONSTRAINT fk_portal_cuenta_region_cliente REFERENCES clientes.cliente (id),
        region      nvarchar(80)   NOT NULL,
        CONSTRAINT pk_portal_cuenta_region PRIMARY KEY (cuenta_id, region),
        CONSTRAINT fk_portal_cuenta_region_cuenta FOREIGN KEY (cuenta_id, cliente_id) REFERENCES portal.cuenta (cuenta_id, cliente_id) ON DELETE CASCADE,
        INDEX ix_portal_cuenta_region_cliente (cliente_id)
    );

IF OBJECT_ID('portal.cuenta_sucursal', 'U') IS NULL
    CREATE TABLE portal.cuenta_sucursal (
        cuenta_id    bigint  NOT NULL,
        cliente_id   bigint  NOT NULL CONSTRAINT fk_portal_cuenta_sucursal_cliente REFERENCES clientes.cliente (id),
        sucursal_id  bigint  NOT NULL CONSTRAINT fk_portal_cuenta_sucursal_suc REFERENCES clientes.sucursal (id),
        CONSTRAINT pk_portal_cuenta_sucursal PRIMARY KEY (cuenta_id, sucursal_id),
        CONSTRAINT fk_portal_cuenta_sucursal_cuenta FOREIGN KEY (cuenta_id, cliente_id) REFERENCES portal.cuenta (cuenta_id, cliente_id) ON DELETE CASCADE,
        INDEX ix_portal_cuenta_sucursal_cliente (cliente_id),
        INDEX ix_portal_cuenta_sucursal_suc (sucursal_id)
    );

IF OBJECT_ID('portal.cuenta_bitacora', 'U') IS NULL
    CREATE TABLE portal.cuenta_bitacora (
        id          bigint         IDENTITY(1, 1) NOT NULL CONSTRAINT pk_portal_cuenta_bitacora PRIMARY KEY,
        cuenta_id   bigint         NOT NULL,
        cliente_id  bigint         NOT NULL CONSTRAINT fk_portal_cuenta_bitacora_cliente REFERENCES clientes.cliente (id),
        fecha       datetime2(0)   NOT NULL CONSTRAINT df_portal_cuenta_bitacora_fecha DEFAULT (SYSDATETIME()),
        texto       nvarchar(300)  NOT NULL,
        actor       nvarchar(120)  NULL,
        CONSTRAINT fk_portal_cuenta_bitacora_cuenta FOREIGN KEY (cuenta_id, cliente_id) REFERENCES portal.cuenta (cuenta_id, cliente_id) ON DELETE CASCADE,
        INDEX ix_portal_cuenta_bitacora_cuenta (cuenta_id, fecha),
        INDEX ix_portal_cuenta_bitacora_cliente (cliente_id)
    );

/* ---- portal.cuenta_token: invitaciones y enlaces de clave ------------ */
IF OBJECT_ID('portal.cuenta_token', 'U') IS NULL
    CREATE TABLE portal.cuenta_token (
        id          bigint         IDENTITY(1, 1) NOT NULL CONSTRAINT pk_portal_cuenta_token PRIMARY KEY,
        cuenta_id   bigint         NOT NULL,
        cliente_id  bigint         NOT NULL CONSTRAINT fk_portal_cuenta_token_cliente REFERENCES clientes.cliente (id),
        tipo        varchar(12)    NOT NULL CONSTRAINT ck_portal_cuenta_token_tipo CHECK (tipo IN ('INVITACION', 'RESTABLECER')),
        -- SHA-256 del enlace: el enlace en claro nunca se guarda.
        token_hash  binary(32)     NOT NULL CONSTRAINT uq_portal_cuenta_token_hash UNIQUE,
        expira_en   datetime2(0)   NOT NULL,
        usado_en    datetime2(0)   NULL,
        creado_en   datetime2(0)   NOT NULL CONSTRAINT df_portal_cuenta_token_creado DEFAULT (SYSDATETIME()),
        CONSTRAINT fk_portal_cuenta_token_cuenta FOREIGN KEY (cuenta_id, cliente_id) REFERENCES portal.cuenta (cuenta_id, cliente_id) ON DELETE CASCADE,
        INDEX ix_portal_cuenta_token_cuenta (cuenta_id),
        INDEX ix_portal_cuenta_token_cliente (cliente_id)
    );

/* ---- Triggers: lo que una llave foránea simple no puede comprobar ---- */
IF OBJECT_ID('portal.tg_cuenta_mismo_cliente', 'TR') IS NULL
    EXEC (N'CREATE TRIGGER portal.tg_cuenta_mismo_cliente ON portal.cuenta AFTER INSERT, UPDATE AS
    BEGIN
        SET NOCOUNT ON;
        IF EXISTS (SELECT 1 FROM inserted i JOIN seguridad.usuario_cliente u ON u.id = i.cuenta_id WHERE u.cliente_id <> i.cliente_id)
            THROW 50051, N''La cuenta pertenece a otro cliente: portal.cuenta.cliente_id debe coincidir con seguridad.usuario_cliente.cliente_id.'', 1;
    END');

IF OBJECT_ID('portal.tg_cuenta_sucursal_mismo_cliente', 'TR') IS NULL
    EXEC (N'CREATE TRIGGER portal.tg_cuenta_sucursal_mismo_cliente ON portal.cuenta_sucursal AFTER INSERT, UPDATE AS
    BEGIN
        SET NOCOUNT ON;
        IF EXISTS (SELECT 1 FROM inserted i JOIN clientes.sucursal s ON s.id = i.sucursal_id WHERE s.cliente_id <> i.cliente_id)
            THROW 50052, N''La sucursal pertenece a otro cliente: no se puede asignar a esta cuenta.'', 1;
    END');

/* ---- Permisos del rol de la app (sys_clientes_app, migración 003) ---- */
GRANT SELECT, INSERT, UPDATE, DELETE ON portal.rol            TO sys_clientes_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON portal.rol_permiso    TO sys_clientes_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON portal.cuenta         TO sys_clientes_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON portal.cuenta_region  TO sys_clientes_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON portal.cuenta_sucursal TO sys_clientes_app;
GRANT SELECT, INSERT                 ON portal.cuenta_bitacora TO sys_clientes_app;
GRANT SELECT, INSERT, UPDATE         ON portal.cuenta_token   TO sys_clientes_app;

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 5)
    INSERT INTO portal.schema_version (version, descripcion)
    VALUES (5, N'Multicliente: roles, cuentas y alcance por cliente (portal.rol, cuenta, cuenta_region, cuenta_sucursal, cuenta_bitacora, cuenta_token)');

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 005 aplicada.';
GO
