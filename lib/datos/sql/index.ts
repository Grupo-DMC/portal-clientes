import "server-only";
import type { ReposApp } from "../repos";
import { reposComercialSql } from "./comercial";
import { idNum, soloAdmin } from "./comun";
import { reposCuentasSql } from "./cuentas";
import { reposNotificacionesSql } from "./notificaciones";
import { logoClienteSql, reposMallsSql, reposNavegacionSql, reposPanelSql } from "./panel";
import { reposPortalSql } from "./portal";
import { reposProblemasSql } from "./problemas";
import { reposTicketsSql } from "./tickets";
import { reposTrabajosAdmSql } from "./trabajosAdm";
import { reposVisitasAdmSql } from "./visitasAdm";

// Implementación de la capa de datos sobre DMC_Core (DATA_SOURCE=sql). Misma interfaz
// que la demo (lib/datos/repos.ts): las pantallas no cambian.
//
// Lo que NO tiene fuente real hoy NUNCA lanza ni inventa datos:
// las lecturas responden vacío y las escrituras un Resultado de fallo con mensaje claro.
// La operación del panel va en un archivo por módulo (visitasAdm, problemas, tickets,
// trabajosAdm, comercial).
//   malls        se leen de clientes.mall; editarlos llega con la migración 022.

export function reposSql(): ReposApp {
  const portal = reposPortalSql();
  const cuentas = reposCuentasSql();
  const visitasAdm = reposVisitasAdmSql();
  const problemas = reposProblemasSql();
  const tickets = reposTicketsSql();
  const trabajosAdm = reposTrabajosAdmSql(portal.trabajos);
  const comercial = reposComercialSql();
  return {
    clientes: { ...portal.clientes, ...logoClienteSql() },
    sucursales: portal.sucursales,
    visitas: { ...portal.visitas, ...visitasAdm.visitas },
    trabajos: trabajosAdm.trabajos,
    malls: reposMallsSql(),
    problemas: problemas.problemas,
    tickets: tickets.tickets,
    cotizaciones: comercial.cotizaciones,
    despachos: comercial.despachos,
    cuentas: cuentas.cuentas,
    notificaciones: reposNotificacionesSql(),
    perfil: cuentas.perfil,
    sesiones: cuentas.sesiones,
    auditoria: cuentas.auditoria,
    navegacion: reposNavegacionSql(),
    panel: {
      ...reposPanelSql(cuentas.cuentas.listarCuentas, cuentas.cuentas.listarRoles),
      ...trabajosAdm.panel,
      ...comercial.panel,
      async listarCuentasCliente(ctx, clienteId) {
        soloAdmin(ctx);
        const n = idNum(clienteId);
        if (!n) return [];
        // La misma lectura que usa el portal del cliente, en el ámbito de ese cliente.
        // El contexto se acota aquí, solo después de comprobar que pregunta el equipo DMC.
        return cuentas.cuentas.listarCuentas({ ...ctx, clienteId: String(n), vistaCliente: true, sucursales: null });
      },
    },
    demo: null,
  };
}
