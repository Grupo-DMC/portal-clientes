# Scripts de base de datos · multicliente

Base: **SQL Server `DMC_Core`**. Todo lo que cambia la base lo corres tú; la app y quien lo escribió no ejecutan
nada de esto. Los scripts son idempotentes (correr dos veces no rompe nada), van en una transacción y cada uno
trae su `…-revertir.sql` al lado.

Formato: el de sys_tecnicos (`migracion-NNN-tema.sql` + `migracion-NNN-revertir.sql`), serie propia
registrada en `portal.schema_version`. La tanda 1 va de la **005 a la 013** (ya aplicada); la tanda 2, de la
**014 a la 017** (pendiente).

## Reglas del modelo

- Todo dato de un cliente lleva `cliente_id` **NOT NULL + llave foránea a `clientes.cliente` + índice**.
  Excepciones explícitas y con CHECK: `portal.sesion` y `portal.notificacion_preferencia` admiten `NULL` solo para
  cuentas del equipo DMC.
- El `cliente_id` sale **siempre de la sesión en el servidor**, nunca de la URL, el body ni el front.
- **Compartido entre clientes (sin `cliente_id`, a propósito):** `clientes.mall` y los catálogos
  (`tecnico.catalogo_*`, `tickets.catalogo_*`), y los técnicos (`tecnico.tecnico`). Son maestros de DMC.
- Las tablas de `tecnico.*` que no tienen `cliente_id` (acta, fotos, videos, firmas, problemas) **no se alteran**
  (son de sys_tecnicos): se aíslan por su visita, que sí lo tiene (`portal.fn_rls_visita`).
- Doble barrera: la app filtra por `cliente_id` en cada consulta **y** la base (RLS) solo entrega las filas del
  cliente que la app fijó con `sp_set_session_context`.
- Sin datos falsos: ningún script inserta datos de ejemplo ni de prueba. Lo único que se carga son los roles base
  de cada cliente real (migración 009) y las cuentas que ya existían (migración 010).

## Orden exacto

Todos desde la raíz del repo, conectado a `DMC_Core` con una cuenta **db_owner**:

```
sqlcmd -S <servidor> -d DMC_Core -i sql/<archivo>.sql
```

| # | Script | Qué hace | Revisa después |
|---|---|---|---|
| — | `consulta-004-multicliente.sql` | Solo lectura. Ya corrida. | — |
| 1 | `migracion-005-cuentas-roles-y-alcance.sql` | Crea `portal.rol`, `rol_permiso`, `cuenta`, `cuenta_region`, `cuenta_sucursal`, `cuenta_bitacora`, `cuenta_token` | Imprime «Migración 005 aplicada.» |
| 2 | `migracion-006-notificaciones.sql` | Crea `portal.notificacion`, `notificacion_lectura`, `notificacion_preferencia` | «Migración 006 aplicada.» |
| 3 | `migracion-007-sesiones-y-contadores.sql` | Crea `portal.sesion`, `cliente_contador`, `sp_siguiente_folio` | «Migración 007 aplicada.» |
| 4 | `migracion-008-trabajos-planificados.sql` | Crea `portal.trabajo`, `trabajo_evento` | «Migración 008 aplicada.» |
| 5 | `migracion-009-preparar-cliente-y-roles-base.sql` | Crea `portal.sp_preparar_cliente` y carga los 4 roles base de cada cliente | El resumen final: `incompletos = 0` |
| 6 | `migracion-010-backfill-cuentas-existentes.sql` | **Primero solo muestra** qué tocaría. Con `@aplicar = 1` crea `portal.cuenta` de las cuentas existentes y agrega `cliente_id` a la foto de perfil | Paso 1: `quedarian_sin_cliente = 0`. Revisa la lista de cuentas (ver abajo) |
| 7 | `migracion-011-rls-politicas.sql` | Crea las funciones y las dos políticas RLS. La de `portal.*` queda **activa**; la de tablas compartidas queda **apagada** | La tabla final: `politica_cliente_portal = 1`, `politica_cliente_compartida = 0` |
| 8 | `migracion-012-permisos-de-escritura.sql` | Da al rol `sys_clientes_app` lo mínimo para crear cuentas de cliente y registrar auditoría (INSERT en `seguridad.usuario_cliente` y `seguridad.auditoria`, UPDATE de `activo` y `motivo_inactivo`). Sin DELETE | «Migración 012 aplicada.» |
| 9 | `verificar.sql` | Solo lectura. Comprueba estructura, filas sin cliente y aislamiento con 2 clientes reales | Todo `OK` (las `OMITIDA` del RLS compartido son normales ahora) |
| — | **Publica la app nueva** | Con `DATA_SOURCE=sql` (ver «Orden de despliegue») | Entra con una cuenta de cliente y con una de admin; `GET /api/salud/aislamiento` en verde |
| 10 | `migracion-013-activar-rls-compartidas.sql` | **Enciende** el RLS en las tablas compartidas | Vuelve a correr `verificar.sql`: ahora no debe quedar ninguna `OMITIDA` del RLS, ni `FALLA` |

Para el paso 6: primero sin tocar nada, revisa, luego cambia `DECLARE @aplicar bit = 0;` a `1` y vuelve a correr.

### Antes de la 013: prueba con la cuenta de sys_tecnicos

La 013 no debería afectar a sys_tecnicos (no fija contexto y no es miembro de `sys_clientes_app`). Compruébalo igual,
con la cuenta SQL de sys_tecnicos: `SELECT COUNT(*) FROM tecnico.visita;` debe dar lo mismo que antes. Si no:
`migracion-013-revertir.sql` apaga el RLS al instante.

## Tanda 2 (014 a 017): tickets, problemas y agenda, cotizaciones y despachos

Requiere 001 a 013 aplicadas. Mismo comando, agregando `-f 65001` (los archivos llevan tildes y se guardan en UTF-8):

```
sqlcmd -S <servidor> -d DMC_Core -f 65001 -i sql/<archivo>.sql
```

| # | Script | Qué hace | Revisa después |
|---|---|---|---|
| 1 | `migracion-014-tickets.sql` | Pasa al rol `sys_clientes_app` los permisos sobre `tickets.*` que hoy la cuenta tiene sueltos por sys_tickets (SELECT; INSERT/UPDATE de `ticket` y `ticket_adjunto`; INSERT de evento, comentario y tipo; EXECUTE del folio). Crea `portal.v_ticket` y `portal.v_ticket_movimiento`. Sin RLS en `tickets.*` | «Migración 014 aplicada.» |
| 2 | `migracion-015-escritura-en-tecnico.sql` | Permisos por columna para agendar/reprogramar/cancelar visitas y cambiar problemas en `tecnico.*` (sin DELETE); bloqueo RLS de escritura cruzada en `tecnico.visita` y `tecnico.problema`; columnas nuevas en `portal.trabajo` (origen, referencia, ticket, título, tareas) | «Migración 015 aplicada.» y que sys_tecnicos siga creando y reprogramando visitas |
| 3 | `migracion-016-cotizaciones.sql` | Crea `portal.producto` (vacío), `cotizacion`, `cotizacion_item`, `cotizacion_evento`, `v_cotizacion` y el folio único global (`sp_folio_cotizacion`), con RLS | «Migración 016 aplicada.» |
| 4 | `migracion-017-despachos.sql` | Crea `portal.despacho`, `despacho_item`, `despacho_evento` y la guía global (`sp_folio_guia`), con RLS | «Migración 017 aplicada.» |
| 5 | `migracion-018-corregir-cliente-de-visitas.sql` | **Primero solo muestra** las visitas cuyo `cliente_id` no es el dueño de su sucursal (hoy: V-2026-01032, cargada al cliente 8 con sucursal del 7). Con `@aplicar = 1` las pasa al cliente de la sucursal junto con sus `portal.trabajo`, eventos y avisos, y lo deja registrado en `portal.correccion_visita_cliente` | `visitas_incoherentes = 0` y `trabajos_incoherentes = 0`; «Migración 018 aplicada.» |
| 6 | `verificar.sql` | Solo lectura. Secciones nuevas 7 (permisos, objetos, bloqueos) y 8 (tickets aislados por cliente) | Todo `OK` |

Dependencias fuera de este repo: los scripts de **sys_tickets** 001 a 004 (la 014 se detiene si faltan) y el esquema
`tecnico.*` de **sys_tecnicos** con sus triggers (la 015 se detiene si faltan).

### Antes de usar cotizaciones

- **Catálogo de productos:** `portal.producto` nace vacío (no se cargan datos de ejemplo). Sin productos no se puede
  armar una cotización. Cárgalos con tus precios reales:
  `INSERT INTO portal.producto (codigo, nombre, unidad, precio, servicio) VALUES (…);` (`servicio = 1` no se despacha).
- **Numeración:** los folios `COT-AAAA-NNNN`, `SOL-AAAA-NNNN` y las guías `GD-NNNNNN` parten en 1 y no se reinician cada
  año. Si deben continuar la numeración del sistema antiguo, antes de crear la primera:
  `ALTER SEQUENCE portal.seq_cotizacion RESTART WITH <n>;` (igual con `portal.seq_guia`).

## Cómo volver atrás

Se revierte **en orden inverso** (cada revertir se niega a correr si hay una migración posterior aplicada):

```
018 → 017 → 016 → 015 → 014 → 013 → 012 → 011 → 010 → 009 → 008 → 007 → 006 → 005
sqlcmd -S <servidor> -d DMC_Core -f 65001 -i sql/migracion-018-revertir.sql      # y así hacia atrás
```

- Los revertir de tablas **no borran si hay filas** (se detienen con un mensaje). Respáldalas o cambia `@forzar` a 1
  dentro del archivo, sabiendo que es irreversible.
- `018-revertir` devuelve las visitas, trabajos y avisos que movió la 018 a su cliente anterior (desde
  `portal.correccion_visita_cliente`) y borra ese registro.
- `017` y `016-revertir` borran sus tablas y secuencias (la numeración vuelve a 1). `015-revertir` quita la escritura en
  `tecnico.*` y las columnas nuevas de `portal.trabajo`; `014-revertir`, las vistas y los permisos del rol sobre
  `tickets.*` (los sueltos que da sys_tickets siguen). Lo escrito en `tickets.*` y `tecnico.*` no se borra.
- `013-revertir` solo apaga el RLS compartido (un segundo, sin perder nada). `012-revertir` quita los permisos de escritura. `011-revertir` quita todo el RLS.
- `010-revertir` quita `cliente_id` de la foto y borra solo las filas de `portal.cuenta` que creó la 010.
- Para volver al portal de demostración sin tocar la base: `DATA_SOURCE=demo` + `DEMO_PERMITIDO=true`.

## Orden de despliegue (importante)

1. Migraciones 005 a 012 y `verificar.sql`. Con esto la app ACTUAL sigue funcionando igual (no usa nada de lo nuevo).
2. Publica la app nueva con `DATA_SOURCE=sql`. Fija en cada consulta el cliente de la sesión (`lib/data/contexto.ts`).
3. Prueba: `curl -H "Authorization: Bearer $HEALTHCHECK_TOKEN" https://<app>/api/salud/aislamiento` (solo lectura, con dos clientes reales).
4. Recién entonces la **013**. La app vieja no fija contexto: con el RLS encendido dejaría de ver filas.
5. Para volver atrás sin tocar la base: `DATA_SOURCE=demo` + `DEMO_PERMITIDO=true` (solo desarrollo; el demo no lee la base).

## Decisiones que debes validar

1. **010 deja a las cuentas existentes como «Administrador del cliente» con alcance a todo.** Es lo que ven hoy
   (el portal actual no tiene roles). Si alguna debe ser jefe de zona o de tienda, se ajusta después en el panel.
2. **El admin salta el RLS con `SESSION_CONTEXT('es_admin')`**, que la app fija solo si la sesión es de equipo DMC
   verificada. Lo seguro de verdad es una cuenta SQL distinta para el admin; si quieres ese refuerzo, se hace aparte.
3. **No se tocan las tablas de sys_tecnicos.** Por eso las tablas hijas de la visita se aíslan por la visita en vez
   de recibir una columna `cliente_id`.
4. **`reconstruir.ps1` (recarga con `DROP TABLE`) deja de funcionar** sobre las tablas enlazadas por llaves foráneas
   o políticas nuevas (`clientes.*`, `tecnico.visita`…). Eso era lo que Q0 pedía evitar; si hay que recargar, se
   revierte la 011 y las FK primero.

## Qué sigue pendiente (sin fuente en la base)

- Las cotizaciones y despachos antiguos viven en `dmc_old`, que la cuenta de la app no ve: se integran después. Las
  tablas `portal.*` de la 016 y 017 parten vacías.
- `tickets.*` no tiene `cliente_id` ni RLS (es de sys_tickets): el aislamiento va por `portal.v_ticket*` y por el filtro
  de la app sobre `clientes.sucursal`.
