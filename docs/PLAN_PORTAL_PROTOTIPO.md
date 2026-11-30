# Plan: Portal de clientes según `portal-cliente.html`

Estado: **etapa 1 (visual y funciones con datos demo, §0), esperando tu confirmación** antes de la fase 1. La BD queda para después (§10). No se ha escrito código de la app ni se ha ejecutado nada contra la base.
Fuente: `C:\Users\EQUIPO\Downloads\portal-cliente.html` (8.433 líneas: CSS 1–1557, HTML 1559–2537, JS 2538–8433).

---

## 0. Etapa actual: lo visual y las funciones, con datos demo

Decidido el 28-11-2026: **primero lo visual y las funciones; la base de datos viene después.** En esta etapa:

- No se toca la BD: no se crean ni se aplican migraciones. Los scripts 005 a 013 de §7 **no se han escrito**; cuando empiece la etapa de datos irán como borradores en `sql/borradores/`. Las consultas 001 a 003 quedan como están.
- Todo funciona con **datos demo**, como el prototipo. Las preguntas Q0–Q6 quedan en pausa (§10).
- Las secciones §5 y §7 siguen valiendo como diseño para la etapa de datos.

### 0.1 Capa de datos

```
lib/datos/
  contratos/            Tipos de dominio por módulo (lo que reciben y devuelven los repos)
    comun.ts            Contexto, Página, Orden, Rango de fechas, Resultado
    clientes.ts  sucursales.ts  malls.ts  visitas.ts  problemas.ts  tickets.ts
    trabajos.ts  cotizaciones.ts  despachos.ts  cuentas.ts  notificaciones.ts
    perfil.ts  sesiones.ts  auditoria.ts
  repos.ts              Interfaces: ClientesRepo, SucursalesRepo, MallsRepo, VisitasRepo,
                        ProblemasRepo, TicketsRepo, TrabajosRepo, CotizacionesRepo,
                        DespachosRepo, CuentasRepo (cuentas, roles, contraseñas pedidas),
                        NotificacionesRepo, PerfilRepo, SesionesRepo, AuditoriaRepo
  index.ts              getRepos(): elige la implementación según DATA_SOURCE
                        (hoy solo «demo»; mañana «sql», sin tocar pantallas ni componentes)
  reglas/               Reglas puras que usan las dos implementaciones
    rut.ts              DV, formato, enmascarar (16.842.***-1)
    telefono.ts         +56 y 9 dígitos
    credenciales.ts     Oculta «clave: …» / «password=…» en notas (la misma regex del prototipo)
    alcance.ts          Sucursales que ve una cuenta (todas, regiones, lista)
    permisos.ts         Permisos por rol (dash, suc, vis, pdf, tk, cot, cred, usr, rol) y del panel
    sla.ts  fechas.ts   Plazo de 48 h y 72 h; «hoy» configurable
  demo/
    semilla.ts          El mismo generador del prototipo (seed × 16807 mod 2147483647) y las
                        mismas semillas por módulo (2026, 77, 4242, 8080, 5151…): salen los
                        mismos clientes, sucursales, malls, técnicos, folios y fechas
    datos/*.ts          Generadores portados del prototipo, uno por módulo
    almacen.ts          Estado en memoria del servidor (un solo objeto en globalThis, que
                        sobrevive a la recarga en caliente) + reiniciar()
    *.repo.ts           Implementación demo de cada interfaz
lib/server/contexto.ts  Arma el Contexto desde la sesión: tipo de cuenta, rol, permisos,
                        cliente, sucursales visibles, vista cliente (solo lectura) y
                        «Mostrar RUT completos». Las Server Actions lo exigen con
                        exigirContexto(permiso) antes de llamar a un repo.
```

Reglas de la capa:
- Todo repo recibe el `Contexto` y **filtra en la capa de datos**: el cliente solo ve lo suyo y solo las sucursales de su alcance. El componente nunca filtra por seguridad.
- El **enmascarado del RUT** y el **ocultamiento de credenciales** se hacen en el repo, al devolver los datos. El RUT completo sale solo si el contexto es ADMIN con «Mostrar RUT completos» encendido.
- Lo que se crea o edita queda en el almacén y lo ven todas las vistas y perfiles. Por ejemplo, lo que el admin agenda para Puma lo ve Sofía Ayala.
- «Hoy» sale de `DEMO_HOY` (default `2026-11-25`).
- `DATA_SOURCE=demo` (default en esta etapa): el arranque no exige las variables `DB_*` ni abre el pool de SQL.
- Las Server Actions y los Route Handlers usan los nombres y firmas de §6 y llaman a `getRepos()`. Cada uno se escribe en la fase de su sección; en la fase 1 van solo los de sesión y demo.

Limitación conocida: el almacén vive en la memoria de **cada** instancia del servidor. En local (`npm run dev` / `start`) es uno solo. En Vercel cada instancia tiene el suyo y un despliegue lo reinicia, así que el demo puede verse distinto entre dos pestañas. Para mostrar el demo conviene una sola instancia.

### 0.2 Login demo
- Pantalla de login con el diseño final y los tokens nuevos. El prototipo no la tiene: es una pantalla nueva y la marco como diferencia.
- No se valida contra la BD. Se entra con una cuenta demo: escribiendo su correo o usuario (cualquier contraseña no vacía) o eligiéndola en la lista «Entrar como».
  - Harold Peralta, Administrador (admin)
  - Sofía Ayala, Administradora de Puma (cliente, todas las tiendas)
  - Rodrigo Pizarro, Jefe de zona de Puma (las regiones fuera de la Metropolitana, como en el prototipo)
  - un Jefe de tienda y una Cuenta de local, tomados del equipo de Puma que genera el prototipo
- La sesión usa la misma cookie firmada de hoy. `proxy.ts` y los layouts siguen protegiendo `/portal` y `/panel`.

### 0.3 Reglas que siguen vigentes en el demo
- Las contraseñas no se muestran nunca. La temporal se muestra una vez, con botón para copiar.
- Las credenciales en las notas de una visita se ocultan.
- Los RUT de terceros van enmascarados desde la capa de datos. Solo el admin tiene el interruptor «Mostrar RUT completos».
- Los datos de prueba se marcan con «Prueba».
- Teléfonos con +56 y 9 dígitos. RUT con dígito verificador.
- Las descargas funcionan con los datos demo:
  - acta en PDF (con el generador que ya existe, `lib/pdf/acta.ts`);
  - cotización en HTML imprimible, como el prototipo;
  - ZIP de actas y de evidencia, con imágenes de muestra (el demo no tiene fotos reales);
  - CSV;
  - ICS.
- Etiqueta **«Datos demo»** en la barra lateral y botón **«Reiniciar datos demo»** en el admin (con doble toque).

### 0.4 Fase 1 · Base
1. **Modo demo:** `DATA_SOURCE` y `DEMO_HOY`, arranque sin BD, etiqueta «Datos demo», `.env.example` actualizado.
2. **Lo que deja de usarse:** pasa a `_ELIMINADOS/`, excluido de `tsconfig` y `eslint`. Eso incluye las pantallas de `app/portal` y `app/panel`, `components/portal`, `components/panel`, `components/login` y los Route Handlers que leen la BD. Las consultas SQL de `lib/data/*` y `lib/server/*` se quedan donde están, sin usarse: son la base de la implementación SQL.
3. **Tokens y tipografía:** variables del prototipo (colores, radios, sombras, anillo de foco), Figtree y Outfit con `next/font`, `@theme` de Tailwind 4, CSS base (tarjeta, botones, inputs, chips, pills de estado).
4. **Shell:**
   - Barra lateral de cliente y de admin, con secciones y contadores que salen de los repos (rojos si son alertas).
   - Tarjeta del cliente, «Mi cuenta» y «Cerrar sesión».
   - Barra superior sticky con título y campana con su badge.
   - Cajón móvil bajo 1024 px, con overlay, trampa de foco y Escape.
   - Pie, `document.title` y estado de la ruta actual.
   - Botón de vista cliente (el mecanismo de solo lectura en el contexto; la pantalla de elegir cliente va en su fase).
5. **Login demo y sesión:**
   - Pantalla de login, lista «Entrar como», cerrar sesión.
   - Contexto con rol y alcance aplicado en el servidor.
   - Redirección según el tipo de cuenta.
6. **Capa de datos:**
   - Contratos e interfaces de los 14 repos.
   - Semilla, almacén y reiniciar.
   - Todos los generadores demo portados del prototipo. Ya en la fase 1, porque los contadores de la barra lateral los necesitan.
   - Las reglas (RUT, teléfono, credenciales, alcance, permisos, SLA).
7. **Componentes compartidos:**
   - Panel lateral (foco al abrir, Tab, Escape, vuelve el foco, anterior/siguiente), modal, diálogo de confirmación y botón de doble toque.
   - Toasts, KPIs que filtran, buscador con atajo `/`, menú de filtros con badge, chips con «Limpiar todo», pestañas y segmentado.
   - Lista que pasa de tabla a tarjetas bajo 820 px, paginación y estado vacío.
   - Selector de fechas (día y rango, con atajos, Limpiar/Aplicar/Hoy) y calendario mensual de agenda.
   - Menú ⋯, avatar, campo de teléfono +56, campo de RUT, campos de contraseña con medidor, contraseña de un solo uso con «Copiar» y etiqueta «Prueba».
   - Los gráficos van en la fase de cada sección.
8. **Rutas:** todas las del mapa de §3 existen. Las que todavía no tienen su fase muestran un estado vacío «Esta sección llega en su fase», como el aviso del prototipo.
9. **Página de componentes** (`/dev/componentes`, solo en desarrollo) para probar cada componente en 1440, 1024 y 390 px.
10. **Verificación:** `npm run typecheck` y `npm run lint` en verde; consola sin errores y sin scroll horizontal en los tres anchos (shell, login y página de componentes). Al cerrar: la lista de diferencias con el prototipo.

Lo que la fase 1 no trae: las pantallas de las secciones (cada una en su fase), los correos reales, el 2FA real y R2. En el demo, el 2FA y los adjuntos se ven y funcionan con una implementación demo cuando llegue su sección.

### 0.7 Estado de la fase 1 (28-11-2026): terminada y aprobada (29-11-2026)
- Datos demo: `lib/datos/demo/prototipo.json`, extraído ejecutando los generadores del propio prototipo con su semilla y en hora de Chile (`scripts/demo/extraer-datos-prototipo.mjs`). Salen exactamente sus clientes, sucursales, folios y fechas; `DEMO_HOY` desplaza todas las fechas juntas.
- Contratos: `lib/datos/contratos/comun.ts` y `modulos.ts`, en vez de un archivo por módulo. Repos: los 14 del plan más `NavegacionRepo` (contadores de la barra lateral) y `DemoRepo` (reinicio).
- Verificación: typecheck y lint en verde; 151 combinaciones (ruta × perfil × 1440/1024/390 px) sin errores de consola ni scroll horizontal; 20 pruebas de teclado y accesibilidad; build de producción sin `/dev/componentes`; sin `DEMO_PERMITIDO` el servidor no arranca; aviso de demostración fuera de localhost.
- Diferencias:
  1. **login: se usa el diseño existente del sistema** (29-11-2026, commit «Restaurar login original»). Vuelve el login de antes, sin cambios visuales: foto del mall con «Protegemos el retail con tecnología que no se detiene», logo de DMC, campos, «Mantener sesión», «¿Olvidaste tu contraseña?», «Ingresar», texto de ayuda y pie (`components/login/*`, `app/login/page.tsx`, `public/login/*`). Solo cambia la lógica: el campo dice «Correo o usuario»; «Entrar como» aparece solo con `DATA_SOURCE=demo`, como bloque plegable bajo el formulario; «Mantener sesión» deja una cookie de 14 días y, sin marcar, una de navegador (vence a las 8 h); «¿Olvidaste tu contraseña?» usa el flujo de la fase 1 (enlace de un solo uso, 1 hora, «Abrir el enlace» en demo) y `/login/restablecer` usa el mismo diseño; el aviso de demostración fuera de localhost queda como una etiqueta sobre el formulario; cerrar sesión vuelve a mostrar «Cerraste sesión correctamente». El login de la fase 1 (`app/login/page.tsx`, `FormularioLogin.tsx`, `restablecer/FormularioRestablecer.tsx` y sus estilos `lg-*`) pasa a `_ELIMINADOS/`. `CambioClave.tsx` sigue en `_ELIMINADOS/` hasta que vuelva el cambio de clave obligatorio (fases 8 y 20).

### 0.8 Estado de la fase 2 (29-11-2026): Dashboard del cliente, terminada y aprobada (29-11-2026)
- `app/portal/page.tsx` (lectura en el servidor) + `components/portal/dashboard/{Dashboard,Graficos}.tsx`. Capa de datos: `clientes.obtenerGarantia`, `sucursales.listarSucursales` y `visitas.listarVisitas` (año, sucursal y estado; el resto de filtros llega en la fase 4), siempre filtrados por cliente y alcance.
- Verificación: typecheck, lint y build en verde; con Sofía, los 11 bloques del dashboard calzan texto a texto con el prototipo y 12 de 15 interacciones dan lo mismo (las 3 restantes, abajo); Rodrigo ve solo sus 13 sucursales de regiones; jefe de tienda y cuenta de local no tienen dashboard (van a Mis sucursales); matriz de 151 combinaciones y 20 pruebas de teclado sin errores.
- Diferencias con el prototipo:
  1. «Ver N sucursales más» se oculta mientras hay búsqueda. En el prototipo queda visible con el número viejo y no hace nada (su CSS `display:block` le gana al atributo `hidden`).
  2. Todo se calcula con las sucursales y visitas del alcance de la cuenta. El prototipo tiene un solo usuario y un `POR_MES` fijo; para Sofía da exactamente lo mismo.
  3. Un aviso o KPI que lleva a una sección que el rol no ve se muestra sin enlace. No pasa con los cinco perfiles demo.
  4. «Sucursales con observaciones» abre `/portal/sucursales?k=observaciones`; Mis sucursales aplica ese filtro en la fase 3.
  5. En la vista cliente del admin, el saludo usa el nombre del admin (el prototipo muestra a Sofía). Se prueba en la fase 23, con el selector de cliente.
     **Decidido al aprobar:** el saludo no usa el nombre del admin, sino uno neutro con el del cliente (p. ej. «Portal de Puma»), para que quede claro que no es su cuenta. Se corrige en la fase 23 (ver §0.5).
  6. La tarjeta con plan de garantía está hecha, pero el demo no tiene plan (`GARANTIA = null`, como el prototipo): solo se vio el estado «Sin plan».

### 0.9 Estado de la fase 3 (29-11-2026): Mis sucursales, entregada (se siguió con la fase 4 por tu indicación del 29-11-2026)
- `app/portal/sucursales/page.tsx` (lectura en el servidor) + `components/portal/sucursales/MisSucursales.tsx`. Capa de datos: `clientes.obtenerCliente`, `clientes.obtenerGarantia`, `sucursales.listarSucursales` y `visitas.listarVisitas` (completadas, solo si la cuenta tiene `vis`), siempre filtrados por cliente y alcance. `nombreLocal` pasa a `lib/datos/reglas/texto.ts` (lo usan el dashboard y Mis sucursales).
- Lo que trae: encabezado, 4 KPIs que filtran, buscador con atajo `/`, filtros (ubicación, región, comuna y marca si hay más de una) con chips y «Limpiar todo», orden, vista tarjetas/tabla (bajo 820 px siempre tarjetas), paginación 10/20/50, estado vacío y panel de detalle (anterior/siguiente, flechas, Tab atrapado, Escape devuelve el foco, enlaces a la última visita, visitas anteriores, «Ver sus visitas» y «Reportar problema»).
- URL: `?k=` activa un KPI (lo usa «Sucursales con observaciones» del dashboard; un valor desconocido se ignora) e `?id=` abre el detalle (una sucursal fuera del alcance o inexistente no abre nada).
- Verificación: typecheck, lint y build en verde; con Sofía, 22 de 22 pasos dan lo mismo que el prototipo (KPIs, filtros, chips, búsqueda, vacío, orden, paginación, panel y su navegación); 17 pruebas de teclado; los cinco perfiles revisados (abajo); matriz de 151 combinaciones sin errores de consola ni scroll horizontal (salvo `/dev/componentes`, que no existe en producción).
- Perfiles: Sofía ve las 27; Rodrigo, sus 13 de regiones; el jefe de tienda y la cuenta de local entran directo a Mis sucursales y ven solo su tienda, con «Reportar problema» y «Ver sus visitas» (los dos roles tienen `tk` y `vis`). Ninguno abre por `?id=` una sucursal que no es suya.
- Diferencias con el prototipo:
  1. Singular cuando hay una sola sucursal o un solo mall («1 sucursal de Puma, en 1 mall…», «de 1 sucursal»). El prototipo siempre tiene varias y dice «sucursales» y «malls».
  2. El panel oculta «Última visita» y «Visitas anteriores», y el botón «Ver sus visitas», si la cuenta no tiene `vis`; «Reportar problema» se oculta sin `tk`. No pasa con los cinco perfiles demo.
  3. Abrir una sucursal deja `?id=` en la URL (se puede compartir o recargar) y quita `?k=`; el prototipo no cambia la URL.
  4. «Reportar problema» lleva a `/portal/tickets?nueva=<id>` y «Ver sus visitas» a `/portal/visitas?sucursal=<id>`; esas pantallas llegan en las fases 5 y 4, y hasta entonces muestran «Esta sección llega en su fase».
  5. Para el jefe de tienda y la cuenta de local, con una sola tienda, los KPIs, filtros, orden y paginación siguen ahí aunque aporten poco, igual que el prototipo. Si prefieres, se puede abrir el detalle directo o esconder la barra cuando hay una sola sucursal.

### 0.10 Estado de la fase 4 (29-11-2026): Visitas y su detalle, esperando aprobación
- `app/portal/visitas/page.tsx` + `components/portal/visitas/Visitas.tsx` (lista, KPIs, filtros, calendario de rango y selector «Sucursales visitadas»); `app/portal/visitas/[folio]/page.tsx` + `DetalleVisita.tsx` (detalle); `comun.tsx` y `navegacion.ts` (anterior/siguiente). Descargas: `app/api/portal/visitas/[folio]/acta` (PDF con `lib/pdf/acta.ts`) y `.../media?tipo=fotos|videos` (ZIP en streaming con `lib/zip/stream.ts`), autorizadas con `lib/server/apiCliente.ts`.
- Capa de datos (solo lo del cliente): `visitas.listarVisitas` con todos los filtros (año, sucursal, estado, técnico, región, comuna, mall, fechas, búsqueda), `visitas.detalleVisita`, `visitas.listarEvidencia` y `sucursales.detalleSucursal`, siempre filtrados por cliente y alcance. Contratos nuevos: `VisitaDetalle`, `Evidencia`, `Sucursal.direccion`, `FiltrosVisitas.comuna`. Reglas nuevas: `claveMall` (`reglas/texto.ts`) y `trazoFirma` (`reglas/firma.ts`). Muestras del demo: `lib/datos/demo/muestras.ts` (fotos JPEG y firma PNG con sharp; un aviso de texto por video).
- Verificación: typecheck, lint y build en verde. Con Sofía, la lista completa (82 visitas, 103 filas con los encabezados de mes) y 10 escenarios de filtros (con problemas, dos búsquedas, técnico, región + comuna, mall, mes anterior, año anterior, vacío, técnico + con problemas) dan exactamente lo mismo que el prototipo; los 82 detalles (texto, firma y orden de anterior/siguiente) también. 20 pruebas de teclado y estado (atajo `/`, selector con flechas y Escape, Filtros, calendario, Enter en una fila, flechas en el detalle, menú Descargar, descargas del PDF y del ZIP, filtros conservados al volver, «Limpiar todo», navegación desde Mis sucursales, tarjetas bajo 820 px). Matriz de 66 combinaciones (5 perfiles × rutas × 1440/1024/390 px) sin errores de consola ni scroll horizontal.
- Perfiles: Sofía ve 82 visitas en 25 de sus 27 sucursales; Rodrigo, 42 en 12 de sus 13 sucursales de regiones; la jefa de tienda (Camila Ortiz) no tiene visitas en su tienda en los datos demo y ve el estado vacío; la cuenta de local ve 5 visitas de su tienda, descarga fotos y videos, pero no el acta en PDF (su rol no tiene «Descargar actas en PDF»: el menú no la muestra y la ruta responde 403). Una visita fuera del alcance responde 404 en la página, el PDF y el ZIP. El admin sigue entrando al panel sin errores.
- Diferencias con el prototipo:
  1. Tocar una visita abre la página de detalle, que es lo que hace el prototipo en la práctica: su panel lateral «Acta» (con «Reportar problema» y «Descargar PDF») es código muerto, porque `openActa` hace `return` antes de abrirlo. No se construyó.
  2. Las descargas funcionan de verdad (el prototipo solo muestra un aviso «(simulado)»): el acta en PDF con el generador de sys_tecnicos, con fotos de muestra y la misma firma dibujada de la página; el ZIP de fotos con imágenes de muestra; el ZIP de videos con un aviso de texto por video, porque el demo no tiene videos. Los avisos dicen «Descargando el acta V-…» y «Preparando las fotos en un ZIP», sin «(simulado)».
  3. «Acta en PDF» se oculta si el rol no tiene el permiso `pdf` (la cuenta de local), y el servidor lo exige igual.
  4. El filtro Técnico lista solo los técnicos que aparecen en las visitas de la cuenta, en orden alfabético. El prototipo lista siempre sus 4 técnicos en orden fijo.
  5. Los filtros y la página se guardan en la sesión del navegador: al volver desde el detalle se ven igual (como el prototipo) y además sobreviven a recargar la pestaña.
  6. `?sucursal=` (desde «Ver sus visitas» de Mis sucursales) limpia los demás filtros, como el prototipo, y se quita de la URL.
  7. Sin ninguna visita (la tienda de la jefa de tienda): «Todavía no hay visitas realizadas en tus sucursales.» y un estado vacío sin «limpia los filtros». El prototipo siempre tiene visitas.
  8. Singular cuando corresponde («1 visita realizada», «de 1 sucursal»).
  9. Descargar el acta no deja todavía la línea «descargaste el acta» en «Mis cambios»: llega con Notificaciones (fase 10).
  10. Ver una foto o un video muestra el mismo aviso del prototipo («Las fotos y videos se cargan desde el servidor»); no hay visor.
  11. Se mantuvo una rareza del prototipo: en el selector «Sucursales visitadas», al buscar, el cuadro queda alto con espacio vacío. Se puede corregir si quieres.
  12. La dirección del acta en PDF es la del mall; en el demo las sucursales a la calle no tienen dirección.

### 0.11 Estado de la administración, primera mitad (30-11-2026): Dashboard, Clientes y su ficha, Sucursales, Malls, Cuentas del portal y Mi cuenta, esperando aprobación
- Rutas: `/panel`, `/panel/clientes`, `/panel/clientes/[id]`, `/panel/sucursales` (`?id=`, `?mall=`), `/panel/malls` (`?id=`), `/panel/cuentas` (`?id=`, `?nueva=`, `?tab=`), `/panel/perfil`. Componentes en `components/panel/**` (ProveedorAdmin con los formularios de cliente, sucursal y mall, panel de sucursal, menús ⋯ y confirmaciones; PanelCuenta; gráficos). Server Actions en `app/actions/panel/admin.ts`, cada una con su `// API: /admin/...`.
- Capa de datos: `lib/datos/demo/admin.ts` (escrituras de clientes, sucursales y malls; `PanelRepo` con dashboard, listas, cuentas, contraseñas pedidas, Mi cuenta y «Mis cambios»). Contratos nuevos en `modulos.ts` (ClienteAdm, SucursalAdm, MallAdm, SolicitudClaveAdm, DashboardAdm, PerfilAdm, CambioPropio).
- Menú: Visitas, Tickets, Trabajos planificados, Problemas y Cotizaciones del admin tienen `lista: false` y muestran «… aún no está rediseñada.». Conteos: Clientes activos, Sucursales no inactivas, Malls activos, Cuentas.
- Verificación: typecheck, lint y build en verde; recorrido automatizado (Playwright) de las 6 secciones y una ficha, creación y edición de cliente, sucursal, mall y cuenta, cambio admin → cliente → admin, Esc en los paneles, 1440/1024/390 px sin scroll horizontal y consola sin errores; la vista cliente (Sofía) sin cambios.
- Diferencias con el prototipo:
  1. «Ver su portal» funciona con cualquier cliente activo (el prototipo solo con Puma).
  2. La campana del admin abre un panel solo con «Mis cambios»; los avisos llegan con Notificaciones (fase 22).
  3. Roles y permisos se ve en solo lectura; crear, duplicar y editar roles queda para la segunda mitad.
  4. El estado de la sucursal en el formulario tiene tres opciones (activa, con observaciones, inactiva); el prototipo solo dos.
  5. Un cliente inactivo deja a sus cuentas sin acceso en la siguiente petición (el prototipo solo lo avisa).
  6. Las sucursales que el admin agrega a Puma aparecen también en su portal.

### 0.12 Campana (fase 10 y 22) y Trabajos / Cotizaciones a prueba de datos vacíos (30-11-2026)
- **Campana, cliente y admin:** `components/shell/Campana.tsx` (botón con número rojo, «9+», oculto en 0; panel Todo / Avisos / Mis cambios agrupado por Hoy / Ayer / Antes; «Marcar todo como leído»; «Qué quiero ver» con Avisar / Mostrar / Ocultar, propios cambios, aviso del navegador y sonido). Lectura: `GET /api/notificaciones` (el modo sale de la sesión; `?modo=` que no calza responde 409). Escrituras: `app/actions/notificaciones.ts`. Catálogo de eventos y reglas compartidas: `lib/notificaciones/comun.ts`. Demo: `lib/datos/demo/notificaciones.ts` (leídos y preferencias por «cuentaId:modo»).
  - El número se recalcula al leer y se vuelve a pedir en cada cambio de ruta; el panel se cierra con Esc, el fondo o al navegar y el foco vuelve a la campana.
  - Un aviso cuyo destino no existe en ese modo (p. ej. Visitas del admin) o que la cuenta no ve, avisa y no navega.
  - Si el GET falla o viene vacío: estado vacío (distinto por pestaña y por modo) y sin número. Las preferencias se guardan en la cuenta y, de respaldo, en el navegador.
  - «Mis cambios» del cliente: perfil, foto, avisos, contraseña, sesiones, descargas (acta, fotos/videos, cotización, .ics), tickets, trabajos, cotizaciones, despachos y cuentas de su empresa. Del admin: lo que ya registraba más sesiones y avisos.
  - Eventos nuevos respecto del prototipo: cliente «DMC propone la fecha de un trabajo» y «DMC te envía una cotización»; admin «Un cliente pide otra fecha» y «Un cliente pide una cotización».
- **Trabajos planificados y Cotizaciones y despachos** (cliente y, nuevo, admin en solo lectura con filtro por cliente): `components/portal/cargaSegura.ts` (lo principal decide el error; lo accesorio cae a vacío) y `components/portal/datosSeguros.ts` (normaliza arrays, textos, números, fechas y estados). Vacío → KPIs en 0 o «—», calendario vacío, estado vacío claro, filtros/buscador y .ics deshabilitados. Incompleto → «Sin sucursal», «Sin folio», «—» en el monto, etiqueta neutra «Sin dato» para estados desconocidos, fechas inválidas al final y fuera del calendario. Error → «No pudimos cargar los datos» + «Reintentar» (y `error.tsx` por sección). Cargando → `loading.tsx` con esqueleto. Conteos del menú: solo números válidos.
- **Parámetros de prueba** (solo demo o fuera de producción): `?mock=vacio|incompleto|error|lento` en las 4 pantallas y `?mock-notif=vacio|error|lento` para la campana.
- Verificación: typecheck, lint y build en verde; recorrido Playwright con 253 comprobaciones (campana en cliente, admin y vista cliente; 4 casos × 2 pantallas × cliente/admin × 1440/390 px; barrido de rutas de los 5 perfiles) sin errores de consola. La única diferencia: bajo 900 px la lista de cotizaciones oculta la columna de folio (como el prototipo); el detalle muestra «Sin folio».
- Pendiente admin: agendar, reprogramar y cancelar trabajos (fase 14) y crear/anular cotizaciones y agendar despachos (fase 16).

### 0.5 Orden de las fases siguientes (una por sección, con aprobación al cerrar cada una)
**Cliente:** 2 Dashboard · 3 Mis sucursales · 4 Visitas y su detalle · 5 Tickets · 6 Trabajos planificados · 7 Cotizaciones y despachos · 8 Credenciales de locales · 9 Mi perfil · 10 Notificaciones.
**Admin:** 11 Dashboard · 12 Visitas · 13 Tickets · 14 Trabajos planificados · 15 Problemas · 16 Cotizaciones y despachos · 17 Clientes · 18 Sucursales · 19 Malls · 20 Cuentas del portal · 21 Mi cuenta · 22 Notificaciones · 23 Vista cliente.

**Cambio de enfoque (29-11-2026): por ahora solo cliente; el admin queda en pausa.** Se siguen las fases de cliente en orden (4 a 10) y no se construye nada de admin, aunque la sección tenga su versión de admin: las rutas del panel siguen con «Esta sección llega en su fase». La capa de datos se hace solo para lo que necesita el cliente. Lo que conecta cliente y admin (p. ej. un trabajo que agenda el admin y ve el cliente) se prueba con los datos demo ya cargados, sin pantallas de admin. Cada fase se prueba con los cuatro perfiles de cliente (Sofía, Rodrigo, jefe de tienda y cuenta de local); del admin solo se revisa que siga entrando sin errores. Lo que queda para el admin se anota abajo.

#### Pendiente admin
- **Fase 23 (Vista cliente):** junto con el selector de cliente, el saludo del dashboard en la vista cliente deja de usar el nombre del admin y pasa a uno neutro con el nombre del cliente, p. ej. «Portal de Puma» (diferencia 5 de la fase 2, decidido el 29-11-2026).
- **Fase 23 (Vista cliente):** probar Visitas, el detalle y las descargas en la vista cliente. `lib/server/apiCliente.ts` ya deja pasar al admin solo en la vista cliente, con los permisos del administrador del cliente; no se probó porque falta el selector de cliente. (fase 4)
- **Fase 12 (Visitas del admin):** `visitas.listarVisitas` hoy solo responde para el cliente de la sesión y solo se usa con visitas completadas. El admin necesita todos los clientes, el filtro `cliente`, los estados programada/en curso/cancelada y los contadores por pestaña. Faltan también el CSV (RUT enmascarado, sin credenciales), el ZIP de actas (`POST /api/panel/visitas/actas.zip`), `GET /api/panel/visitas/[folio]/acta`, el panel con «Mostrar/Ocultar RUT completo» y las notas del técnico con el aviso de credenciales ocultas. (fase 4)
- **Fase 18 (Sucursales del admin):** `sucursales.detalleSucursal` y `listarSucursales` responden solo dentro del cliente de la sesión; el admin necesita cualquier sucursal (ficha, «Ver visitas», «Ver cliente»). `Sucursal.direccion` sale hoy de la dirección del mall; la del formulario del admin va aparte. (fase 4)

Cada fase se compara contra `portal-cliente.html` (pantallas, textos, filtros, acciones, validaciones y mensajes), se prueba en 1440, 1024 y 390 px sin errores de consola ni scroll horizontal, y cierra con la lista de diferencias, aunque sean mínimas. La tabla de fases de §8 queda para la etapa de datos.

### 0.6 Lo que pasa a `_ELIMINADOS/` en la fase 1
Se mueve con `git mv`, con la misma ruta debajo de `_ELIMINADOS/`: no se borra nada y el historial se conserva. `_ELIMINADOS/` queda fuera de `tsconfig`, `eslint` y el build.

| Qué | Archivos | Por qué |
| --- | --- | --- |
| Raíz de la app | `app/layout.tsx`, `app/globals.css`, `app/page.tsx` | Se reemplazan: tokens y tipografías del prototipo, entrada según la sesión demo |
| Login y cuenta | `app/login/page.tsx`, `app/cambiar-clave/page.tsx`, `app/mantenimiento/page.tsx`, `components/login/*` (12 archivos) | Login nuevo con el diseño del prototipo. El cambio de clave obligatorio vuelve con Credenciales y Cuentas (fases 8 y 20). Mantenimiento se rehace con los tokens nuevos . **Revertido para el login** (29-11-2026): `app/login/page.tsx` y 11 de los 12 archivos de `components/login` vuelven; ver §0.7, diferencia 1 |
| Server Actions viejas | `app/actions/auth.ts`, `app/actions/perfil.ts` | Validaban contra la BD; se reescriben con la capa de datos |
| Portal cliente viejo | `app/portal/(app)/**` (19 archivos), `app/portal/portal.css`, `components/portal/**` (22 archivos), `lib/pcliente/*` (7 archivos) | Pantallas y estilo anteriores al prototipo |
| Panel viejo | `app/panel/(app)/**` (20 archivos: incluye Garantías, Actividad, Catálogos, Usuarios, Auditoría, Logos y las fichas `[id]`), `components/panel/**` (6 archivos) | Pantallas y estilo anteriores; los módulos que el prototipo no tiene salen según P7 |
| Rutas API que leen la BD | `app/api/archivo/[tipo]/[id]`, `app/api/cliente/logo`, `app/api/panel/clientes/[id]/logo`, `app/api/perfil/foto`, `app/api/visita/acta/[folio]`, `app/api/visita/multimedia/[folio]` | Las descargas se rehacen en la fase de cada sección, con los datos demo y la ruta de §6 |

**Se quedan sin cambios** (los usará la implementación SQL): `lib/data/**`, `lib/db/**`, `lib/server/**`, `lib/contratos/**`, `lib/pdf/**`, `lib/zip/**`, `lib/acta/**`, `lib/schemas.ts`, `lib/log.ts`, `lib/cors.ts`, `app/api/salud`, `sql/**`, `public/**`, `docs/**`.

---

## 1. Lo que hay hoy en el repo

| Tema | Hallazgo |
| --- | --- |
| Framework | Next.js **16.4.3**, App Router, Server Components, Server Actions, `proxy.ts` (reemplaza a `middleware`). Docs locales en `node_modules/next/dist/docs/`. |
| React / TS | React 19.2.8, TypeScript 5 `strict` + `allowJs` (el portal actual está en `.js/.jsx`; el panel en `.tsx`). |
| Estilos | Tailwind **4** vía `@tailwindcss/postcss` (sin `tailwind.config`, `@import "tailwindcss"` en `app/globals.css`). En la práctica casi no se usan utilidades: los estilos son CSS propio (`app/portal/portal.css` 917 líneas, `components/panel/panel.css`, `login.module.css`). Tipografía actual Archivo (`next/font/google`). |
| Datos | SQL Server `DMC_Core` con `mssql` 12, SQL a mano parametrizado. `lib/db/pool.ts` (pool perezoso), `lib/data/sql.ts` (helpers), `lib/data/portal/*` (vistas `portal.v_*` con `WHERE cliente_id = @cliente` + `sp_set_session_context`), `lib/data/panel/*` (lee tablas de `clientes`, `tecnico`, `seguridad`). |
| Escrituras actuales | Solo login (`seguridad.intento_login`, `usuario*.ultimo_acceso_en`, clave), perfil (nombre/correo), foto de perfil y logo del cliente. |
| Auth | Login único `/login` contra `seguridad.usuario` (ADMIN/COORDINADOR → `/panel`) y `seguridad.usuario_cliente` (→ `/portal`). bcrypt 12, límite de intentos, cookie HMAC **sin estado en servidor** (`dmc_session`: k, id, uc, c=cliente_id, sv=sesion_version). `proxy.ts` + revalidación en cada layout. |
| Permisos panel | `lib/server/panelAcceso.ts`: ADMIN ve todo, COORDINADOR todo menos usuarios y auditoría. |
| Rutas actuales | `/portal/(app)/{dashboard,sucursales,sucursales/[id],visitas,visitas/[folio],tickets,trabajos-planificados,cotizaciones,credenciales,usuarios,perfil,notificaciones}`; `/panel/(app)/{clientes,clientes/[id],sucursales,sucursales/[id],malls,malls/[id],logos,visitas,visitas/[id],problemas,garantias,actividad,catalogos,usuarios,auditoria}`. API: `archivo/[tipo]/[id]`, `visita/acta/[folio]` (PDF con pdf-lib), `visita/multimedia/[folio]` (ZIP en streaming), logos, foto, salud. |
| Migraciones | `sql/migracion-NNN-tema.sql` + `migracion-NNN-revertir.sql`, serie propia en `portal.schema_version` (van en la 004). Usan `USE DMC_Core;`. Permisos de la app en el rol `sys_clientes_app` (mig. 003). |
| Env | `DB_*`, `SESSION_SECRET`, `HEALTHCHECK_TOKEN`, `CORS_ORIGENES`, `MAINTENANCE_DMC_USERS`, `APP_URL`. Sin proveedor de correo, sin almacenamiento de archivos externo. |
| CI | typecheck + lint + `npm audit`. Sin tests. Despliegue en Vercel (Node 24). |
| Cambio sin commit | `sql/migracion-003-permisos-de-la-app.sql` tenía un `*/` de más que rompía el script: deshecho (P18). |

---

## 2. Inventario del prototipo, sección por sección

### 2.0 Cómo se sincronizan hoy los datos (consultas 001 y 002, DMC_Core de producción, 28-11-2026)

Fuentes: consulta 001 (solo lectura), lo que informaste del script de carga y tu consulta extra de escrituras posteriores a la carga. Donde la consulta salió vacía o sin permiso, se dice tal cual.

| Datos | Mecanismo | Sentido | Cada cuánto | Qué pisa |
| --- | --- | --- | --- | --- |
| `clientes.cliente`, `marca`, `sucursal`, `mall` | **Dentro de la base, ninguno.** Sin esquema `dmc`, triggers de base, servidores vinculados, replicación, CDC, Change Tracking, orígenes externos ni dependencias a otra base. Sus triggers (`tg_*_actualizado`) solo sellan `actualizado_en`. **Fuera de la base:** el script manual `migracion/reconstruir.ps1` (lo informaste tú, no sale de la consulta) | `DMC_Contingencia.dmc` → DMC_Core | Manual. Última corrida: 24-11-2026 01:48 (coincide con la fecha de creación de las tablas, 01:46) | Todo: hace `DROP TABLE` y recarga. Hoy perdería lo escrito solo en la core: 7 clientes, 7 marcas, 10 sucursales y 1 mall creados o editados después de la carga |
| `tecnico.*` | Igual: ninguno dentro de la base. `tg_visita_cambio` escribe en `visita_estado_historial` y `tg_problema_cambio` ajusta `resuelto_en`; son triggers internos, no sincronizan. Hay 18 sinónimos en `tecnico` que apuntan a `clientes` y `seguridad` (las tablas que se movieron) | Mismo script manual | Manual (24-11) | Todo. Perdería 20 visitas creadas y 24 editadas, y 5 problemas. **Alguien ya escribe en `tecnico.*` de la core**: la consulta no dice quién |
| `seguridad.*` | Ninguno dentro de la base | Las tablas con fecha 24-11 01:46 vienen de la misma carga. `usuario_cliente` es de las 09:12 (aparte) | — | Si el script la recrea, perdería columnas y filas propias de la core (por confirmar) |
| `cot.*` | **No existe.** El legacy de cotizaciones está en `dmc_old` (34 tablas), que esta consulta no recorrió (lo cubre la consulta 003). La única mención de `dmc` en código es un falso positivo en `dmc_old.LeerDocumento` (un comentario) | No se sabe | No se sabe | No se sabe |
| `tickets.*` | Lo creó sys_tickets el 26-11 con su propio script; dentro de la base no se sincroniza | — | — | — |

**No se pudo verificar (falta de permisos):** jobs del SQL Agent y paquetes SSIS (sin SELECT en `msdb`; SSISDB no existe) y el uso de las tablas (falta VIEW SERVER PERFORMANCE STATE). **No está descartado que exista un job** que recargue o escriba.

**Conclusión:** no hay una sincronización automática visible que pise los maestros, pero sí una recarga manual que lo pisa todo cuando se corre, y los jobs siguen sin revisar. Por eso no cambié nada: `PORTAL_MAESTROS_EDITABLE=false` se mantiene como estaba decidido. Lo que hay que decidir está en Q0 (§9.3).

Convenciones del prototipo que se repiten en casi todas las vistas y que serán componentes compartidos:
**KPIs filtrables** (botón `aria-pressed`, flecha, color, número, subtítulo; tocar filtra la lista y se puede des-seleccionar), **barra** (buscador con `kbd /`, contador, menú «Filtros» con badge de cantidad, ordenar, vista Tarjetas/Tabla), **chips** de filtros activos con «Limpiar todo», **lista/tabla responsive** (tabla en escritorio, filas-tarjeta bajo 820 px, filas con Enter/Espacio), **paginación** (Filas 10/20/50 ó 20/50/100, anterior/siguiente, «x–y de n»), **estado vacío** (`<b>título</b> texto` + «limpia los filtros»), **panel lateral** (`role=dialog aria-modal`, foco al abrir, trampa de Tab, Escape, vuelve el foco al disparador, botones anterior/siguiente), **toasts** (`role=status`, 2,6 s), **confirmación de doble toque** (`confirm2`: el botón cambia a «¿Eliminar? Toca de nuevo» por 3,5 s), **menú ⋯ de acciones**, **modal** y **diálogo de confirmación** (`role=alertdialog`), **selector de fechas** compartido (día o rango, atajos, Limpiar/Aplicar/Hoy), atajo `/` enfoca el buscador de la vista, Escape cierra menús/paneles.

### 2.1 Estructura y navegación
- **Barra lateral** 248 px: logo DMC + campana (badge rojo con no leídas), sistema («Portal de clientes» / «… · Administración»), tarjeta del cliente (logo o iniciales, nombre, RUT) o «Estás en la vista de administración · Todos los clientes», **botón de modo** («Cambiar a vista admin *temporal*» / «Ir a la vista cliente»), navegación por secciones con contadores a la derecha (rojos si son alertas), pie con «Mi cuenta» (avatar, nombre, rol) y «Cerrar sesión».
- **Menú cliente**: Dashboard · *Operación*: Mis sucursales (n), Visitas (n), Tickets (abiertos, alerta), Trabajos planificados (próximos 7 días) · *Comercial*: Cotizaciones y despachos (por responder + por confirmar, alerta) · *Administración*: Credenciales de locales.
- **Menú admin**: Dashboard · *Operación*: Visitas, Tickets (vigentes, alerta), Trabajos planificados (piden otra fecha, alerta), Problemas (abiertos, alerta) · *Comercial*: Cotizaciones y despachos (solicitudes + por agendar/con problema) · *Clientes*: Clientes, Sucursales, Malls (activos), Cuentas del portal.
- **Barra superior** sticky 60 px: hamburguesa (<1024 px, menú como cajón con overlay, trampa de foco y Escape), título de la página, campana. `document.title = «{vista} · Portal de clientes[ · Admin] · Grupo DMC»`.
- **Pie**: «© 2026 Grupo DMC, Ideas Tecnológicas de Seguridad».
- Rutas extra sin menú: Mi perfil (cliente), Mi cuenta (admin), detalle de visita `visita-V-AAAA-NNNNN`, ficha de cliente `adm-cliente-{id}`.

### 2.2 CLIENTE · Dashboard
- **Identidad**: logo/iniciales, «Hola, {nombre}», nombre del cliente, razón social, pill RUT.
- **Requiere atención** (lista de botones): tickets de prioridad alta (rojo → Tickets), tickets abiertos (ámbar), garantía por vencer (≤ 60 días → baja a la garantía), sucursales con observaciones (→ Mis sucursales filtrado). Vacío: «Todo en orden · No hay tickets abiertos ni garantías por vencer.»
- **KPIs**: Sucursales (n · operativas · marcas) → Mis sucursales; Tickets abiertos (de prioridad alta) → Tickets; Garantías por vencer (plan vigente hasta / «Sin plan de garantía registrado») → garantía; Visitas con segmentado Semana/Mes/Año.
- **Visitas por mes** (gráfico de línea con tooltip, badge, nota, se redibuja al cambiar tamaño).
- **Visitas por sucursal** (donut + leyenda; hover/focus resalta; tocar filtra la tabla).
- **Plan de garantía** (tarjeta; null = sin plan).
- **Sucursales**: chips de marca, buscador «Buscar sucursal o comuna», orden (A–Z, Z–A, comuna, más tickets), cabeceras ordenables, 5 visibles + «ver más», contador, «Ir a Mis sucursales».

### 2.3 CLIENTE · Mis sucursales
- Lead, **KPIs**: Operativas, Con observaciones, Con tickets abiertos, Sin visita reciente (>180 días o nunca).
- Barra: buscar (sucursal, código, mall, comuna), contador, **Filtros** (Ubicación Todas/En mall/A la calle, Región, Comuna, Marca si hay >1), orden (nombre ±, visita ±, tickets, comuna), vista **Tarjetas/Tabla**, chips, paginación.
- **Panel de sucursal**: 1 Datos de la sucursal, 2 Última visita, 3 Visitas anteriores; anterior/siguiente; pie «Reportar problema» (abre el reporte rápido con la tienda) y «Ver sus visitas».

### 2.4 CLIENTE · Visitas
- Lead, **KPIs** (incluye «Sucursales visitadas», que abre el **selector de sucursales visitadas**: buscador, lista, «Ver todas las sucursales»).
- Barra: buscar (folio, sucursal, mall, técnico), **Filtros** (Región, Comuna, **Mall**, Sucursal, Técnico), **Fecha** (calendario de rango con atajos: últimos 7/30 días, este mes, mes anterior, este año, año anterior; Limpiar/Aplicar), chips, tabla (Fecha · Sucursal y motivo · Horario · Estado), paginación.
- **Acta en panel lateral** (solo lectura): 1 Motivo y trabajo realizado, 2 Problemas encontrados, 3 Fotos y video, 4 Recepción conforme (firmante, cargo, **RUT enmascarado**); pie «Reportar problema» y «Descargar PDF».
- **Página de detalle** `/visitas/{folio}`: Trabajo solicitado («Plan de calibración» o «Pedido por …»), Trabajo realizado, Observaciones del técnico (**credenciales ocultas**), Problemas levantados, Evidencia (Descargar todas las fotos / todos los videos, ZIP), lateral: Detalle de la visita, Último movimiento, Recepción conforme; menú «Acta en PDF».

### 2.5 CLIENTE · Tickets
- Lead (registrados, resueltos en el mes, % dentro de 48 h, promedio). **KPIs**: Vigentes, Esperan técnico, Fuera de plazo (>48 h, rojo), Por confirmar.
- Lista (Ticket · Tienda y equipo · Prioridad · Plazo · Estado), estados Ingresado/Asignado/En visita/Resuelto/Cerrado, plazo 48 h (restante, vencido, cumplido, fuera de plazo).
- **Panel resumen**: Plazo de atención, Solución de DMC, Datos del ticket, Lo que se reportó (credenciales ocultas), Últimos movimientos.
- **Reporte rápido** (panel): 1 Dónde (Zona, Mall, Tienda), 2 Qué pasa (tipos de falla multiselección con color: Conectividad, Falsa alarma, No detecta etiquetas, Daño físico, Energía, Sincronización TX/RX, Otros; Prioridad Baja/Media/Alta/Crítica con explicación; Descripción ≥ 10), 3 Contacto en tienda (nombre, teléfono +56 9 dígitos), 4 Fotos o video (opcional, máx. 5, ≤ 20 MB). Trampa de foco.
- Botones «Abrir sistema de tickets» y tarjeta «¿Necesitas más detalle? · Ver reportes» (enlaces externos `tickets.grupodmc.cl`).

### 2.6 CLIENTE · Trabajos planificados
- Lead (agendados, el próximo). **KPIs** filtrables: Esta semana, En {mes}, Por confirmar.
- Tipos: Todos / Calibraciones / Cotizaciones / Por ticket (+ «Visita realizada» en el calendario). Filtro por **tienda**, «Limpiar filtros», vista **Calendario (por defecto)** / Lista, botón Hoy.
- **Panel**: fecha grande, Qué se va a hacer, Dónde y quién, Para que todo salga bien, «¿No les sirve la fecha? · Pedir otra fecha» (fecha preferida con el selector compartido + motivo obligatorio), **Confirmar** (si es fecha propuesta), «Agregar a mi calendario» (.ics de uno). Cabecera: «Agregar a mi calendario» (.ics de los filtrados).
- Estados: Confirmado, Fecha propuesta, Pediste otra fecha.

### 2.7 CLIENTE · Cotizaciones y despachos
- **KPIs**, pestañas Cotizaciones / Despachos (con contadores), filtros (Todas, Por responder, Aprobadas, Rechazadas y vencidas / Todos, En curso, Por confirmar, Entregados), buscador. «+ Pedir cotización».
- **Cotización**: estados Por responder, Aprobada, Rechazada, Vencida, Anulada, Solicitada; Descargar (documento imprimible), **Aprobar** (N° OC solo letras/números/guion, horario de recepción, casilla obligatoria), **Rechazar** (motivo + comentario), **Preguntar** (al ejecutivo; responde por correo), «Qué pasó después», «Pedir de nuevo».
- **Despacho**: pasos Aprobada → Preparando → Agendado → En camino → Entregado; Seguimiento (transporte, N° Starken), «Ver en Trabajos planificados», «Agregar a mi calendario», **Sí, llegó completo** (conforme) o **Reportar un problema** (tipo + detalle). Quien recibió con RUT enmascarado.
- **Pedir cotización** (panel): Para qué tienda, Qué necesitas (opciones múltiples + detalle), Para cuándo.

### 2.8 CLIENTE · Credenciales de locales (cuentas de su empresa)
- Pestañas **Por tienda** / **Cuentas** / **Roles y permisos**.
- Por tienda: KPIs (Con cuenta de local, Con jefe de tienda, Sin cuenta propia), buscador, tabla (Tienda · Cuenta del local · Jefe de tienda) con «Crear»/«Asignar»; panel de tienda (cuenta del local, jefe de tienda, jefes de zona, administradores).
- Cuentas: buscador, tipos (Todas, Jefes de zona, Jefes de tienda, Cuentas de local, Administradores, Otros roles), tabla (Cuenta · Tipo · Ve · Estado); panel por bloques editables: Qué puede hacer, Qué tiendas ve (todas/varias por región/una), Datos de contacto, Contraseña (enviar enlace / **generar contraseña temporal mostrada una vez con Copiar**), Historial; Suspender / Reactivar / Reenviar invitación / Eliminar (doble toque).
- Nueva cuenta: Tipo de cuenta, Tienda (una por tienda para local/jefe de tienda), Regiones que ve, Usuario (4–40 letras, números, punto o guion, único), Nombre, Correo (de la tienda), Teléfono, Cómo entregas el acceso (invitación / contraseña temporal).
- Roles: lista + editor (nombre único, qué tiendas ve, descripción, permisos agrupados; ≥ 1 permiso), Duplicar, Eliminar, **Volver a los permisos de DMC** (los roles base son de DMC y el cliente puede ajustarlos).

### 2.9 CLIENTE · Mi perfil
- Datos personales: foto (JPG/PNG/WEBP ≤ 5 MB, recorte cuadrado, quitar), nombre, correo (es su usuario), teléfono +56 opcional (9 dígitos), Guardar/Descartar (habilitado solo con cambios).
- Contraseña: actual, nueva, repetir, ojo mostrar, medidor de fuerza, reglas (8+, mayúscula, número, símbolo, coinciden), distinta de la actual; error de «actual incorrecta» desde el backend.
- Tu acceso (rol, tiendas), Avisos por correo (Visitas realizadas, Tickets, Garantía por vencer), Sesiones abiertas (cerrar una / cerrar las demás).

### 2.10 Notificaciones (cliente y admin, panel lateral)
- Pestañas Todo / Avisos / **Mis cambios** (actividad propia), «Marcar todo como leído», tocar marca leída y navega.
- «Qué quiero ver» (configuración por evento: avisar / mostrar / ocultar), «Volver a lo recomendado», Guardar. Permiso de notificaciones del navegador.
- Eventos cliente: visitas (completa, inicia, agenda, reagenda/cancela, problema), tickets (cambio de estado, respuesta), y más. Eventos admin: problema abierto/resuelto, visita completa, contraseña pedida, invitación sin aceptar (3 días), cuenta creada por cliente, sucursales, etc.

### 2.11 ADMIN · Dashboard
KPIs generales; Visitas realizadas por mes (12 meses, todos los clientes); Problemas abiertos por tipo (donut); Clientes con más visitas este mes (barras); Antigüedad de los problemas abiertos (barra apilada 0–7, 8–30, 31–90, >90); Próximas visitas (→ Visitas); Problemas abiertos recientes (→ Problemas); Actividad reciente.

### 2.12 ADMIN · Visitas (solo filtros y descargas)
Pestañas Todas/Programadas/En curso/Completadas/Canceladas con contadores; buscador; panel de **Filtros** (Zona, Mall, Cliente, Técnico, Fecha con atajos Hoy/Próximos 7/Últimos 7/Últimos 30/Este mes/Mes anterior/Este año, Sucursal; Limpiar/Ver resultados); chips; tabla (Visita · Cliente y sucursal · Llegada · Estado); paginación 20/50/100. **Descargar**: CSV de la lista filtrada (RUT enmascarado, sin credenciales) y ZIP con un PDF por visita completada. Panel: Sucursal, Problemas, Fotos y video, Recepción conforme con **«Mostrar/Ocultar RUT completo»**, Notas del técnico (credenciales ocultas + aviso); «Ver sucursal», «Descargar acta».

### 2.13 ADMIN · Tickets
Lead, KPIs, buscador (ticket, cliente, tienda, serie, técnico), filtros Cliente/Técnico, tabla (Ticket · Cliente y tienda · Técnico · Prioridad · Plazo · Estado), paginación. Panel con **Acciones de admin**: asignar/reasignar técnico, marcar técnico en tienda, resolver (solución ≥ 10; el cliente tiene 72 h para confirmar), cerrar, reabrir, cambiar prioridad, mensaje al cliente. **Nuevo ticket** a nombre de un cliente (cliente → tienda, tipos, prioridad, descripción, contacto, teléfono, asignar ahora). Enlaces al sistema de tickets.

### 2.14 ADMIN · Trabajos planificados
KPIs: Esta semana, Hoy (técnicos en terreno), Piden otra fecha (rojo), Esperan al cliente. Tipos, filtros Cliente/Técnico, Calendario/Lista. Panel: **detección de choque** («{técnico} tiene otro trabajo a esa hora»), Marcar confirmado, **reprogramar / proponer fecha** (Fecha, Hora, Duración, Técnico, Apoyo), Cancelar trabajo (doble toque, avisa al cliente). **Agendar trabajo**: cliente → tienda, origen (plan / cotización con folio `COT-2026-0450` / ticket), título, tareas, fecha, hora, duración, técnico, apoyo, estado (confirmado o propuesto).

### 2.15 ADMIN · Problemas («Tiendas con problemas»)
Resumen «Sin cerrar» + **waffle** (cada cuadro un problema por días; tramos 0–7, 8–15, 16–30, 31–60, >60; tocar tramo filtra), estadísticas, buscador, Filtros (Estado: Sin cerrar/Abierto/Agendado/Espera repuesto/Sin visita agendada/Resuelto/Todos; Tipo; Cliente), chips, split lista de tiendas / detalle (‹ Todas las tiendas, Ver la sucursal, **Agendar visita**, editar Estado y Tipo con bitácora), CSV.

### 2.16 ADMIN · Cotizaciones y despachos
KPIs, pestañas, filtros (Todas/Solicitudes/Esperan al cliente/Aprobadas/Rechazadas y vencidas; Todos/Por agendar/Agendados/En camino/Con problema/Entregados), Cliente, Ejecutivo, buscador. Solicitud: Descartar (doble toque) / Crear cotización. Cotización: Descargar, **Recordar**, **+15 días**, **Anular** (doble toque), **Reactivar 15 días**, **Registrar aprobación** (cómo aprobó + OC), Agendar trabajo. Despacho: **agendar** (fecha, franja, transporte, N° de seguimiento Starken), **Marcar en camino**, **Registrar la entrega** (nombre + RUT validado; se guarda enmascarado hacia afuera), **resolver problema** (nota). **Nueva cotización**: cliente, tienda, título, ejecutivo, ítems (código del catálogo, cantidad > 0, descuento ≤ 50 %), validez 15/30 días, observaciones.

### 2.17 ADMIN · Clientes, Sucursales y Malls (CRUD)
- **Clientes**: KPIs (activos, usan el portal, sin cuenta, sin visitas este año), filtros (estado, cantidad de sucursales), orden, CSV, «+ Nuevo cliente», tabla, marca **«Prueba»** (registro de prueba en producción), panel (visitas por mes, marcas, cuentas del portal, «Crear la primera cuenta»), **ficha** `/clientes/{id}`: logo (PNG/JPG/WEBP/SVG ≤ 2 MB, subir/quitar), KPIs, gráficos, cobertura, problemas abiertos, sucursales por región, tabla de sucursales con buscador/orden/paginación/CSV, cuentas del portal, «Editar», «Ver su portal», menú ⋯ (desactivar/activar).
- Formulario cliente: razón social, RUT (DV, único), nombre fantasía (único), marcas (no se puede quitar una marca con sucursales), en plan de calibración, garantía 1–120 meses, estado, notas. **Desactivar** pregunta si arrastra sus sucursales; **activar** las reactiva.
- **Sucursales**: KPIs (sin problemas, con problemas, sin visita reciente, garantía vigente), filtros (cliente, región, comuna, garantía, estado), orden, CSV, panel (problemas abiertos, datos), Ver visitas / Ver cliente. Formulario: cliente, marca, mall (o «+ Agregar un mall nuevo…»), nombre (único por cliente/marca), dirección, comuna, región, código interno, teléfono, fecha de instalación (no futura), remota, garantía propia 1–120, plan de calibración, estado, notas. No se agrega sucursal a cliente inactivo.
- **Malls**: KPIs, filtros (región, comuna, estado), orden, CSV, panel (clientes, sucursales, ubicación, Ver en el mapa, Ver visitas, Ver sus sucursales), **modal** crear/editar (nombre único con alias, dirección, comuna, región). Un mall tiene una sola dirección que heredan sus sucursales.

### 2.18 ADMIN · Cuentas del portal
Pestañas Cuentas / **Contraseñas pedidas** (Enviar enlace, Generar clave temporal, Descartar) / Roles y permisos. KPIs (activas, invitaciones pendientes, suspendidas, creadas por los clientes), filtros (cliente, rol, estado, creada por), orden. Panel por bloques (qué puede hacer, qué sucursales ve con reglas por rol, contacto, contraseña, historial), crear (cliente, nombre, correo único, teléfono, rol, alcance, entrega), suspender/reactivar/eliminar (doble toque). Roles: nuevo, duplicar, eliminar, permisos.

### 2.19 ADMIN · Mi cuenta
Datos (foto, nombre, correo, teléfono, cargo), contraseña (mismas reglas), Tu acceso, Avisos por correo (contraseñas pedidas, problemas nuevos, cuentas creadas por clientes, resumen semanal lunes 8:00), **Seguridad: verificación en dos pasos** y sesiones abiertas.

---

## 3. Mapa de rutas en Next.js

Propuesta: se mantienen las dos superficies que ya protege `proxy.ts`. El hash del prototipo pasa a rutas reales; los paneles laterales se pueden abrir por enlace con `?id=` (sirve el botón atrás).

| Prototipo | Cliente (`/portal`) | Prototipo | Admin (`/panel`) |
| --- | --- | --- | --- |
| `#dashboard` | `/portal` | `#adm-dashboard` | `/panel` |
| `#mis-sucursales` | `/portal/sucursales` | `#adm-visitas` | `/panel/visitas` |
| `#visitas` | `/portal/visitas` | `#adm-tickets` | `/panel/tickets` |
| `#visita-V-…` | `/portal/visitas/[folio]` | `#adm-trabajos` | `/panel/trabajos-planificados` |
| `#tickets` | `/portal/tickets` | `#adm-problemas` | `/panel/problemas` |
| `#trabajos` | `/portal/trabajos-planificados` | `#adm-cotizaciones` | `/panel/cotizaciones` |
| `#cotizaciones` | `/portal/cotizaciones` | `#adm-clientes` / `#adm-cliente-{id}` | `/panel/clientes` / `/panel/clientes/[id]` |
| `#credenciales` | `/portal/credenciales` | `#adm-sucursales` | `/panel/sucursales` |
| `#mi-perfil` | `/portal/perfil` | `#adm-malls` | `/panel/malls` |
| notificaciones | panel lateral (sin ruta) | `#adm-cuentas` | `/panel/cuentas` |
| | | `#adm-perfil` | `/panel/perfil` |

Sin cambios: `/login`, `/cambiar-clave`, `/mantenimiento`. Rutas que hoy existen y el prototipo no tiene: ver P7.

---

## 4. Estructura de carpetas y componentes compartidos

```
app/
  portal/(app)/layout.tsx            Shell en modo cliente (sesión + cliente_id)
  portal/(app)/{page,sucursales,visitas,visitas/[folio],tickets,trabajos-planificados,cotizaciones,credenciales,perfil}/page.tsx
  panel/(app)/layout.tsx             Shell en modo admin
  panel/(app)/{page,visitas,tickets,trabajos-planificados,problemas,cotizaciones,clientes,clientes/[id],sucursales,malls,cuentas,perfil}/page.tsx
  actions/portal/*.ts  actions/panel/*.ts  actions/auth.ts      escrituras (ver P4)
  api/portal/...  api/panel/...      descargas: PDF, ZIP, CSV, ICS
components/
  ui/        Button, Card, Badge, StatusPill, Chip/ChipBar, Tabs, Segmented, SearchInput (atajo /),
             FilterMenu, KpiGrid + KpiButton (filtrables), DataList (tabla ↔ tarjetas), Pagination,
             EmptyState, Toast (provider), ConfirmButton (doble toque), SidePanel (foco, Tab, Esc,
             anterior/siguiente), Modal, ConfirmDialog, ActionMenu (⋯), DatePicker + DateRange
             (calendario compartido), CalendarMonth (agenda), Avatar, LogoCliente, PhoneInput (+56),
             RutInput, PasswordFields + Medidor, FileInput, OneTimeSecret (clave temporal + Copiar),
             TestDataFlag («Prueba»)
  charts/    LineChart, Donut, HBars, StackBar, Waffle (SVG propio, como el prototipo)
  shell/     Sidebar, Topbar, MobileDrawer, ModeSwitch, NotificationsPanel
  portal/<sección>/…   panel/<sección>/…
lib/
  dominio/   rut.ts (DV, formato, enmascarar), telefono.ts (+56, 9 dígitos), credenciales.ts (ocultar),
             fechas.ts, ics.ts, csv.ts, sla.ts (48 h / 72 h), permisos-portal.ts
  data/portal/*  data/panel/*        consultas (una función por consulta, como hoy)
  server/alcance.ts                  sucursales visibles según rol y alcance de la cuenta (backend)
styles/tokens.css                    variables del prototipo (+ @theme de Tailwind 4)
_ELIMINADOS/                         lo que deja de usarse (excluido de tsconfig y eslint)
```

Tokens que salen del prototipo: `--purple #6A1F7E`, `--purple-hover #5A176C`, `--purple-deep #2A0A36`, `--lilac #C39BD3`, `--lilac-soft #F3EAF7`, `--lilac-line #E7D7EE`, `--paper #fff`, `--canvas #F6F3F8`, `--ink #231A29`, `--muted #6B6272`, `--line #E4DCE9`, `--track #EDE7F1`, `--grey #8E8696`, ámbar/rojo/verde (+ soft), `--ring`; radios 16 (card), 14 (menú), 12, 10 (botón), 8; sombra de menú `0 12px 32px rgba(35,26,41,.12)`; Figtree (texto, 14 px/1.45) y Outfit (títulos, números) con `next/font/google`; paleta de gráficos `#6a4ce2 #00b894 #f47230 #257de0 #ee7fac #f2a600 #008a17`. Quiebres: 1023 px (barra lateral → cajón) y 820 px (tablas → tarjetas).

---

## 5. Modelo de datos

Reglas: una sola base (DMC_Core); nada de API HTTP entre sistemas internos; **antes de crear una tabla se reutiliza la que exista**; las tablas nuevas llevan `activo`/`eliminado` (baja lógica), `creado_en`/`creado_por` y `actualizado_en`/`actualizado_por`, y cada migración otorga los permisos al rol `sys_clientes_app`. Fuente: consultas 001 y 002 (estructura, sin filas) y el `001_tickets_esquema.sql` de sys_tickets.

### 5.1 Esquemas que hay en DMC_Core
| Esquema | Qué es | El portal |
| --- | --- | --- |
| `clientes` (10 tablas) | Maestros: cliente, marca, sucursal, mall, contacto, persona_local, catálogo de cargos, logo | Lee; escribe los maestros detrás de `PORTAL_MAESTROS_EDITABLE` (D1). `cliente_logo` es del portal |
| `tecnico` (52 tablas, 6 vistas) | Sistema de técnicos | Solo lee (D1). Escrituras detrás de `PORTAL_PROBLEMAS_EDITABLE` / `PORTAL_AGENDA_EDITABLE` |
| `seguridad` (11 tablas) | Cuentas del equipo DMC y de clientes | Lee y escribe lo de cuentas (§5.2) |
| `portal` (1 tabla, 7 vistas) | `schema_version` + vistas `portal.v_*` | Propio |
| `tickets` (19 tablas, 7 vistas) | **Lo creó sys_tickets** el 26-11 (versión más nueva que su `001_tickets_esquema.sql`): tickets, eventos, comentarios, adjuntos (`almacen_clave`), equipos, catálogos, `usuario_perfil` (perfil y cargo de la cuenta de cliente), `usuario_sucursal` (tiendas que ve), `notificacion`, `notificacion_lectura`, `cotizacion`, `despacho`, `credencial_local` | Se reutiliza (§5.3). Columnas exactas: consulta 003 |
| `dmc_old` (34 tablas, 1 vista) | Copia del legacy de cotizaciones y notas de venta (`DOC_ADMINISTRATIVO`, `DOC_ADMINISTRATIVODETALLE`, `maestro`, `cliente`, `SUCURSAL`, `COD_SII`…). Tiene una tabla de usuarios con columna de contraseña | Solo lee (C1). Estructura: consulta 003 |
| `cot`, `tk`, `bod` | **No existen** | — |

Hay además dos proyectos con esquema propuesto pero **no creado** en la base: sys_bodega (`Producto`, `Stock`, `Despacho`, `DespachoLinea`, `Movimiento`, `Bodega`) y sys_planificacion (`[plan]`). Los nombres de despachos se alinean con sys_bodega para que después lo pueda usar.

### 5.2 Seguridad: lo que hay contra lo que diseñé
| Necesidad | Lo que diseñé | Lo que hay en `seguridad` | Decisión propuesta |
| --- | --- | --- | --- |
| Login con usuario (D6) | columna `usuario` | `usuario_cliente` tiene solo `email` (único). `intento_login` guarda el identificador en `email` nvarchar(160) | **Agregar** `usuario_cliente.usuario` nvarchar(40) NULL + índice único filtrado `WHERE usuario IS NOT NULL`. `intento_login.email` guarda lo que se escribió (correo o usuario): sin cambios |
| Teléfono de la cuenta de cliente | en `portal.cuenta` | `usuario_cliente` no tiene; `usuario` (equipo) sí (`telefono` nvarchar(30)) | **Agregar** `usuario_cliente.telefono` varchar(12) NULL (formato `+569XXXXXXXX`). Equipo: se reutiliza `usuario.telefono` |
| Cargo | en `portal.cuenta` | Cliente: `tickets.usuario_perfil.cargo`. Equipo: no hay | Cliente: se **reutiliza** `tickets.usuario_perfil.cargo`. Equipo: tabla nueva `portal.perfil_equipo (usuario_id, cargo)` para no tocar `seguridad.usuario`, que es de sys_tecnicos |
| Sesiones (D8) | `seguridad.sesion` | No hay. Hoy: `sesion_version` en `usuario` y `usuario_cliente` | **Crear** `seguridad.sesion`. Se conserva `sesion_version` (cambiar la clave la sube y revoca todo) |
| 2FA (D9) | `dos_pasos`, `dos_pasos_recuperacion` | No hay | **Crear** las dos |
| Invitaciones y enlaces de clave | `seguridad.cuenta_token` | No hay | **Crear** |
| Contraseñas pedidas | — | `solicitud_password` (email, `usuario_id` → **solo** `seguridad.usuario`, estado PENDIENTE/ATENDIDA/DESCARTADA) | Se **reutiliza sin cambios**: la solicitud de una cuenta de cliente se reconoce por `email` (con `usuario_id` NULL) |
| Auditoría de la vista cliente (D5) y de «Mostrar RUT completos» | `portal.vista_cliente` | `auditoria` (usuario_id, usuario_email, accion varchar(40), entidad varchar(30), entidad_id, detalle, ip), sin FK | Se **reutiliza** `seguridad.auditoria`: `VISTA_CLIENTE_ENTRAR` / `VISTA_CLIENTE_SALIR` (entidad `cliente`, con la sesión en el detalle) y `RUT_COMPLETO_MOSTRAR`. Ya no hace falta `portal.vista_cliente` |
| Roles del panel | — | `usuario_rol` (ADMIN/COORDINADOR/TECNICO, con triggers que validan), `rol`, `rol_permiso` | Se reutiliza tal cual |
| Fotos | — | `usuario_foto` (equipo) y `usuario_cliente_foto` | Se reutilizan |

Riesgo a tener en cuenta: `migracion/reconstruir.ps1` borra y recarga las tablas copiadas desde `DMC_Contingencia`. Si se vuelve a correr, puede perder lo escrito solo en la core y las columnas agregadas a una tabla que recrea. `usuario_cliente` se creó a las 09:12 del 24-11, aparte de la carga de las 01:46, pero hay que confirmar que el script no la toca antes de aplicar la migración que le agrega columnas.

### 5.3 Cuentas de cliente, roles y alcance: lo que hay contra lo que diseñé
| Necesidad (prototipo) | Lo que diseñé | Lo que hay | Decisión propuesta |
| --- | --- | --- | --- |
| Tipo de cuenta: administrador, jefe de zona, jefe de tienda, cuenta de local | `portal.rol` (4 base + propios) | `tickets.usuario_perfil.perfil` con CHECK (en el repo de sys_tickets: `CLIENTE_ADMIN`, `CLIENTE_TIENDA`, `CLIENTE_OPERACIONES`; en producción, por confirmar con la consulta 003) | Se **reutiliza** `perfil` como tipo base y no se le agregan valores (es de sys_tickets). Lo que no alcanza a distinguir va en `portal.cuenta.rol_id`. Ver Q2 |
| Roles propios del cliente y sus permisos (P28) | `portal.rol`, `rol_permiso`, `rol_ajuste_cliente` | No hay | **Crear** |
| Tiendas que ve | `portal.cuenta_alcance` | `tickets.usuario_sucursal` (cuenta → sucursal; un trigger valida que sea del mismo cliente). El administrador ve todas sin filas | Se **reutiliza** para las tiendas explícitas. **Crear** solo `portal.cuenta_region` para el jefe de zona por región (las sucursales nuevas de la región entran solas) |
| Estado invitada/activa/suspendida, quién la creó, historial | `portal.cuenta`, `cuenta_bitacora` | `usuario_cliente.activo` + `motivo_inactivo` (obligatorio si está inactiva) | Suspender = `activo = 0` con motivo (se reutiliza). «Invitación pendiente» = token vigente sin usar (`seguridad.cuenta_token`). **Crear** `portal.cuenta` (rol_id, creada_por) y `portal.cuenta_bitacora` |

### 5.4 Tickets: el prototipo contra `tickets.*`
| Prototipo | `tickets.*` (según el repo de sys_tickets; se confirma con la consulta 003) | Cómo queda |
| --- | --- | --- |
| Varios tipos de falla por ticket | `ticket.tipo_falla_codigo` (uno) + `subcategoria_id` | Ver Q3 |
| Estados Ingresado, Asignado, En visita, Resuelto, Cerrado | `catalogo_estado` (por defecto `NUEVO`; `RESUELTO`, `CERRADO`, …) con `abierto` | Se mapean con la consulta 003 |
| Prioridad Baja, Media, Alta, Crítica; plazo de 48 h | `catalogo_prioridad` (por defecto `MEDIA`) con `sla_horas` | Se reutiliza; el plazo sale de `sla_horas` |
| Contacto en tienda (nombre, teléfono) | `ticket.contacto_nombre`, `contacto_telefono` (+ cargo, horario) | Se reutiliza |
| Descripción de al menos 10 caracteres | CHECK de al menos 12 | **Se usan 12** (manda la base). Diferencia con el prototipo |
| Fotos o video: 5 archivos de hasta 20 MB | `ticket_adjunto` (jpeg/png/mp4, hasta 25 MB, `almacen_clave` = ruta en R2) | Se reutiliza; el portal limita a 5 y 20 MB (D10) |
| Movimientos y mensajes de DMC | `ticket_evento` (crea, asig, nota, visita, est, res, cierre) y `ticket_comentario` (`interno` = nota de DMC) | Se reutilizan; el cliente lee solo `v_ticket_comentario_cliente` |
| Equipo (modelo, ubicación, serie) | `equipo` + `catalogo_modelo_equipo` | Se reutiliza (P24 resuelta) |
| Confirmar solución / Sigue fallando | — | Cambio de estado + `ticket_evento`; sin columnas nuevas |

Consecuencia: **ya no se crea el esquema `tk`** (D2 decía «crea las tablas en un esquema propio»). Ver Q1.

### 5.5 Notificaciones
| Prototipo | Lo que hay | Decisión propuesta |
| --- | --- | --- |
| Avisos al cliente y al admin, de muchos eventos (visitas, tickets, trabajos, cotizaciones, cuentas), leída una por una, preferencias por evento | `tickets.notificacion` (solo cliente, CHECK con 6 tipos de tickets/visita/sistema) + `notificacion_lectura` (marca «leído hasta», no una por una) | **Crear** `portal.notificacion`, `portal.notificacion_lectura` (por aviso) y `portal.notificacion_preferencia`. El portal muestra además los avisos de `tickets.notificacion` del cliente, solo lectura, para no duplicar lo que genere sys_tickets. Ver Q4 |

### 5.6 Cotizaciones y despachos
- **Cotizaciones (C1 → D13):** el legacy está en `dmc_old`, no en `cot`. El portal solo lee. Lo que agrega (aprobación, rechazo, preguntas, solicitudes, recordatorios, validez extendida) va en tablas `portal.cotizacion_*` por folio. Además existe `tickets.cotizacion` (código, sucursal, fecha, monto, estado en texto libre), de sys_tickets. Cuál es la fuente para el portal: Q5.
- **Despachos:** D2 pide crear `despacho`, `despacho_item` y `despacho_evento` en un esquema que pueda usar bodega. Existe `tickets.despacho` (código, sucursal, fecha, estado en texto, `numero_guia`), mínima y de sys_tickets, y sys_bodega propone `Despacho` / `DespachoLinea`. Propongo mantener D2 con un esquema nuevo `bodega` y columnas alineadas con sys_bodega, sin tocar `tickets.despacho`. Ver Q6.
- **Para cuando se conecte el legacy:** qué debería leer el legacy y qué escribiría el portal en sus tablas va en §5.8.

### 5.7 Estados de problema: prototipo contra el catálogo real
`tecnico.catalogo_problema_estado`: `ABIERTO` (Abierto, 1), `AGENDADO` (Agendado, 2), `PENDIENTE` (Espera repuesto, 3), `RESUELTO` (Resuelto, 4). `catalogo_problema_gestion` está vacío.

| Prototipo | Catálogo | Nota |
| --- | --- | --- |
| Abierto | `ABIERTO` | Calza |
| Agendado | `AGENDADO` | Calza. El vínculo con la visita está en `tecnico.problema_visita_resolucion` (lo usa `tecnico.v_problema_abierto.agendado`) |
| Espera repuesto | `PENDIENTE` | Calza: el nombre del catálogo es «Espera repuesto» |
| Resuelto | `RESUELTO` | Calza. `tg_problema_cambio` llena `resuelto_en` solo |
| Filtro «Sin cerrar» | `estado <> 'RESUELTO'` | No es un estado: mismo criterio que `v_problema_abierto` |
| Filtro «Sin visita agendada» | sin cerrar y sin fila en `problema_visita_resolucion` | No es un estado: se calcula |
| Filtro «Todos» | — | No es un estado |

No sobra ni falta ningún estado: no se inventa nada en `tecnico.*`. La bitácora del problema en el panel lee `tecnico.problema_historial`, en solo lectura.

### 5.8 Cotizaciones del legacy: para el día que se conecte (C1)
Con `PORTAL_COTIZACIONES_EDITABLE=false` (default), el admin ve las cotizaciones en solo lectura: no aparecen «+ Nueva cotización», «Anular» ni «Reactivar». «Recordar» y «+15 días» sí funcionan, porque escriben en tablas del portal.

**Lo que tendría que leer el legacy de las tablas del portal:** `portal.cotizacion_aprobacion` (folio, fecha, cuenta que aprobó o vía si la registró DMC, N° de OC, horario de recepción) y `portal.cotizacion_rechazo` (folio, fecha, cuenta, motivo, comentario). Con eso puede marcar la cotización como aceptada o rechazada en su propio estado.

**Lo que escribiría el portal en el legacy:** no se puede detallar todavía tabla por tabla. La consulta 002 no recorrió `dmc_old` (buscaba `cot`), así que no tengo sus columnas. Lo único visible es lo que usa el procedimiento `dmc_old.LeerDocumento`:

| Tabla | Columnas que se ven | Para |
| --- | --- | --- |
| `DOC_ADMINISTRATIVO` | `ID_DOCADMINISTRATIVO`, `FOLIO_DOC`, `FECHA_DOCUMENTO`, `SERCUE` (tipo de documento; el ejemplo usa `0046`), `RUT_RECEPTOR`, `OBSERVACIONES`, `ID_CLIENTE` | Cabecera de la cotización (crear); estado o fecha de vencimiento (anular, reactivar), si existen esas columnas |
| `DOC_ADMINISTRATIVODETALLE` | `ID_DOCADMINISTRATIVODET`, `ID_DOCADMINISTRATIVO`, `LINEA`, `ID_MAESTRO`, `CODIGO_MAESTRO`, `CANTIDAD`, `VALOR_UNITARIO`, `DESCUENTOS`, `TOTAL_LINEA` | Ítems de la cotización |
| `maestro` | `id_maestro`, `descripcion` | Catálogo de productos (solo lectura) |
| `cliente`, `SUCURSAL` | `ID_CLIENTE`, `RZN_SOCIAL`, `RUT_CLIENTE`, `NOMBRE_SUCURSAL`, … | Ids **propios del legacy**, distintos de `clientes.cliente.id`: hay que mapearlos (Q5) |

La tabla completa, columna por columna, se arma con la consulta 003. Dos cosas a confirmar: el folio del legacy es numérico (`FOLIO_DOC` + `SERCUE`), no `COT-2026-0418` como en el prototipo, y la clave de las tablas `portal.cotizacion_*` sería el par (`SERCUE`, `FOLIO_DOC`).

### 5.9 Tablas nuevas (lista final propuesta)
| Esquema | Tabla | Fase |
| --- | --- | --- |
| `seguridad` | `sesion`, `dos_pasos`, `dos_pasos_recuperacion`, `cuenta_token`; columnas `usuario_cliente.usuario` y `usuario_cliente.telefono` | 1 |
| `portal` | `registro_prueba` | 1 |
| `portal` | `cuenta`, `cuenta_region`, `cuenta_bitacora`, `rol`, `rol_permiso`, `rol_ajuste_cliente`, `perfil_equipo` | 6 |
| `portal` | `notificacion`, `notificacion_lectura`, `notificacion_preferencia`, `aviso_correo` | 7 |
| `portal` | `trabajo` (1:1 con `tecnico.visita`), `trabajo_evento`, `calendario_suscripcion` | 8 |
| `tickets` | ninguna, si Q3 se resuelve sin tablas (si hay varios tipos por ticket: `portal.ticket_tipo_falla`) | 9 |
| `portal` | `cotizacion_solicitud`, `cotizacion_aprobacion`, `cotizacion_rechazo`, `cotizacion_pregunta`, `cotizacion_recordatorio`, `cotizacion_validez` | 10 |
| `bodega` | `despacho`, `despacho_item`, `despacho_evento` (con espacio para guía, despacho parcial y reserva de stock) | 10 |

Ya no se crean: `tk.*` (se reutiliza `tickets.*`), `portal.vista_cliente` (se usa `seguridad.auditoria`) y `portal.cuenta_alcance` (se usa `tickets.usuario_sucursal` + `portal.cuenta_region`).

### 5.10 Variables de entorno nuevas
| Variable | Default | Uso |
| --- | --- | --- |
| `PORTAL_MAESTROS_EDITABLE` | `false` | CRUD de clientes, sucursales y malls. En `false` no se ven los botones y las Server Actions responden 403 |
| `PORTAL_PROBLEMAS_EDITABLE` | `false` | Editar y agendar problemas (escribe en `tecnico.*`) |
| `PORTAL_AGENDA_EDITABLE` | `false` | Agendar, reprogramar y cancelar trabajos (escribe en `tecnico.visita`) |
| `PORTAL_COTIZACIONES_EDITABLE` | `false` | Crear, anular y reactivar cotizaciones (escribiría en `dmc_old`) |
| `TICKETS_URL` | — | Enlace externo al sistema de tickets |
| `RESEND_API_KEY`, `CORREO_REMITENTE` | — | Correos con Resend; plantillas en `lib/correo/plantillas/` |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | — | Adjuntos en R2 con URL firmada. Sin ellas: carpeta local `.adjuntos/` solo en desarrollo |
| `DOS_PASOS_CLAVE` | — | 32 bytes para cifrar los secretos TOTP (`npm run secreto`) |

Dependencias nuevas, cada una en su fase: `otpauth` y `qrcode` (fase 1, 2FA), `resend` (fase 7) y `aws4fetch` (fase 9, URLs de R2).

---

## 6. Cada comentario `// API:` y su implementación

Regla: cada Server Action valida en el servidor la sesión, el rol, el cliente (siempre sale de la sesión, nunca del formulario) y el alcance de sucursales de la cuenta, con Zod para la entrada. En la vista cliente del admin (D5) toda Server Action de escritura responde 403. Las lecturas se hacen en Server Components con funciones de `lib/data/*` que reciben el contexto de la sesión y filtran en SQL.

136 comentarios (141 endpoints, porque hay líneas con más de uno). Ninguno queda sin asignar. La columna «Línea» es la del prototipo.

| Línea | Comentario `// API:` | Tipo | Implementación | Variable / nota |
|---|---|---|---|---|
| 2572 | `GET /portal/cliente` | Lectura (RSC) | `lib/data/portal/cliente.ts` · `obtenerCliente()` |  |
| 2579 | `GET /portal/sucursales` | Lectura (RSC) | `lib/data/portal/sucursales.ts` · `listarSucursales()` | Filtra por cliente y alcance de la cuenta |
| 2619 | `GET /portal/garantia` | Lectura (RSC) | `lib/data/portal/garantia.ts` · `obtenerGarantia()` |  |
| 2623 | `GET /portal/visitas?anio=2026` | Lectura (RSC) | `lib/data/portal/visitas.ts` · `listarVisitas({anio, sucursal, filtros})` | Filtra por cliente y alcance |
| 2643 | `GET /portal/visitas` | Lectura (RSC) | `lib/data/portal/visitas.ts` · `listarVisitas({anio, sucursal, filtros})` | Filtra por cliente y alcance |
| 2899 | `POST /portal/tickets {sucursal, tipos, prioridad, descripcion, contacto, telefono: '+56' + dígitos, archivos}` | Server Action | `app/actions/portal/tickets.ts` · `crearTicket` | tickets.ticket; adjuntos directo a R2 con URL firmada (prepararSubida) |
| 2913 | `GET /portal/trabajos?desde=&hasta=` | Lectura (RSC) | `lib/data/portal/trabajos.ts` · `listarTrabajos({desde, hasta})` | tecnico.visita PROGRAMADA + portal.trabajo |
| 3043 | `GET /portal/trabajos.ics` | Route Handler | `app/api/portal/trabajos.ics/route.ts` | Cookie de sesión o token firmado de suscripción (P25); ?id= para uno solo |
| 3050 | `POST /portal/trabajos/{id}/confirmar` | Server Action | `app/actions/portal/trabajos.ts` · `confirmarTrabajo` | Solo portal.trabajo (no toca tecnico.visita) |
| 3062 | `POST /portal/trabajos/{id}/reagendar {motivo, fecha}` | Server Action | `app/actions/portal/trabajos.ts` · `pedirOtraFecha` | Solo portal.trabajo + portal.trabajo_evento |
| 3066 | `GET /portal/avisos` | Lectura (RSC) | `lib/data/portal/trabajos.ts` · `listarAvisosCoordinacion()` |  |
| 3563 | `POST /portal/tickets {sucursal}` | Server Action | `app/actions/portal/tickets.ts` · `crearTicket` | tickets.ticket; adjuntos directo a R2 con URL firmada (prepararSubida) |
| 3682 | `GET /portal/visitas?sucursal=` | Lectura (RSC) | `lib/data/portal/visitas.ts` · `listarVisitas({anio, sucursal, filtros})` | Filtra por cliente y alcance |
| 3682 | `POST /portal/tickets` | Server Action | `app/actions/portal/tickets.ts` · `crearTicket` | tickets.ticket; adjuntos directo a R2 con URL firmada (prepararSubida) |
| 3965 | `GET /portal/visitas/{folio}/acta.pdf` | Route Handler | `app/api/portal/visitas/[folio]/acta/route.ts` | Reemplaza app/api/visita/acta/[folio] |
| 3966 | `GET /portal/visitas/{folio}/media.zip?tipo=` | Route Handler | `app/api/portal/visitas/[folio]/media/route.ts?tipo=` | Reemplaza app/api/visita/multimedia/[folio] |
| 3967 | `GET /portal/visitas/{folio}/media` | Lectura (RSC) | `lib/data/portal/visitas.ts` · `listarEvidencia(folio) + app/api/archivo/[tipo]/[id] (bytes)` | La ruta de archivos ya existe |
| 4089 | `GET /portal/visitas/{folio}/acta.pdf` | Route Handler | `app/api/portal/visitas/[folio]/acta/route.ts` | Reemplaza app/api/visita/acta/[folio] |
| 4090 | `GET /portal/visitas/{folio}/media` | Lectura (RSC) | `lib/data/portal/visitas.ts` · `listarEvidencia(folio) + app/api/archivo/[tipo]/[id] (bytes)` | La ruta de archivos ya existe |
| 4101 | `GET /auth/sesiones` | Lectura (RSC) | `lib/data/sesiones.ts` · `listarSesiones()` | seguridad.sesion |
| 4173 | `PUT /portal/perfil/foto` | Server Action | `app/actions/perfil.ts` · `subirFoto` | Reemplaza app/api/perfil/foto |
| 4182 | `DELETE /portal/perfil/foto` | Server Action | `app/actions/perfil.ts` · `quitarFoto` |  |
| 4196 | `PUT /portal/perfil {nombre, correo, telefono: '+56' + dígitos}` | Server Action | `app/actions/perfil.ts` · `actualizarPerfil` | Ya existe (nombre, correo); se agrega el teléfono |
| 4217 | `POST /auth/cambiar-contrasena {actual, nueva}` | Server Action | `app/actions/auth.ts` · `cambiarContrasena` | Revoca las demás sesiones |
| 4225 | `DELETE /auth/sesiones/{id}` | Server Action | `app/actions/auth.ts` · `cerrarSesion(id)` |  |
| 4230 | `DELETE /auth/sesiones?excepto=actual` | Server Action | `app/actions/auth.ts` · `cerrarOtrasSesiones` | ?excepto=actual |
| 4235 | `PUT /portal/perfil/avisos` | Server Action | `app/actions/perfil.ts` · `guardarAvisosCorreo` |  |
| 4272 | `GET /portal/notificaciones` | Lectura (RSC) | `lib/data/notificaciones.ts` · `listarNotificaciones()` | Compartida cliente/admin |
| 4298 | `PUT /portal/notificaciones/preferencias` | Server Action | `app/actions/notificaciones.ts` · `guardarPreferencias` | Compartida cliente/admin |
| 4298 | `PUT /admin/notificaciones/preferencias` | Server Action | `app/actions/notificaciones.ts` · `guardarPreferencias` | Compartida cliente/admin |
| 4399 | `POST /portal/notificaciones/leidas` | Server Action | `app/actions/notificaciones.ts` · `marcarTodasLeidas` |  |
| 4411 | `POST /portal/notificaciones/{id}/leida` | Server Action | `app/actions/notificaciones.ts` · `marcarLeida` |  |
| 4467 | `GET /admin/dashboard` | Lectura (RSC) | `lib/data/panel/dashboard.ts` · `resumenDashboard()` |  |
| 4635 | `GET /admin/clientes` | Lectura (RSC) | `lib/data/panel/clientes.ts` · `listarClientes()` | Ya existe; se amplía |
| 4817 | `GET /admin/clientes.csv` | Route Handler | `app/api/panel/clientes.csv/route.ts` |  |
| 4853 | `POST /admin/cuentas {cliente}` | Server Action | `app/actions/panel/cuentas.ts` · `crearCuenta` | Solo ADMIN. También «Invitar cuenta» desde la ficha del cliente |
| 4867 | `GET /admin/sucursales` | Lectura (RSC) | `lib/data/panel/sucursales.ts` · `listarSucursales()` | Ya existe; se amplía |
| 5168 | `GET /admin/clientes/{id}/sucursales.csv` | Route Handler | `app/api/panel/clientes/[id]/sucursales.csv/route.ts` |  |
| 5191 | `PUT /admin/clientes/{id}/logo` | Server Action | `app/actions/panel/maestros.ts` · `subirLogoCliente` | clientes.cliente_logo es del portal (mig. 001): no depende de la variable. Reemplaza app/api/panel/clientes/[id]/logo |
| 5197 | `PUT /admin/clientes/{id}/logo` | Server Action | `app/actions/panel/maestros.ts` · `subirLogoCliente` | clientes.cliente_logo es del portal (mig. 001): no depende de la variable. Reemplaza app/api/panel/clientes/[id]/logo |
| 5204 | `DELETE /admin/clientes/{id}/logo` | Server Action | `app/actions/panel/maestros.ts` · `quitarLogoCliente` | Igual que subir el logo |
| 5217 | `GET /admin/sucursales.csv` | Route Handler | `app/api/panel/sucursales.csv/route.ts` |  |
| 5240 | `GET /admin/visitas?sucursal={id}` | Lectura (RSC) | `lib/data/panel/visitas.ts` · `listarVisitas(filtros)` | Filtros en SQL: estado, región, mall, cliente, técnico, sucursal, fechas, q |
| 5253 | `GET /admin/malls` | Lectura (RSC) | `lib/data/panel/malls.ts` · `listarMalls()` | Ya existe en sucursales.ts; se mueve |
| 5392 | `GET /admin/malls.csv` | Route Handler | `app/api/panel/malls.csv/route.ts` |  |
| 5416 | `GET /admin/visitas?mall={id}` | Lectura (RSC) | `lib/data/panel/visitas.ts` · `listarVisitas(filtros)` | Filtros en SQL: estado, región, mall, cliente, técnico, sucursal, fechas, q |
| 5430 | `GET /admin/problemas` | Lectura (RSC) | `lib/data/panel/problemas.ts` · `listarProblemas()` | Ya existe en operacion.ts; se mueve |
| 5586 | `GET /admin/problemas.csv` | Route Handler | `app/api/panel/problemas.csv/route.ts` |  |
| 5594 | `POST /admin/problemas/{id}/agendar` | Server Action | `app/actions/panel/problemas.ts` · `agendarVisitaProblema` | PORTAL_PROBLEMAS_EDITABLE + PORTAL_AGENDA_EDITABLE. Escribiría: INSERT tecnico.visita (problema_origen_id) + portal.trabajo + estado del problema |
| 5608 | `PATCH /admin/problemas/{id} {estado, tipo}` | Server Action | `app/actions/panel/problemas.ts` · `actualizarProblema({estado, tipo})` | PORTAL_PROBLEMAS_EDITABLE. Escribiría: UPDATE tecnico.problema (estado, tipo_codigo) + su historial |
| 5624 | `GET /admin/cuentas` | Lectura (RSC) | `lib/data/panel/cuentas.ts` · `listarCuentas()` |  |
| 5624 | `GET /admin/roles` | Lectura (RSC) | `lib/data/panel/cuentas.ts` · `listarRoles()` |  |
| 5624 | `GET /admin/solicitudes-clave` | Lectura (RSC) | `lib/data/panel/cuentas.ts` · `listarSolicitudesClave()` | seguridad.solicitud_password |
| 5988 | `PUT /admin/cuentas/{id} {rol}` | Server Action | `app/actions/panel/cuentas.ts` · `cambiarRolCuenta` | Solo ADMIN |
| 5994 | `PUT /admin/cuentas/{id} {alcance}` | Server Action | `app/actions/panel/cuentas.ts` · `cambiarAlcanceCuenta` | Solo ADMIN; valida las reglas de cada rol |
| 6002 | `PUT /admin/cuentas/{id} {nombre, correo, telefono}` | Server Action | `app/actions/panel/cuentas.ts` · `actualizarContactoCuenta` | Solo ADMIN |
| 6010 | `POST /admin/cuentas {cliente, nombre, correo, telefono, rol, alcance, entrega}` | Server Action | `app/actions/panel/cuentas.ts` · `crearCuenta` | Solo ADMIN. También «Invitar cuenta» desde la ficha del cliente |
| 6022 | `PUT /admin/cuentas/{id}` | Server Action | `app/actions/panel/cuentas.ts` · `actualizarCuenta` | Solo ADMIN (guardado del panel de edición) |
| 6027 | `POST /admin/cuentas/{id}/enlace-clave` | Server Action | `app/actions/panel/cuentas.ts` · `enviarEnlaceClave` | También «Reenviar invitación» |
| 6030 | `POST /admin/cuentas/{id}/clave-temporal` | Server Action | `app/actions/panel/cuentas.ts` · `generarClaveTemporal` | Se muestra una sola vez |
| 6032 | `POST /admin/cuentas/{id}/suspender` | Server Action | `app/actions/panel/cuentas.ts` · `suspenderCuenta` | Revoca sus sesiones |
| 6033 | `POST /admin/cuentas/{id}/reactivar` | Server Action | `app/actions/panel/cuentas.ts` · `reactivarCuenta` |  |
| 6034 | `DELETE /admin/cuentas/{id}` | Server Action | `app/actions/panel/cuentas.ts` · `eliminarCuenta` | Baja lógica |
| 6087 | `GET /portal/cuentas` | Lectura (RSC) | `lib/data/portal/credenciales.ts` · `listarCuentas()` | Solo con permiso usr |
| 6087 | `GET /portal/roles` | Lectura (RSC) | `lib/data/portal/credenciales.ts` · `listarRoles()` | Solo con permiso rol |
| 6333 | `DELETE /portal/roles/{id}/permisos` | Server Action | `app/actions/portal/credenciales.ts` · `restaurarPermisosDmc` | Baja lógica del ajuste del cliente |
| 6334 | `DELETE /portal/roles/{id}` | Server Action | `app/actions/portal/credenciales.ts` · `eliminarRol` | Baja lógica |
| 6343 | `PUT /portal/roles/{id}` | Server Action | `app/actions/portal/credenciales.ts` · `guardarRol` | Crea o edita; tope: los permisos que DMC habilita |
| 6390 | `PUT /portal/cuentas/{id}` | Server Action | `app/actions/portal/credenciales.ts` · `actualizarCuentaLocal (rol, alcance, contacto)` |  |
| 6393 | `POST /portal/cuentas/{id}/enlace-clave` | Server Action | `app/actions/portal/credenciales.ts` · `enviarEnlaceClave` | También «Reenviar invitación» |
| 6394 | `POST /portal/cuentas/{id}/clave-temporal` | Server Action | `app/actions/portal/credenciales.ts` · `generarClaveTemporal` | Se devuelve una sola vez; se guarda solo el hash |
| 6395 | `POST /portal/cuentas/{id}/suspender` | Server Action | `app/actions/portal/credenciales.ts` · `suspenderCuenta` | Revoca sus sesiones |
| 6396 | `POST /portal/cuentas/{id}/reactivar` | Server Action | `app/actions/portal/credenciales.ts` · `reactivarCuenta` |  |
| 6397 | `DELETE /portal/cuentas/{id}` | Server Action | `app/actions/portal/credenciales.ts` · `eliminarCuenta` | Baja lógica (Eliminado = 1) |
| 6417 | `POST /portal/cuentas {tipo, tiendas, usuario, nombre, correo, telefono, entrega}` | Server Action | `app/actions/portal/credenciales.ts` · `crearCuentaLocal` |  |
| 6520 | `GET /admin/tickets` | Lectura (RSC) | `lib/data/panel/tickets.ts` · `listarTickets()` |  |
| 6701 | `POST /admin/tickets {cliente, sucursal, tipos, prioridad, descripcion, contacto, telefono, tecnico}` | Server Action | `app/actions/panel/tickets.ts` · `crearTicketParaCliente` |  |
| 6707 | `PATCH /admin/tickets/{id} {prioridad}` | Server Action | `app/actions/panel/tickets.ts` · `cambiarPrioridad` |  |
| 6712 | `PATCH /admin/tickets/{id} {tecnico}` | Server Action | `app/actions/panel/tickets.ts` · `asignarTecnico` | Asignar y reasignar |
| 6713 | `POST /admin/tickets/{id}/en-tienda` | Server Action | `app/actions/panel/tickets.ts` · `marcarEnTienda` |  |
| 6715 | `POST /admin/tickets/{id}/resolver {solucion}` | Server Action | `app/actions/panel/tickets.ts` · `resolverTicket` | Credenciales ocultas en la solución |
| 6716 | `POST /admin/tickets/{id}/cerrar` | Server Action | `app/actions/panel/tickets.ts` · `cerrarTicket` |  |
| 6717 | `POST /admin/tickets/{id}/reabrir` | Server Action | `app/actions/panel/tickets.ts` · `reabrirTicket` |  |
| 6719 | `POST /admin/tickets/{id}/mensajes {texto}` | Server Action | `app/actions/panel/tickets.ts` · `enviarMensajeTicket` | Credenciales ocultas |
| 6731 | `GET /portal/cotizaciones` | Lectura (RSC) | `lib/data/portal/comercial.ts` · `listarCotizaciones()` | dmc_old o tickets.cotizacion (solo lectura, Q5) + portal.cotizacion_* |
| 6732 | `GET /portal/despachos` | Lectura (RSC) | `lib/data/portal/comercial.ts` · `listarDespachos()` | bodega.despacho* |
| 6991 | `GET /portal/cotizaciones/{folio}/pdf` | Route Handler | `app/api/portal/cotizaciones/[folio]/pdf/route.ts` |  |
| 6999 | `POST /portal/cotizaciones/solicitudes {sucursal, que, detalle, cuando}` | Server Action | `app/actions/portal/comercial.ts` · `pedirCotizacion` | portal.cotizacion_solicitud |
| 7007 | `POST /portal/cotizaciones/{folio}/aprobar {oc, horario}` | Server Action | `app/actions/portal/comercial.ts` · `aprobarCotizacion` | portal.cotizacion_aprobacion |
| 7011 | `POST /portal/cotizaciones/{folio}/rechazar {motivo, comentario}` | Server Action | `app/actions/portal/comercial.ts` · `rechazarCotizacion` | portal.cotizacion_rechazo |
| 7014 | `POST /portal/cotizaciones/{folio}/preguntas {texto}` | Server Action | `app/actions/portal/comercial.ts` · `preguntarCotizacion` | portal.cotizacion_pregunta + correo al ejecutivo |
| 7015 | `POST /portal/despachos/{guia}/conforme` | Server Action | `app/actions/portal/comercial.ts` · `confirmarRecepcion` | bodega.despacho_evento |
| 7018 | `POST /portal/despachos/{guia}/problema {tipo, detalle}` | Server Action | `app/actions/portal/comercial.ts` · `reportarProblemaDespacho` | bodega.despacho_evento |
| 7024 | `GET /admin/trabajos?desde=&hasta=` | Lectura (RSC) | `lib/data/panel/trabajos.ts` · `listarTrabajos({desde, hasta})` | Incluye choques de técnico |
| 7214 | `POST /admin/trabajos {cliente, sucursal, origen, folio, titulo, tareas, inicio, duracion, tecnico, apoyo, estado}` | Server Action | `app/actions/panel/trabajos.ts` · `agendarTrabajo` | PORTAL_AGENDA_EDITABLE. Escribiría: INSERT tecnico.visita + portal.trabajo |
| 7219 | `POST /admin/trabajos/{id}/confirmar` | Server Action | `app/actions/panel/trabajos.ts` · `marcarConfirmado` | Solo portal.trabajo: no depende de la variable |
| 7220 | `DELETE /admin/trabajos/{id}` | Server Action | `app/actions/panel/trabajos.ts` · `cancelarTrabajo` | PORTAL_AGENDA_EDITABLE. Escribiría: UPDATE tecnico.visita estado = CANCELADA_ADMIN |
| 7225 | `PATCH /admin/trabajos/{id} {inicio, duracion, tecnico, apoyo, estado}` | Server Action | `app/actions/panel/trabajos.ts` · `reprogramarTrabajo` | PORTAL_AGENDA_EDITABLE. Escribiría: UPDATE tecnico.visita (fecha, hora, técnico, ayudante) + tecnico.reagendamiento. «Proponer fecha» toca solo portal.trabajo |
| 7231 | `GET /admin/cotizaciones` | Lectura (RSC) | `lib/data/panel/comercial.ts` · `listarCotizaciones()` |  |
| 7232 | `GET /admin/despachos` | Lectura (RSC) | `lib/data/panel/comercial.ts` · `listarDespachos()` |  |
| 7485 | `GET /admin/cotizaciones/{folio}/pdf` | Route Handler | `app/api/panel/cotizaciones/[folio]/pdf/route.ts` |  |
| 7501 | `POST /admin/cotizaciones {cliente, sucursal, titulo, ejecutivo, items[{codigo, cantidad, descuento}` | Server Action | `app/actions/panel/comercial.ts` · `crearCotizacion` | PORTAL_COTIZACIONES_EDITABLE. Escribiría en dmc_old (§5.8) |
| 7507 | `DELETE /admin/cotizaciones/solicitudes/{id}` | Server Action | `app/actions/panel/comercial.ts` · `descartarSolicitud` | Baja lógica en portal.cotizacion_solicitud |
| 7508 | `POST /admin/cotizaciones/{folio}/recordar` | Server Action | `app/actions/panel/comercial.ts` · `recordarCotizacion` | portal.cotizacion_recordatorio + correo |
| 7509 | `PATCH /admin/cotizaciones/{folio} {vence}` | Server Action | `app/actions/panel/comercial.ts` · `extenderValidez` | portal.cotizacion_validez |
| 7510 | `POST /admin/cotizaciones/{folio}/reactivar` | Server Action | `app/actions/panel/comercial.ts` · `reactivarCotizacion` | PORTAL_COTIZACIONES_EDITABLE. Escribiría en dmc_old (§5.8) |
| 7511 | `POST /admin/cotizaciones/{folio}/anular` | Server Action | `app/actions/panel/comercial.ts` · `anularCotizacion` | PORTAL_COTIZACIONES_EDITABLE. Escribiría en dmc_old (§5.8) |
| 7513 | `POST /admin/cotizaciones/{folio}/aprobar {via, oc}` | Server Action | `app/actions/panel/comercial.ts` · `registrarAprobacion` | portal.cotizacion_aprobacion (vía, OC) |
| 7519 | `PATCH /admin/despachos/{guia} {fecha, franja, transporte, seguimiento}` | Server Action | `app/actions/panel/comercial.ts` · `agendarDespacho` | bodega.despacho |
| 7522 | `POST /admin/despachos/{guia}/en-ruta` | Server Action | `app/actions/panel/comercial.ts` · `marcarEnRuta` | bodega.despacho_evento |
| 7525 | `POST /admin/despachos/{guia}/entregado {nombre, rut}` | Server Action | `app/actions/panel/comercial.ts` · `registrarEntrega` | Valida el DV; guarda el RUT y devuelve el enmascarado |
| 7528 | `POST /admin/despachos/{guia}/resolver {nota}` | Server Action | `app/actions/panel/comercial.ts` · `resolverProblemaDespacho` | bodega.despacho_evento |
| 7533 | `GET /admin/visitas?estado=&region=&mall=&cliente=&tecnico=&desde=&hasta=&q=` | Lectura (RSC) | `lib/data/panel/visitas.ts` · `listarVisitas(filtros)` | Filtros en SQL: estado, región, mall, cliente, técnico, sucursal, fechas, q |
| 7748 | `GET /admin/visitas.csv` | Route Handler | `app/api/panel/visitas.csv/route.ts` | RUT enmascarado, credenciales ocultas |
| 7762 | `GET /admin/visitas/{folio}/acta.pdf` | Route Handler | `app/api/panel/visitas/[folio]/acta/route.ts` |  |
| 7781 | `POST /admin/visitas/actas.zip {filtros}` | Route Handler | `app/api/panel/visitas/actas.zip/route.ts (POST con filtros)` | ZIP en streaming (lib/zip/stream.ts) |
| 7805 | `GET /admin/visitas/{folio}/media` | Lectura (RSC) | `lib/data/panel/visitas.ts` · `listarEvidencia(folio) + app/api/archivo/[tipo]/[id]` |  |
| 7816 | `GET /admin/notificaciones` | Lectura (RSC) | `lib/data/notificaciones.ts` · `listarNotificaciones()` | Compartida |
| 8059 | `PUT /admin/clientes/{id}` | Server Action | `app/actions/panel/maestros.ts` · `actualizarCliente` | PORTAL_MAESTROS_EDITABLE |
| 8063 | `POST /admin/clientes` | Server Action | `app/actions/panel/maestros.ts` · `crearCliente` | PORTAL_MAESTROS_EDITABLE |
| 8169 | `PUT /admin/sucursales/{id}` | Server Action | `app/actions/panel/maestros.ts` · `actualizarSucursal` | PORTAL_MAESTROS_EDITABLE |
| 8173 | `POST /admin/sucursales` | Server Action | `app/actions/panel/maestros.ts` · `crearSucursal` | PORTAL_MAESTROS_EDITABLE |
| 8201 | `PUT /admin/malls/{id}` | Server Action | `app/actions/panel/maestros.ts` · `actualizarMall` | PORTAL_MAESTROS_EDITABLE |
| 8204 | `POST /admin/malls` | Server Action | `app/actions/panel/maestros.ts` · `crearMall` | PORTAL_MAESTROS_EDITABLE |
| 8220 | `POST /admin/clientes/{id}/desactivar {sucursales}` | Server Action | `app/actions/panel/maestros.ts` · `desactivarCliente({sucursales})` | PORTAL_MAESTROS_EDITABLE |
| 8226 | `POST /admin/sucursales/{id}/desactivar` | Server Action | `app/actions/panel/maestros.ts` · `desactivarSucursal` | PORTAL_MAESTROS_EDITABLE |
| 8231 | `POST /admin/malls/{id}/desactivar` | Server Action | `app/actions/panel/maestros.ts` · `desactivarMall` | PORTAL_MAESTROS_EDITABLE |
| 8239 | `POST /admin/clientes/{id}/activar` | Server Action | `app/actions/panel/maestros.ts` · `activarCliente` | PORTAL_MAESTROS_EDITABLE |
| 8242 | `POST /admin/sucursales/{id}/activar` | Server Action | `app/actions/panel/maestros.ts` · `activarSucursal` | PORTAL_MAESTROS_EDITABLE |
| 8243 | `POST /admin/malls/{id}/activar` | Server Action | `app/actions/panel/maestros.ts` · `activarMall` | PORTAL_MAESTROS_EDITABLE |
| 8257 | `GET /admin/perfil` | Lectura (RSC) | `lib/data/panel/perfil.ts` · `obtenerPerfil()` |  |
| 8320 | `PUT /admin/perfil/foto` | Server Action | `app/actions/panel/perfil.ts` · `subirFoto` | seguridad.usuario_foto |
| 8325 | `DELETE /admin/perfil/foto` | Server Action | `app/actions/panel/perfil.ts` · `quitarFoto` |  |
| 8336 | `PUT /admin/perfil {nombre, correo, telefono: '+56' + dígitos, cargo}` | Server Action | `app/actions/panel/perfil.ts` · `actualizarPerfil` |  |
| 8350 | `PUT /admin/perfil/clave {actual, nueva}` | Server Action | `app/actions/auth.ts` · `cambiarContrasena` | Compartida; revoca las demás sesiones |
| 8354 | `DELETE /admin/perfil/sesiones/{id}` | Server Action | `app/actions/auth.ts` · `cerrarSesion(id)` | Compartida |
| 8355 | `DELETE /admin/perfil/sesiones?otras=1` | Server Action | `app/actions/auth.ts` · `cerrarOtrasSesiones` | ?otras=1; compartida |
| 8359 | `PUT /admin/perfil/avisos` | Server Action | `app/actions/panel/perfil.ts` · `guardarAvisosCorreo` |  |
| 8361 | `PUT /admin/perfil/dos-pasos {activa: true}` | Server Action | `app/actions/dosPasos.ts` · `activarDosPasos` | Secreto TOTP + 10 códigos de recuperación |
| 8364 | `PUT /admin/perfil/dos-pasos {activa: false}` | Server Action | `app/actions/dosPasos.ts` · `reconfigurarDosPasos` | En admin es obligatorio: no se apaga, se reconfigura (diferencia con el prototipo) |
| 8405 | `POST /auth/logout` | Server Action | `app/actions/auth.ts` · `salir` | Revoca la sesión en seguridad.sesion |

**Acciones del prototipo sin comentario `// API:`** (también se implementan):
| Acción | Implementación |
| --- | --- |
| Lista de tickets del cliente | Lectura · `lib/data/portal/tickets.ts · listarTickets()` |
| Rol nuevo y duplicar rol (cliente) | Server Action · `app/actions/portal/credenciales.ts · guardarRol` |
| Roles del admin: crear, editar, duplicar, eliminar | Server Action · `app/actions/panel/cuentas.ts · guardarRol / eliminarRol` |
| Contraseñas pedidas: enviar enlace, clave temporal, descartar | Server Action · `app/actions/panel/cuentas.ts · atenderSolicitudClave / descartarSolicitudClave` (`seguridad.solicitud_password`) |
| «Crear cotización» desde una solicitud | Server Action · `app/actions/panel/comercial.ts · crearCotizacion({solicitud})` (`PORTAL_COTIZACIONES_EDITABLE`) |
| «Agendar trabajo» desde una cotización o despacho | Server Action · `app/actions/panel/trabajos.ts · agendarTrabajo({origen: 'cot', folio})` (`PORTAL_AGENDA_EDITABLE`) |
| Subir adjunto (URL firmada) | Server Action · `app/actions/adjuntos.ts · prepararSubida` + confirmación con el tamaño real |
| Entrar y salir de la vista cliente | Server Action · `app/actions/panel/vistaCliente.ts · entrar / salir` (`seguridad.auditoria`) |
| Interruptor «Mostrar RUT completos» | Server Action · `app/actions/panel/rut.ts · mostrarRutCompletos` (queda en auditoría) |
| `.ics` de un solo trabajo o despacho | Route Handler · `app/api/portal/trabajos.ics/route.ts?id=` |
| Cierre automático de tickets resueltos a las 72 h | Tarea programada (Vercel Schedules) · `app/api/tareas/cerrar-tickets/route.ts` protegida con secreto |

---

## 7. Scripts de base de datos

Todos en `sql/`, en orden. Las migraciones siguen el formato de las 001–004: encabezado con qué hace, de qué depende y cómo revertirlo; idempotentes con `IF NOT EXISTS`; registro en `portal.schema_version`. Desde la 005 van **sin `USE`**: se corren conectado a DMC_Core. Su `-revertir.sql` no borra datos: renombra a `zz_DEPRECATED_…` y quita la fila de versión. Los datos de prueba, si hacen falta, van en `sql/semillas-prueba-NNN-….sql` y se marcan en `portal.registro_prueba`. Los resultados de las consultas (`sincronizacion.txt`, `esquemas.txt`, `*.resultado.txt`) están en `.gitignore` porque traen datos reales.

**Consultas de solo lectura:**
| Orden | Script | Estado |
| --- | --- | --- |
| 1 | `sql/consulta-001-sincronizacion-de-maestros.sql` | Corrida el 28-11 (resumen en §2.0) |
| 2 | `sql/consulta-002-esquemas-seguridad-y-cot.sql` | Corrida el 28-11 (§5.2 y §5.7) |
| 3 | `sql/consulta-003-esquemas-tickets-y-dmc-old.sql` | **Por correr.** Estructura de `tickets.*` y `dmc_old.*`, catálogos de tickets y conteos agregados, sin filas de ejemplo. No bloquea la fase 1: la necesitan las fases 6, 7, 9 y 10 |

**Fase 1 (lista final):**
| N° | Script | Qué hace | Depende de |
| --- | --- | --- | --- |
| 005 | `sql/migracion-005-sesiones-y-dos-pasos.sql` + `migracion-005-revertir.sql` | Crea `seguridad.sesion`, `seguridad.dos_pasos`, `seguridad.dos_pasos_recuperacion` y `seguridad.cuenta_token`, con sus permisos para `sys_clientes_app` | 004 |
| 006 | `sql/migracion-006-usuario-y-telefono-de-cuentas-cliente.sql` + `migracion-006-revertir.sql` | Agrega `seguridad.usuario_cliente.usuario` (único filtrado) y `.telefono`, y da `UPDATE` sobre esas columnas al rol. Revertir renombra las columnas a `zz_DEPRECATED_usuario` / `zz_DEPRECATED_telefono` | 005; confirmar Q0 |
| 007 | `sql/migracion-007-datos-de-prueba.sql` + `migracion-007-revertir.sql` | Crea `portal.registro_prueba` | 005 |

La vista cliente y «Mostrar RUT completos» no necesitan script: escriben en `seguridad.auditoria`, donde la app ya tiene permiso (`INSERT` se agrega en la 005).

**Fases siguientes (numeración tentativa):** 008 cuentas y roles del portal (fase 6) · 009 notificaciones (7) · 010 trabajos planificados (8) · 011 tickets, solo si Q3 lo pide (9) · 012 cotizaciones del portal (10) · 013 esquema `bodega` y despachos (10).

---

## 8. Fases

| Fase | Contenido | Scripts |
| --- | --- | --- |
| 1 · Base | Tokens, tipografías, shell (barras, cajón móvil), modo cliente/admin, componentes compartidos (KPIs, panel lateral, modal, confirmaciones, toasts, paginación, selector de fechas, estados vacíos), login con correo o usuario, sesiones en servidor, 2FA obligatorio para admin, vista cliente con barra fija y bloqueo de escrituras, variables `*_EDITABLE`, login/cambio de clave/mantenimiento con el estilo nuevo, lo viejo a `_ELIMINADOS/` | 005, 006, 007 |
| 2 | Cliente · Dashboard y Mis sucursales | — |
| 3 | Cliente · Visitas, detalle, acta y descargas | — |
| 4 | Admin · Clientes, Sucursales y Malls (CRUD detrás de `PORTAL_MAESTROS_EDITABLE`), logo | — |
| 5 | Admin · Dashboard, Visitas (CSV, ZIP, RUT completos), Problemas (`PORTAL_PROBLEMAS_EDITABLE`) | — |
| 6 | Cuentas del portal (admin), Credenciales de locales (cliente), Mi perfil y Mi cuenta | 008 |
| 7 | Notificaciones y correos (Resend) | 009 |
| 8 | Trabajos planificados (cliente y admin; `PORTAL_AGENDA_EDITABLE`), `.ics` | 010 |
| 9 | Tickets (cliente y admin, sobre `tickets.*`), adjuntos en R2 | 011 si Q3 lo pide |
| 10 | Cotizaciones y despachos (`PORTAL_COTIZACIONES_EDITABLE`) | 012, 013 |

Cada fase cierra con: qué se hizo, scripts de BD y su orden, endpoints conectados y pendientes, diferencias con el prototipo, y prueba en 1440, 1024 y 390 px sin errores de consola ni scroll horizontal.

---

## 9. Decisiones

### 9.1 Decididas por ti
- **D1 (P1)** El portal pasa a ser la fuente de verdad de clientes, marcas, sucursales y malls. La sincronización desde `dmc` se corta al salir a producción; después, si el legacy los necesita, va de la core a `dmc`. Mientras tanto, CRUD completo detrás de `PORTAL_MAESTROS_EDITABLE=false` (solo lectura, sin botones). `tecnico.*` es del sistema de técnicos: el portal solo lo lee. Editar problemas queda detrás de `PORTAL_PROBLEMAS_EDITABLE=false`, y lo que escribiría cada acción está en §6. La consulta 001 muestra cómo se sincroniza hoy.
- **D2 (P2)** Una sola base y nada de API HTTP entre sistemas internos. Tickets: esquema `tk`, pensado para el futuro sistema de tickets; `tickets.grupodmc.cl` queda solo como enlace (`TICKETS_URL`). Cotizaciones: se lee `cot.*` sin cambiar su estructura, y lo del portal va en tablas nuevas por folio. Despachos: `despacho`, `despacho_item` y `despacho_evento` en un esquema para bodega (`bod`), con espacio para guía, despacho parcial y reserva de stock. *Ajuste tras las consultas: `cot` no existe (el legacy está en `dmc_old`), y `tickets` ya existe en la core. Ver Q1, Q5 y Q6.*
- **D3 (P3)** Un trabajo planificado ES una `tecnico.visita` programada. Lo que falta va en `portal.trabajo`, 1:1 con la visita; nunca como columnas en `tecnico.visita`. «Agendar trabajo» queda detrás de `PORTAL_AGENDA_EDITABLE=false`, y el calendario solo lee.
- **D4 (P4)** Server Actions para escribir y Route Handlers solo para descargas. Cada acción valida en el servidor la sesión, el rol, el cliente y el alcance. La tabla de §6 cubre todos los comentarios.
- **D5 (P5)** Se mantiene la vista cliente: el admin elige un cliente y ve su portal en solo lectura, con la barra fija «Estás viendo el portal de {cliente} como administrador». Las escrituras se bloquean en el servidor, y cada entrada y salida queda en auditoría (admin, cliente, inicio y fin).
- **D6 (P9)** Login con correo o usuario. Las cuentas de local usan usuario.
- **D7 (P10)** Correo con Resend, la clave en una variable de entorno y las plantillas en el repo.
- **D8 (P11)** Sesiones en una tabla de `seguridad`: dispositivo, IP, creada, último uso y revocada. Desde Mi cuenta se cierran las otras o todas. Cambiar la contraseña revoca las demás.
- **D9 (P12)** 2FA TOTP con app autenticadora y 10 códigos de recuperación de un solo uso. Obligatorio para admin, opcional para las cuentas de cliente.
- **D10 (P13)** Adjuntos en Cloudflare R2, subidos directo con URL firmada. En la BD solo los metadatos. 20 MB por archivo, validado también en el servidor. Sin R2 configurado, la interfaz queda lista con una implementación local solo para desarrollo.
- **D11 (P16)** Script de solo lectura de `seguridad.*`: es la consulta 002.
- **D12 (scripts)** Los `.sql` van en orden en la carpeta `sql/`.
- **D13 (C1)** No se escribe en el legacy de cotizaciones (que resultó estar en `dmc_old`, no en `cot`). Crear, anular y reactivar quedan detrás de `PORTAL_COTIZACIONES_EDITABLE=false`. Aprobación, rechazo, preguntas, solicitudes, recordatorios y validez extendida van en `portal.cotizacion_*` por folio. Lo que tendría que leer el legacy y lo que escribiría el portal: §5.8.
- **D14** Aprobados los supuestos P21 (Confirmar solución / Sigue fallando), 2FA de admin con «Reconfigurar» en vez de interruptor y 2FA opcional para clientes en Mi perfil. También el arreglo de la migración 003 y el `.gitignore`.

### 9.2 Asumidas (tu respuesta: «usa tu recomendación»)
- **P6** COORDINADOR ve y hace lo mismo que ADMIN, salvo Cuentas del portal y el interruptor «Mostrar RUT completos», que son solo de ADMIN (como hoy con usuarios y auditoría).
- **P7** Los módulos del panel que no están en el prototipo (Garantías y calibraciones, Actividad, Catálogos, Usuarios y permisos del equipo, Auditoría, página Logos, fichas `/panel/{sucursales,malls,visitas}/[id]`) pasan a `_ELIMINADOS/`. Sus consultas de `lib/data/panel` se reutilizan donde sirvan. El logo pasa a la ficha del cliente.
- **P8** Login, cambio de clave y mantenimiento se restilizan con los tokens nuevos, sin cambiar sus flujos, y se agregan los pasos que faltan: código 2FA, alta del 2FA obligatoria del admin, «olvidé mi contraseña» y aceptar invitación.
- **P14** Los datos de prueba se marcan en `portal.registro_prueba` (clientes, sucursales y cuentas), lo hace el admin, se ven con la etiqueta «Prueba» y no cuentan en los KPIs, igual que en el prototipo.
- **P15** «Mostrar RUT completos» es un interruptor del admin en la barra superior del panel, apagado por defecto y válido solo para su sesión. Cada vez que se enciende queda en auditoría. El RUT de quien recibe un despacho se guarda completo y siempre sale enmascarado, salvo con el interruptor.
- **P17** Ver §7: `sql/migracion-005…` sin `USE`, y revertir renombra a `zz_DEPRECATED_` en vez de borrar.
- **P18** El `*/` de más en `sql/migracion-003-permisos-de-la-app.sql` (cambio sin commit que rompía el script) se deshizo: el archivo quedó igual que en el último commit.
- **P19** Tokens como variables CSS (con `@theme` de Tailwind 4) y el CSS del prototipo pasado a archivos por componente.
- **P20** Las sucursales duplicadas o mal escritas del prototipo son un tema de datos: no se tocan por código.
- **P21** Tickets «Por confirmar»: se agregan al panel del ticket del cliente «Confirmar solución» y «Sigue fallando» (reabre). Es una diferencia con el prototipo, que muestra el KPI pero no el botón. Una tarea programada cierra los resueltos a las 72 h.
- **P22** Avisos del navegador con la API de Notificaciones mientras la página está abierta. Sin Web Push por ahora.
- **P23** La garantía se calcula con `garantia_meses` + `fecha_instalacion` y `plan_calibracion`, como hoy. Sin plan registrado se muestra el estado vacío del prototipo.
- **P24** Los equipos de tienda se reutilizan de `tickets.equipo` (ver §5.4). En el ticket son opcionales.
- **P25** La suscripción `.ics` usa una URL con token firmado y revocable por cuenta (`portal.calendario_suscripcion`).
- **P26** Productos y precios salen del legacy (`dmc_old.maestro`), por confirmar con la consulta 003. Los ejecutivos son cuentas del equipo DMC (`seguridad.usuario`).
- **P27** Resuelta: los cuatro estados calzan con el catálogo real (§5.7).
- **P28** El administrador del cliente puede crear roles propios, pero solo con los permisos que DMC le habilitó a su empresa. El backend lo limita.
- **Pruebas** Se prueba contra la base de desarrollo: lecturas sí. Las escrituras solo en tablas nuevas del portal y con tu OK. Con las variables `*_EDITABLE` en `false` no se escribe en `clientes.*` ni en `tecnico.*`.
- **2FA admin** Como es obligatorio, el interruptor «Verificación en dos pasos» del prototipo no se puede apagar: se cambia por «Reconfigurar» y «Ver códigos de recuperación». Para el cliente se agrega en Mi perfil, con el mismo bloque. Ambas son diferencias con el prototipo.

### 9.3 Preguntas abiertas (después de las consultas 001 y 002) — en pausa, ver §10
- **Q0 · Sincronización (bloquea la 006).** Dentro de la base no hay una sincronización automática visible, pero `reconstruir.ps1` borra y recarga cuando se corre, y los jobs del Agent no se pudieron ver. No cambié nada: `PORTAL_MAESTROS_EDITABLE=false` sigue. Para cerrar el tema necesito tres cosas: (a) que alguien con lectura en `msdb` (o sysadmin) confirme que no hay jobs; (b) que `reconstruir.ps1` no se vuelva a correr, o que no toque `clientes.*`, `tecnico.*` ni `seguridad.*`, porque perdería lo creado en la core; (c) que no recree `seguridad.usuario_cliente`, a la que la 006 le agrega dos columnas.
- **Q1 · Tickets: ¿`tickets` en vez de `tk`?** D2 decía crear el esquema `tk`, pero en la core ya existe `tickets` (19 tablas, de sys_tickets) con todo lo que necesita el prototipo. Propongo reutilizarlo y no crear `tk`. ¿sys_tickets es «el futuro sistema de tickets»? ¿El portal puede escribir en `tickets.*` (crear tickets, eventos, comentarios, adjuntos, estados)?
- **Q2 · Tipos de cuenta.** `tickets.usuario_perfil.perfil` tiene un CHECK (en el repo: `CLIENTE_ADMIN`, `CLIENTE_TIENDA`, `CLIENTE_OPERACIONES`). El prototipo tiene cuatro tipos más roles propios. Propongo: administrador = `CLIENTE_ADMIN`; jefe de zona = `CLIENTE_OPERACIONES`; jefe de tienda y cuenta de local = `CLIENTE_TIENDA`, distinguidos por `portal.cuenta.rol_id`. ¿Es lo que significa cada perfil en sys_tickets?
- **Q3 · Varios tipos de falla.** El prototipo deja marcar varios tipos por ticket; `tickets.ticket` guarda uno (más una subcategoría). Opciones: (a) un solo tipo + subcategoría, como sys_tickets (diferencia con el prototipo); (b) tabla `portal.ticket_tipo_falla` para los tipos adicionales. Recomiendo (a), para que ambos sistemas vean lo mismo.
- **Q4 · Notificaciones.** `tickets.notificacion` es solo de clientes, acepta 6 tipos y se marca leída «hasta» un id. Propongo tablas propias del portal para todo, y mostrar además en solo lectura las de `tickets.notificacion`. ¿OK, o quieres un solo lugar?
- **Q5 · Fuente de las cotizaciones.** Hay dos: `dmc_old` (el legacy, con ids propios de cliente y sucursal) y `tickets.cotizacion` (de sys_tickets: código, sucursal de la core, monto, estado en texto). ¿Cuál lee el portal? Si es `dmc_old`, ¿cómo se relaciona su cliente o sucursal con `clientes.cliente` / `clientes.sucursal`: por RUT, o hay una tabla de equivalencias?
- **Q6 · Despachos.** Existe `tickets.despacho` (mínimo) y sys_bodega propone `Despacho` / `DespachoLinea`, sin crear todavía. Propongo cumplir D2 con un esquema nuevo `bodega` (`despacho`, `despacho_item`, `despacho_evento`), con nombres de columnas alineados con sys_bodega y sin tocar `tickets.despacho`. ¿OK con el nombre `bodega`?

---

## 10. Pendiente para la etapa de datos

En pausa desde el 28-11-2026. Se retoma cuando terminen las fases demo.

**Ya decidido** (no se reabre): D1–D14 de §9.1. Entre ellas: las variables `PORTAL_MAESTROS_EDITABLE`, `PORTAL_PROBLEMAS_EDITABLE`, `PORTAL_AGENDA_EDITABLE` y `PORTAL_COTIZACIONES_EDITABLE` en `false`; que `tecnico.*` solo se lee; que un trabajo planificado es una `tecnico.visita` con `portal.trabajo` 1:1; que no se escribe en el legacy de cotizaciones (C1 → D13); sesiones, 2FA y tokens en `seguridad`; Resend y R2; Server Actions y Route Handlers.

**Por resolver:**
- **Q0** Jobs del Agent sin revisar y riesgo de `reconstruir.ps1` (detalle en §9.3). Bloquea la migración 006.
- **Q1** Reutilizar `tickets.*` en vez de crear `tk`, y si el portal puede escribir ahí.
- **Q2** Cómo calzan los cuatro tipos de cuenta del prototipo con los tres perfiles de `tickets.usuario_perfil`.
- **Q3** Uno o varios tipos de falla por ticket.
- **Q4** Notificaciones propias del portal más las de `tickets.notificacion` en solo lectura.
- **Q5** Fuente de las cotizaciones (`dmc_old` o `tickets.cotizacion`) y cómo se relacionan sus clientes y sucursales con `clientes.*`.
- **Q6** Esquema `bodega` para los despachos.
- **C1** Decidido (D13). Falta solo la tabla columna por columna de lo que escribiría el portal en el legacy, que sale de la consulta 003.
- **Permiso de Trabajos planificados** (diferencia 7 de la fase 1, aprobada así el 29-11-2026). El prototipo no tiene un permiso propio para la sección; en el demo la ve quien tiene `vis` (`lib/datos/reglas/permisos.ts`). Falta decidir si los roles de cliente llevan un permiso aparte (p. ej. `trab`) y cómo se guarda en la tabla de roles.

**Por correr:** `sql/consulta-003-esquemas-tickets-y-dmc-old.sql` (solo lectura).

**Cómo entra la BD sin tocar pantallas:** se agrega `lib/datos/sql/*.repo.ts` con las mismas interfaces de `lib/datos/repos.ts`, reutilizando las consultas de `lib/data/*`, y se cambia `DATA_SOURCE=sql`. Las reglas de `lib/datos/reglas/` y el `Contexto` no cambian.
