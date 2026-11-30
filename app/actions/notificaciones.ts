"use server";
import { getRepos } from "@/lib/datos";
import type { Resultado } from "@/lib/datos/contratos/comun";
import { SinPermiso, SoloLectura } from "@/lib/datos/errores";
import { log } from "@/lib/log";
import { normalizarPreferencias } from "@/lib/notificaciones/comun";
import { obtenerContexto } from "@/lib/server/contexto";

// Server Actions de la campana (prototipo: POST /portal/notificaciones/{id}/leida,
// POST /portal/notificaciones/leidas y PUT /portal|admin/notificaciones/preferencias).
// El modo (cliente o admin) sale de la sesión, no del navegador. Ninguna lanza:
// si algo falla devuelven { ok: false } y la campana sigue funcionando.

async function conSesion<T>(nombre: string, fn: (ctx: NonNullable<Awaited<ReturnType<typeof obtenerContexto>>>) => Promise<Resultado<T>>): Promise<Resultado<T>> {
  try {
    const ctx = await obtenerContexto();
    if (!ctx) return { ok: false, error: "Tu sesión terminó. Vuelve a ingresar." };
    return await fn(ctx);
  } catch (e) {
    if (e instanceof SinPermiso || e instanceof SoloLectura) return { ok: false, error: e.message };
    log.error(nombre, { err: e });
    return { ok: false, error: "No pudimos guardar el cambio. Inténtalo de nuevo." };
  }
}

const modoDe = (ctx: { tipo: string; vistaCliente: boolean }) => (ctx.tipo === "admin" && !ctx.vistaCliente ? "admin" : "cliente");

export async function marcarNotificacionLeida(id: string) {
  return conSesion("marcarNotificacionLeida", (ctx) => getRepos().notificaciones.marcarLeida(ctx, String(id ?? "").slice(0, 120)));
}

export async function marcarTodasLeidas() {
  return conSesion("marcarTodasLeidas", (ctx) => getRepos().notificaciones.marcarTodasLeidas(ctx));
}

export async function guardarPreferenciasNotif(p: unknown) {
  return conSesion("guardarPreferenciasNotif", (ctx) => getRepos().notificaciones.guardarPreferencias(ctx, normalizarPreferencias(modoDe(ctx), p)));
}

// Descargas que se arman en el navegador (calendario .ics y cotización): dejan
// su línea en «Mis cambios». El texto se arma aquí con lo que se permite, nunca
// con HTML del navegador.
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const REF = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;

export async function registrarDescarga(tipo: "ics-trabajos" | "ics-trabajo" | "ics-despacho" | "cotizacion", ref?: string, cantidad?: number) {
  return conSesion("registrarDescarga", async (ctx) => {
    if (ctx.vistaCliente) return { ok: true, datos: null };
    const r = typeof ref === "string" && REF.test(ref) ? ref : "";
    const n = Math.max(0, Math.min(9999, Math.floor(Number(cantidad) || 0)));
    const adm = modoDe(ctx) === "admin";
    const trabajos = adm ? "/panel/trabajos-planificados" : "/portal/trabajos-planificados";
    const cot = adm ? "/panel/cotizaciones" : "/portal/cotizaciones";
    let html = "";
    let enlace: string | null = null;
    if (tipo === "ics-trabajos") {
      html = `descargaste <b>${n} ${n === 1 ? "trabajo" : "trabajos"}</b> para tu calendario`;
      enlace = trabajos;
    } else if (tipo === "ics-trabajo") {
      html = "descargaste un trabajo para tu calendario";
      enlace = r ? `${trabajos}?id=${encodeURIComponent(r)}` : trabajos;
    } else if (tipo === "ics-despacho") {
      html = r ? `descargaste el despacho <b>${esc(r)}</b> para tu calendario` : "descargaste un despacho para tu calendario";
      enlace = cot;
    } else if (tipo === "cotizacion") {
      html = r ? `descargaste la cotización <b>${esc(r)}</b>` : "descargaste una cotización";
      enlace = r ? `${cot}?folio=${encodeURIComponent(r)}` : cot;
    } else return { ok: false, error: "Descarga desconocida." };
    await getRepos().notificaciones.registrarCambio(ctx, html, enlace);
    return { ok: true, datos: null };
  });
}
