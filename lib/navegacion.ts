// Menús de la barra lateral (prototipo: NAV y NAV_ADM) y títulos de cada ruta.
// Sin dependencias de servidor: lo usan el layout (para filtrar por permiso) y
// el shell (para el título de la barra superior).
import type { ContadoresAdmin, ContadoresCliente } from "@/lib/datos/contratos/modulos";
import type { Permiso } from "@/lib/datos/contratos/comun";

export type IconoNav = "dash" | "suc" | "cal" | "tic" | "plan" | "doc" | "key" | "mall" | "users";

export interface ItemNav {
  href: string;
  titulo: string;
  icono: IconoNav;
  permiso?: Permiso;
  contador?: keyof ContadoresCliente | keyof ContadoresAdmin;
  /** Contador en rojo cuando hay algo pendiente. */
  alerta?: boolean;
  /** Un 0 no se muestra (prototipo: `|| null`). */
  ocultarCero?: boolean;
  /** false = la sección todavía no está rediseñada: el menú muestra un aviso en vez de navegar (prototipo: `lista`). */
  lista?: boolean;
}
export interface GrupoNav {
  seccion: string | null;
  items: ItemNav[];
}

export const NAV_CLIENTE: GrupoNav[] = [
  { seccion: null, items: [{ href: "/portal", titulo: "Dashboard", icono: "dash", permiso: "dash" }] },
  {
    seccion: "Operación",
    items: [
      { href: "/portal/sucursales", titulo: "Mis sucursales", icono: "suc", permiso: "suc", contador: "sucursales" },
      { href: "/portal/visitas", titulo: "Visitas", icono: "cal", permiso: "vis", contador: "visitas" },
      { href: "/portal/tickets", titulo: "Tickets", icono: "tic", permiso: "tk", contador: "ticketsAbiertos", alerta: true },
      { href: "/portal/trabajos-planificados", titulo: "Trabajos planificados", icono: "plan", permiso: "vis", contador: "trabajosSemana" },
    ],
  },
  { seccion: "Comercial", items: [{ href: "/portal/cotizaciones", titulo: "Cotizaciones y despachos", icono: "doc", permiso: "cot", contador: "comercialPendiente", alerta: true, ocultarCero: true }] },
  { seccion: "Administración", items: [{ href: "/portal/credenciales", titulo: "Credenciales de locales", icono: "key", permiso: "cred" }] },
];

export const NAV_ADMIN: GrupoNav[] = [
  { seccion: null, items: [{ href: "/panel", titulo: "Dashboard", icono: "dash" }] },
  {
    seccion: "Operación",
    items: [
      // Segunda mitad del admin: Visitas, Tickets y Problemas todavía sin rediseñar (lista: false).
      { href: "/panel/visitas", titulo: "Visitas", icono: "cal", lista: false },
      { href: "/panel/tickets", titulo: "Tickets", icono: "tic", contador: "ticketsVigentes", alerta: true, lista: false },
      { href: "/panel/trabajos-planificados", titulo: "Trabajos planificados", icono: "plan", contador: "trabajosPidenFecha", alerta: true, ocultarCero: true },
      { href: "/panel/problemas", titulo: "Problemas", icono: "tic", contador: "problemasAbiertos", alerta: true, lista: false },
    ],
  },
  { seccion: "Comercial", items: [{ href: "/panel/cotizaciones", titulo: "Cotizaciones y despachos", icono: "doc", contador: "comercialPendiente", alerta: true, ocultarCero: true }] },
  {
    seccion: "Clientes",
    items: [
      { href: "/panel/clientes", titulo: "Clientes", icono: "doc", contador: "clientes" },
      { href: "/panel/sucursales", titulo: "Sucursales", icono: "suc", contador: "sucursales" },
      { href: "/panel/malls", titulo: "Malls", icono: "mall", contador: "malls" },
      { href: "/panel/cuentas", titulo: "Cuentas del portal", icono: "users", contador: "cuentas" },
    ],
  },
];

/** Rutas sin entrada en el menú (prototipo: RUTAS_EXTRA). */
const EXTRA: Record<string, string> = { "/portal/perfil": "Mi perfil", "/panel/perfil": "Mi cuenta" };

/** Título de la barra superior para una ruta (el ítem del menú que la contiene). */
export function tituloDeRuta(ruta: string): string {
  if (EXTRA[ruta]) return EXTRA[ruta];
  const visita = /^\/portal\/visitas\/(.+)$/.exec(ruta);
  if (visita) return "Visita " + decodeURIComponent(visita[1]);
  const items = [...NAV_CLIENTE, ...NAV_ADMIN].flatMap((g) => g.items);
  const exacto = items.find((i) => i.href === ruta);
  if (exacto) return exacto.titulo;
  const padre = items.filter((i) => i.href !== "/portal" && i.href !== "/panel" && ruta.startsWith(i.href + "/")).sort((a, b) => b.href.length - a.href.length)[0];
  return padre?.titulo ?? "Dashboard";
}

/** Ítem del menú de una ruta (o el que la contiene). */
function itemDe(href: string): ItemNav | undefined {
  const ruta = href.split("?")[0];
  const items = [...NAV_CLIENTE, ...NAV_ADMIN].flatMap((g) => g.items);
  return items.find((i) => i.href === ruta) ?? items.filter((i) => i.href !== "/portal" && i.href !== "/panel" && ruta.startsWith(i.href + "/"))[0];
}

/** null si la ruta ya está rediseñada; si no, el aviso que se muestra en su lugar (prototipo: navegar con `lista` en false). */
export function avisoNoLista(href: string): string | null {
  const it = itemDe(href);
  return it && it.lista === false ? `«${it.titulo}» aún no está rediseñada.` : null;
}

/** ¿El ítem está activo para esta ruta? (Dashboard solo en su ruta exacta.) */
export function itemActivo(href: string, ruta: string): boolean {
  if (href === "/portal" || href === "/panel") return ruta === href;
  return ruta === href || ruta.startsWith(href + "/");
}
