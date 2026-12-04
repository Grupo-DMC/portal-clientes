import "server-only";
import type { Contexto } from "../contratos/comun";
import type { BandejaNotif, Notificacion, PreferenciasNotif } from "../contratos/modulos";
import type { Repos } from "../repos";
import { aFechaHora, hhmm } from "../reglas/fechas";
import { iniciales } from "../reglas/texto";
import { EV_MIO, noLeidasDe, normalizarPreferencias, type ModoNotif } from "@/lib/notificaciones/comun";
import { almacen, type Crudo } from "./almacen";

// Campana del modo demo (prototipo: NTF_C, ntListA y ntMine). Cliente y admin
// tienen su propia lista, sus leídos y sus preferencias, guardados por
// «cuentaId:modo». Los avisos del cliente se filtran por su empresa, su
// alcance y sus permisos; los del admin cubren todos los clientes.

const d = () => almacen().d;
const esc = (t: string) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const DIAS3 = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const MES3 = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const diaCorto = (f: Date) => `${DIAS3[f.getDay()]} ${f.getDate()} ${MES3[f.getMonth()]}, ${hhmm(f.getHours() * 60 + f.getMinutes())}`;

export const modoNotif = (ctx: Contexto): ModoNotif => (ctx.tipo === "admin" && !ctx.vistaCliente ? "admin" : "cliente");
const claveDe = (ctx: Contexto) => `${ctx.cuentaId}:${modoNotif(ctx)}`;

/** «Ahora» del demo: el día de DEMO_HOY con la hora real (prototipo: AHORA). */
function ahora(): Date {
  const h = almacen().hoy;
  const n = new Date();
  return new Date(h.getFullYear(), h.getMonth(), h.getDate(), n.getHours(), n.getMinutes(), n.getSeconds());
}

interface Crudito {
  id: string;
  ev: string;
  a: { n: string; ini: string; c: "" | "sis" | "yo" };
  html: string;
  sub?: string;
  det?: string;
  t: Date;
  origen?: string;
  tag?: string;
  enlace: string | null;
  read: boolean;
}

const tec = (n: string) => ({ n, ini: iniciales(n).slice(0, 2), c: "" as const });
const SIS = { n: "Grupo DMC", ini: "DMC", c: "sis" as const };
const YO = { n: "Tú", ini: "TÚ", c: "yo" as const };

const enSuAlcance = (ctx: Contexto, sa: string | null | undefined) => !ctx.sucursales || (sa != null && ctx.sucursales.has(sa));
const visible = (ctx: Contexto, x: Crudo) => x.cli === ctx.clienteId && enSuAlcance(ctx, x.sa);
const sucAdm = (sa: string | null | undefined): Crudo | undefined => (sa ? (d().SUC_ADM as Crudo[]).find((s) => s.id === sa) : undefined);
const cliNombre = (id: string) => (d().CLIENTES_ADM as Crudo[]).find((c) => c.id === id)?.nombre ?? "Cliente";

// Avisos que nacen del estado de un dato (cotización por responder, trabajo por
// confirmar, fecha pedida, cotización solicitada): al responder, el dato cambia
// de estado y el aviso no debe desaparecer de «Todo», sino quedar leído. El demo
// recuerda qué datos ya generaron cada aviso y cuándo se vio por primera vez
// (los datos del prototipo no guardan la hora de la propuesta ni del pedido).
// Vive en globalThis para sobrevivir a la recarga en caliente; las claves son
// los objetos del almacén, así «Reiniciar datos demo» lo deja vacío solo.
type Huella = WeakMap<object, Date>;
type ConHuellas = typeof globalThis & { __dmcNotifHuellas?: Record<string, Huella> };
function huella(tipo: string): Huella {
  const g = globalThis as ConHuellas;
  g.__dmcNotifHuellas ??= {};
  return (g.__dmcNotifHuellas[tipo] ??= new WeakMap());
}
/** Recuerda los datos que hoy cumplen `cond` (con la primera vez que se vieron) y devuelve los que alguna vez la cumplieron. */
function recordados(tipo: string, lista: Crudo[], cond: (x: Crudo) => boolean): Crudo[] {
  const h = huella(tipo);
  const t = ahora();
  for (const x of lista) if (cond(x) && !h.has(x)) h.set(x, t);
  return lista.filter((x) => h.has(x));
}
/** La fecha real del dato si la tiene; si no, cuándo el demo lo vio en ese estado por primera vez. */
const fechaDe = (tipo: string, x: Crudo, real?: unknown): Date => (real instanceof Date && !isNaN(+real) ? real : (huella(tipo).get(x) ?? ahora()));
/** `pedido` del trabajo: objeto { fecha, motivo } (lo que guarda el portal) o texto plano (datos del prototipo). */
const motivoPedido = (p: unknown): string => {
  if (typeof p === "string") return p.replace(/^\s*Motivo:\s*/i, "").trim();
  if (p && typeof p === "object" && typeof (p as Crudo).motivo === "string") return (p as Crudo).motivo.trim();
  return "";
};

// ── Cliente ─────────────────────────────────────────────────────────────────
function enlaceCliente(go: Crudo | undefined): string | null {
  if (!go) return null;
  if (go.acta) return `/portal/visitas/${encodeURIComponent(go.acta)}`;
  if (go.suc != null) {
    const sa = d().$saDe.get(go.suc);
    return sa ? `/portal/sucursales?id=${encodeURIComponent(sa)}` : null;
  }
  if (go.view === "mi-perfil") return "/portal/perfil";
  return null;
}

function listaCliente(ctx: Contexto): Crudito[] {
  const x = d();
  if (!ctx.clienteId) return [];
  const L: Crudito[] = [];
  const esPuma = ctx.clienteId === x.PUMA_ID;
  // Seeds del prototipo (solo Puma): cada uno se muestra si la cuenta ve lo que menciona.
  if (esPuma) {
    const esSofia = ctx.tipo === "cliente" && ctx.correo === x.CLIENTE.usuario.correo;
    for (const n of x.NTF_C as Crudo[]) {
      if (n.ev === EV_MIO) {
        // «Mis cambios» de ejemplo: son de Sofía (el usuario del prototipo).
        if (esSofia) L.push({ id: n.id, ev: n.ev, a: YO, html: n.html, sub: n.sub, t: n.t, enlace: enlaceCliente(n.go), read: true });
        continue;
      }
      let ve = true;
      if (n.go?.acta) ve = (x.VIS_ALL as Crudo[]).some((v) => v.folio === n.go.acta && visible(ctx, v));
      else if (n.go?.suc != null) ve = enSuAlcance(ctx, x.$saDe.get(n.go.suc));
      else if (n.ev === "usuarios") ve = ctx.permisos.includes("cred");
      else if (n.ev !== "login") ve = !ctx.sucursales; // menciona una tienda sin enlace: solo quien ve todas
      if (ve) L.push({ id: n.id, ev: n.ev, a: n.a, html: n.html, sub: n.sub, det: n.det, t: n.t, origen: n.origen, tag: n.tag, enlace: enlaceCliente(n.go), read: !!n.read });
    }
  }
  // Respuestas de DMC en los tickets de su alcance (las 2 más recientes).
  if (ctx.permisos.includes("tk")) {
    const resp = ([...x.TICKETS, ...x.TK_OTROS] as Crudo[])
      .filter((t) => visible(ctx, t))
      .flatMap((t) => ((t.mov ?? []) as Crudo[]).filter((m) => m.dmc && m.t instanceof Date).map((m) => ({ t, m })))
      .sort((a, b) => +b.m.t - +a.m.t)
      .slice(0, 2);
    resp.forEach(({ t, m }, i) =>
      L.push({ id: `tk:${t.id}:${+m.t}`, ev: "respuesta", a: SIS, html: `respondió el ticket <b>${esc(t.id)}</b>`, sub: sucAdm(t.sa)?.nombre ?? "", det: String(m.dmc).slice(0, 160), t: m.t, tag: "Tickets", enlace: `/portal/tickets?id=${encodeURIComponent(t.id)}`, read: i > 0 })
    );
  }
  // Cotizaciones que DMC envió y esperan respuesta (las 2 más recientes). Al
  // aprobarla o rechazarla el aviso sigue en «Todo», leído, con lo que se respondió.
  if (ctx.permisos.includes("cot")) {
    recordados("cot", [...x.COTIZ, ...x.AQ_COT] as Crudo[], (c) => c.estado === "pend")
      .filter((c) => visible(ctx, c) && c.emit instanceof Date)
      .sort((a, b) => +b.emit - +a.emit)
      .slice(0, 2)
      .forEach((c) => {
        const det = c.estado === "aprob" ? "La aprobaste." : c.estado === "rech" ? "La rechazaste." : c.estado === "pend" ? "" : "Ya no espera tu respuesta.";
        L.push({ id: `cot:${c.folio}`, ev: "cotizacion", a: tec(c.ejec?.n ?? "Grupo DMC"), html: `te envió la cotización <b>${esc(c.folio)}</b>`, sub: [c.titulo, sucAdm(c.sa)?.nombre].filter(Boolean).join(" · "), det, t: c.emit, tag: "Cotizaciones", enlace: `/portal/cotizaciones?folio=${encodeURIComponent(c.folio)}`, read: c.estado !== "pend" });
      });
  }
  // Trabajos con fecha propuesta por confirmar. Al confirmar o pedir otra fecha el
  // aviso queda leído; la hora es la de la propuesta (o la primera vez que se vio).
  if (ctx.permisos.includes("vis")) {
    const hoy = +almacen().hoy;
    recordados("tp", [...x.TRABAJOS, ...x.TP_OTROS] as Crudo[], (t) => t.estado === "prop")
      .filter((t) => visible(ctx, t) && t.ini instanceof Date && +t.ini >= hoy)
      .sort((a, b) => +a.ini - +b.ini)
      .slice(0, 2)
      .forEach((t) => {
        const det = t.estado === "prop" ? "Confírmala o pide otra fecha." : t.estado === "conf" ? "La confirmaste." : t.estado === "repr" ? "Pediste otra fecha." : "Ya no espera tu confirmación.";
        L.push({ id: `tp:${t.id}`, ev: "trabajo", a: SIS, html: `propone el <b>${diaCorto(t.ini)}</b> para ${esc(t.titulo)}`, sub: sucAdm(t.sa)?.nombre ?? "", det, t: fechaDe("tp", t, t.propuesto), tag: "Trabajos", enlace: `/portal/trabajos-planificados?id=${encodeURIComponent(t.id)}`, read: t.estado !== "prop" });
      });
  }
  return L;
}

// ── Admin ───────────────────────────────────────────────────────────────────
function enlaceAdmin(go: Crudo | undefined): string | null {
  if (!go) return null;
  if (go.solic) return "/panel/cuentas?tab=solic";
  if (go.cta) return `/panel/cuentas?id=${encodeURIComponent(go.cta)}`;
  if (go.asuc) return `/panel/sucursales?id=${encodeURIComponent(go.asuc)}`;
  if (go.mall) return `/panel/malls?id=${encodeURIComponent(go.mall)}`;
  if (go.cli) return `/panel/clientes/${encodeURIComponent(go.cli)}`;
  if (go.avis) {
    // La visita del aviso, por su folio (como en el portal), para abrirla al llegar.
    const v = (d().VIS_ADM as Crudo[]).find((y) => y.id === go.avis);
    return v?.folio ? `/panel/visitas?folio=${encodeURIComponent(v.folio)}` : "/panel/visitas";
  }
  if (go.sinvis) return "/panel/sucursales";
  if (go.view === "adm-perfil") return "/panel/perfil";
  return null;
}

function listaAdmin(): Crudito[] {
  const x = d();
  const L: Crudito[] = (x.NT_LIST_A as Crudo[]).map((n) => ({ id: n.id, ev: n.ev, a: n.ev === EV_MIO ? YO : n.a, html: n.html, sub: n.sub, det: n.det, t: n.t, origen: n.origen, tag: n.tag, enlace: enlaceAdmin(n.go), read: n.ev === EV_MIO || !!n.read }));
  const hoy = +almacen().hoy;
  // Fechas pedidas por los clientes: al reprogramar, el aviso queda leído en «Todo».
  recordados("repr", [...x.TRABAJOS, ...x.TP_OTROS] as Crudo[], (t) => t.estado === "repr")
    .filter((t) => t.ini instanceof Date && +t.ini >= hoy)
    .sort((a, b) => +fechaDe("repr", b, b.pedido?.creado) - +fechaDe("repr", a, a.pedido?.creado))
    .slice(0, 3)
    .forEach((t) =>
      L.push({ id: `repr:${t.id}`, ev: "repr", a: tec(cliNombre(t.cli)), html: `pidió otra fecha para <b>${esc(t.titulo)}</b>`, sub: [cliNombre(t.cli), sucAdm(t.sa)?.nombre].filter(Boolean).join(" · "), det: motivoPedido(t.pedido), t: fechaDe("repr", t, t.pedido?.creado), tag: "Trabajos", enlace: `/panel/trabajos-planificados?id=${encodeURIComponent(t.id)}`, read: t.estado !== "repr" })
    );
  // Cotizaciones pedidas por los clientes: al responderlas, el aviso queda leído en «Todo».
  recordados("sol", [...x.COTIZ, ...x.AQ_COT] as Crudo[], (c) => c.estado === "sol")
    .filter((c) => c.emit instanceof Date)
    .sort((a, b) => +b.emit - +a.emit)
    .slice(0, 3)
    .forEach((c) =>
      L.push({ id: `sol:${c.folio}`, ev: "solcot", a: tec(c.por || cliNombre(c.cli)), html: `pidió una cotización: <b>${esc(c.titulo)}</b>`, sub: [cliNombre(c.cli), sucAdm(c.sa)?.nombre].filter(Boolean).join(" · "), t: c.emit, tag: "Cotizaciones", enlace: `/panel/cotizaciones?folio=${encodeURIComponent(c.folio)}`, read: c.estado !== "sol" })
    );
  return L;
}

// ── Repo ────────────────────────────────────────────────────────────────────
function preferencias(ctx: Contexto): PreferenciasNotif {
  return normalizarPreferencias(modoNotif(ctx), almacen().notifPrefs.get(claveDe(ctx)));
}

function lista(ctx: Contexto): Notificacion[] {
  const modo = modoNotif(ctx);
  const leidas = almacen().notifLeidas.get(claveDe(ctx));
  const base = modo === "admin" ? listaAdmin() : listaCliente(ctx);
  // «Mis cambios» de esta cuenta en este modo (el admin en la vista cliente no cambia nada).
  const propios: Crudito[] = (almacen().cambios.get(claveDe(ctx)) ?? []).map((c) => ({ id: c.id, ev: EV_MIO, a: YO, html: c.html, t: new Date(c.fecha), enlace: c.enlace, read: true }));
  return [...propios, ...base].map((n) => ({
    id: n.id,
    evento: n.ev,
    actor: { nombre: n.a.n, iniciales: n.a.ini, clase: n.a.c },
    html: n.html,
    sub: n.sub ?? "",
    detalle: n.det ?? "",
    fecha: n.t instanceof Date && !isNaN(+n.t) ? aFechaHora(n.t) : "",
    etiqueta: n.tag ?? "",
    origen: n.origen ?? "",
    leida: n.ev === EV_MIO || n.read || !!leidas?.has(n.id),
    enlace: n.enlace,
  }));
}

/** «Mis cambios»: también lo usa el admin (PanelRepo.registrarCambio). */
export function registrarCambioDemo(ctx: Contexto, html: string, enlace: string | null) {
  if (ctx.vistaCliente) return; // la vista cliente es de solo lectura
  const m = almacen().cambios;
  const k = claveDe(ctx);
  const L = m.get(k) ?? [];
  L.unshift({ id: "c" + Date.now().toString(36) + L.length, html, fecha: aFechaHora(ahora()), enlace });
  m.set(k, L.slice(0, 100));
}

export function misCambiosDemo(ctx: Contexto) {
  return almacen().cambios.get(claveDe(ctx)) ?? [];
}

export function reposNotificacionesDemo(): Repos["notificaciones"] {
  return {
    async bandeja(ctx): Promise<BandejaNotif> {
      return { modo: modoNotif(ctx), lista: lista(ctx), preferencias: preferencias(ctx) };
    },
    async noLeidas(ctx) {
      return noLeidasDe(lista(ctx), preferencias(ctx));
    },
    async marcarLeida(ctx, id) {
      if (!lista(ctx).some((n) => n.id === id)) return { ok: false, error: "Ese aviso ya no existe." };
      const m = almacen().notifLeidas;
      const k = claveDe(ctx);
      m.set(k, (m.get(k) ?? new Set()).add(id));
      return { ok: true, datos: null };
    },
    async marcarTodasLeidas(ctx) {
      const m = almacen().notifLeidas;
      const k = claveDe(ctx);
      const s = m.get(k) ?? new Set<string>();
      for (const n of lista(ctx)) if (n.evento !== EV_MIO) s.add(n.id);
      m.set(k, s);
      return { ok: true, datos: null };
    },
    async guardarPreferencias(ctx, p) {
      almacen().notifPrefs.set(claveDe(ctx), normalizarPreferencias(modoNotif(ctx), p));
      return { ok: true, datos: null };
    },
    async registrarCambio(ctx, html, enlace) {
      registrarCambioDemo(ctx, html, enlace);
    },
  };
}

