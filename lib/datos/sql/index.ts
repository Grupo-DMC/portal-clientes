import "server-only";
import type { Repos } from "../repos";
import { reposCuentasSql } from "./cuentas";
import { conPendientes, fallo } from "./comun";
import { reposNotificacionesSql } from "./notificaciones";
import { logoClienteSql, reposMallsSql, reposNavegacionSql, reposPanelSql } from "./panel";
import { reposPortalSql } from "./portal";

// Implementación de la capa de datos sobre DMC_Core (DATA_SOURCE=sql). Misma interfaz
// que la demo (lib/datos/repos.ts): las pantallas no cambian.
//
// Lo que NO tiene fuente real hoy NUNCA lanza ni inventa datos (comun.ts › conPendientes):
// las lecturas responden vacío y las escrituras un Resultado de fallo con mensaje claro.
//   tickets      tickets.* está vacío, es de sys_tickets y no tiene cliente_id.
//   cotizaciones viven en dmc_old con ids propios de cliente (hay que definir el cruce).
//   despachos    no existe la tabla (sys_bodega no está creada).
//   problemas    el seguimiento (estado y tipo editables) llega con la migración 015.
//   malls        se leen de clientes.mall; editarlos llega con la migración 022.

const SIN_TICKETS = "Los tickets todavía no están conectados a la base de datos real.";
const SIN_COMERCIAL = "Las cotizaciones y los despachos todavía no están conectados a la base de datos real.";

export function reposSql(): Repos {
  const portal = reposPortalSql();
  const cuentas = reposCuentasSql();
  return {
    clientes: { ...portal.clientes, ...logoClienteSql() },
    sucursales: portal.sucursales,
    visitas: portal.visitas,
    trabajos: portal.trabajos,
    malls: reposMallsSql(),
    problemas: conPendientes<Repos["problemas"]>("problemas", {
      listarProblemas: async () => [],
    }),
    tickets: conPendientes<Repos["tickets"]>("tickets", {
      listarTickets: async () => [],
      contactosSugeridos: async () => ({}),
      crearTicket: async () => fallo(SIN_TICKETS),
      confirmarSolucion: async () => fallo(SIN_TICKETS),
      sigueFallando: async () => fallo(SIN_TICKETS),
    }),
    cotizaciones: conPendientes<Repos["cotizaciones"]>("cotizaciones", {
      listarCotizaciones: async () => [],
      pedirCotizacion: async () => fallo(SIN_COMERCIAL),
      aprobarCotizacion: async () => fallo(SIN_COMERCIAL),
      rechazarCotizacion: async () => fallo(SIN_COMERCIAL),
      preguntarCotizacion: async () => fallo(SIN_COMERCIAL),
    }),
    despachos: conPendientes<Repos["despachos"]>("despachos", {
      listarDespachos: async () => [],
      confirmarRecepcion: async () => fallo(SIN_COMERCIAL),
      reportarProblemaDespacho: async () => fallo(SIN_COMERCIAL),
    }),
    cuentas: cuentas.cuentas,
    notificaciones: reposNotificacionesSql(),
    perfil: cuentas.perfil,
    sesiones: cuentas.sesiones,
    auditoria: cuentas.auditoria,
    navegacion: reposNavegacionSql(),
    panel: reposPanelSql(cuentas.cuentas.listarCuentas, cuentas.cuentas.listarRoles),
    demo: null,
  };
}
