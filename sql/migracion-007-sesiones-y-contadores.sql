/* =====================================================================
   DMC Portal Clientes · migración 007 — sesiones y contadores por cliente
   Microsoft SQL Server 2022 · base DMC_Core

   Qué agrega:

     portal.sesion ............ sesiones abiertas (dispositivo, IP, último uso,
                                 revocada). Permite «cerrar las otras sesiones».
                                 Las de cuentas de cliente ('C') llevan SIEMPRE
                                 cliente_id; las del equipo DMC ('E') no tienen
                                 cliente propio (un CHECK lo exige).
     portal.cliente_contador .. contador de folios POR CLIENTE y por año
                                 (cotización, ticket, despacho, trabajo…): el
                                 folio de un cliente jamás avanza por culpa de
                                 otro.
     portal.sp_siguiente_folio  entrega el próximo número de un contador de
                                 forma atómica (dos peticiones a la vez no
                                 repiten número).

   Los folios de las VISITAS (tecnico.visita.folio) son de sys_tecnicos y no
   se tocan.

   ¿Seguro en producción?  Sí: solo crea tablas y un procedimiento nuevos.
   Requisito: migración 006 aplicada. Es idempotente. Va en una transacción.

   Uso:  sqlcmd -S servidor -d DMC_Core -i sql/migracion-007-sesiones-y-contadores.sql
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

USE DMC_Core;
GO

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 6)
    THROW 50007, 'Falta aplicar la migración 006 antes que esta.', 1;
GO

BEGIN TRY
BEGIN TRAN;

IF OBJECT_ID('portal.sesion', 'U') IS NULL
    CREATE TABLE portal.sesion (
        id             uniqueidentifier NOT NULL CONSTRAINT df_portal_sesion_id DEFAULT (NEWID()) CONSTRAINT pk_portal_sesion PRIMARY KEY,
        cuenta_tipo    char(1)          NOT NULL CONSTRAINT ck_portal_sesion_tipo CHECK (cuenta_tipo IN ('C', 'E')),
        cuenta_id      bigint           NOT NULL,
        cliente_id     bigint           NULL CONSTRAINT fk_portal_sesion_cliente REFERENCES clientes.cliente (id),
        dispositivo    nvarchar(120)    NOT NULL CONSTRAINT df_portal_sesion_dispositivo DEFAULT (N''),
        ip             varchar(64)      NULL,
        creada_en      datetime2(0)     NOT NULL CONSTRAINT df_portal_sesion_creada DEFAULT (SYSDATETIME()),
        ultimo_uso_en  datetime2(0)     NOT NULL CONSTRAINT df_portal_sesion_uso DEFAULT (SYSDATETIME()),
        revocada_en    datetime2(0)     NULL,
        CONSTRAINT ck_portal_sesion_cliente CHECK ((cuenta_tipo = 'C' AND cliente_id IS NOT NULL) OR cuenta_tipo = 'E'),
        INDEX ix_portal_sesion_cuenta (cuenta_tipo, cuenta_id, revocada_en),
        INDEX ix_portal_sesion_cliente (cliente_id)
    );

IF OBJECT_ID('portal.cliente_contador', 'U') IS NULL
    CREATE TABLE portal.cliente_contador (
        cliente_id  bigint       NOT NULL CONSTRAINT fk_portal_cliente_contador_cliente REFERENCES clientes.cliente (id),
        clave       varchar(12)  NOT NULL,   -- COT, TK, DESP, TRAB…
        anio        smallint     NOT NULL,
        ultimo      int          NOT NULL CONSTRAINT df_portal_cliente_contador_ultimo DEFAULT (0) CONSTRAINT ck_portal_cliente_contador_ultimo CHECK (ultimo >= 0),
        CONSTRAINT pk_portal_cliente_contador PRIMARY KEY (cliente_id, clave, anio)
    );

IF OBJECT_ID('portal.sp_siguiente_folio', 'P') IS NULL
    EXEC (N'CREATE PROCEDURE portal.sp_siguiente_folio @cliente_id bigint, @clave varchar(12), @anio smallint, @valor int OUTPUT AS
    BEGIN
        SET NOCOUNT ON;
        SET XACT_ABORT ON;
        IF @cliente_id IS NULL OR @cliente_id <= 0 THROW 50071, N''sp_siguiente_folio: falta el cliente.'', 1;
        -- El UPDATE con UPDLOCK/HOLDLOCK serializa a quienes piden el mismo contador; el INSERT cubre el primer número.
        DECLARE @n TABLE (ultimo int);
        UPDATE portal.cliente_contador WITH (UPDLOCK, HOLDLOCK)
           SET ultimo = ultimo + 1
        OUTPUT inserted.ultimo INTO @n
         WHERE cliente_id = @cliente_id AND clave = @clave AND anio = @anio;
        IF NOT EXISTS (SELECT 1 FROM @n)
        BEGIN
            INSERT INTO portal.cliente_contador (cliente_id, clave, anio, ultimo) VALUES (@cliente_id, @clave, @anio, 1);
            SET @valor = 1;
        END
        ELSE SELECT @valor = ultimo FROM @n;
    END');

GRANT SELECT, INSERT, UPDATE ON portal.sesion            TO sys_clientes_app;
GRANT SELECT, INSERT, UPDATE ON portal.cliente_contador  TO sys_clientes_app;
GRANT EXECUTE ON portal.sp_siguiente_folio               TO sys_clientes_app;

IF NOT EXISTS (SELECT 1 FROM portal.schema_version WHERE version = 7)
    INSERT INTO portal.schema_version (version, descripcion)
    VALUES (7, N'Multicliente: sesiones abiertas y contadores de folios por cliente');

COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
GO

PRINT 'Migración 007 aplicada.';
GO
