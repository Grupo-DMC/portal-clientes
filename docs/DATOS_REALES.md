# Datos reales y multicliente (DATA_SOURCE=sql)

Estado al 30-11-2026. Base: SQL Server `DMC_Core`. Scripts y orden de ejecución: [`sql/LEEME.md`](../sql/LEEME.md).
Código: `lib/data/contexto.ts` (único punto que habla con la base) y `lib/datos/sql/*` (mismas interfaces que el demo).

## Cómo se aísla un cliente

1. **El cliente sale de la sesión**, en el servidor (`lib/server/contexto.ts`): cookie firmada + cuenta leída de la base.
   Nunca de la URL, el body ni un parámetro del front.
2. **Cada consulta declara su ámbito** (`cliente` | `admin` | `login`) y la base lo recibe con `sp_set_session_context`
   (`@read_only = 1`) en el mismo lote. Además cada consulta filtra por `cliente_id` y por las sucursales del alcance de la cuenta.
3. **Row-Level Security** (migraciones 011 y 013): aunque una consulta olvidara el filtro, la base solo entrega las filas del
   cliente fijado. Sin contexto, la cuenta del portal no ve nada (falla cerrado). El equipo DMC entra con `es_admin = 1`,
   que la app solo fija en una sesión de equipo verificada y fuera de la vista cliente.
4. `/admin` (`/panel`) exige rol ADMIN/COORDINADOR en el servidor; los repos del panel vuelven a exigirlo.

## Mapeo portal → base real

| Portal | Base real | Notas |
|---|---|---|
| Cliente | `clientes.cliente` + `clientes.marca` | marcas activas; sin logo todavía (`clientes.cliente_logo` se sirve aparte) |
| Sucursales | `clientes.sucursal` (+ marca, mall) | estado = «con observaciones» si tiene problemas sin resolver; tickets = 0 (sin fuente) |
| Garantía | `sucursal.fecha_instalacion` + `garantia_meses` (o la del cliente) | regla de plan §9.2 P23 |
| Visitas | `tecnico.visita` (+ técnico, motivo, ejecución, trabajos, problemas, fotos, videos, firma TIENDA) | `cliente_id` está en `tecnico.visita`; las hijas se aíslan por su visita |
| Acta PDF, fotos, videos | `tecnico.visita_ejecucion/foto/video/firma` | solo lo no interno; bytes reales en `lib/datos/sql/archivos.ts` |
| Trabajos planificados | `tecnico.visita` PROGRAMADA + `portal.trabajo` | confirmar o pedir otra fecha escribe solo en `portal.trabajo`/`trabajo_evento` |
| Cuentas del cliente | `seguridad.usuario_cliente` + `portal.cuenta` | usuario de local, teléfono, cargo y rol van en `portal.cuenta` |
| Roles y permisos | `portal.rol`, `portal.rol_permiso` (por cliente) | 4 roles base por cliente (`portal.sp_preparar_cliente`) |
| Alcance | `portal.cuenta_region`, `portal.cuenta_sucursal` | |
| Campana | `portal.notificacion`, `_lectura`, `_preferencia` | avisos de visitas se anotan desde hechos reales (últimos 7 días) |
| Sesiones | `portal.sesion` | cerrar otras sesiones, revocar al cambiar la clave |
| Folios | `portal.cliente_contador` + `portal.sp_siguiente_folio` | contadores por cliente y año |
| Malls, técnicos, catálogos | compartidos entre clientes | sin `cliente_id`, a propósito |

## Endpoints (lecturas y acciones) contra la base real

| Conectado | Pendiente (sin fuente en la base o sin su etapa) |
|---|---|
| Login real (bcrypt, límite de intentos), sesión, cerrar sesión | Tickets (`tickets.*` está vacío y es de sys_tickets) |
| Cliente, garantía, sucursales, visitas y su detalle, evidencia | Cotizaciones y despachos (viven en `dmc_old` con ids propios; despachos sin tabla) |
| Acta PDF y ZIP de fotos y videos | Envío de correos: invitaciones y restablecer contraseña |
| Trabajos: listar, confirmar, pedir otra fecha | Logo del cliente en el menú |
| Cuentas de la empresa: listar, crear (contraseña temporal), editar rol/alcance/datos, suspender, reactivar, eliminar (baja lógica), clave temporal | Roles propios del cliente (crear/editar) |
| Mi perfil: datos, foto, avisos, contraseña; sesiones abiertas | Dashboard de administración; crear/editar clientes, sucursales y malls (`PORTAL_MAESTROS_EDITABLE`) |
| Campana: avisos, leídos, preferencias, «Mis cambios» | Cuentas desde el panel de administración |
| Panel: clientes, sucursales, cuentas, contadores | Solicitudes de contraseña, 2FA, auditoría en pantalla |

## Prueba de aislamiento

`GET /api/salud/aislamiento` (Bearer `HEALTHCHECK_TOKEN`, solo lectura) toma los dos clientes reales con más sucursales y
comprueba, con la capa de datos, que A solo ve lo suyo, que pedir cosas de B devuelve vacío o «no encontrado», que el admin
ve a ambos y que el RLS filtra solo. Complementa a `sql/verificar.sql`.
