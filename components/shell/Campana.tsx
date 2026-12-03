"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { guardarPreferenciasNotif, marcarNotificacionLeida, marcarTodasLeidas as marcarTodasAccion } from "@/app/actions/notificaciones";
import { useHoy } from "@/components/ui/Fechas";
import { IcCampana } from "@/components/ui/Iconos";
import { PanelLateral } from "@/components/ui/PanelLateral";
import { useToast } from "@/components/ui/Toast";
import type { Notificacion, PrefEvento, PreferenciasNotif } from "@/lib/datos/contratos/modulos";
import { DIA_MS, hhmm } from "@/lib/datos/reglas/fechas";
import { plural } from "@/lib/datos/reglas/texto";
import { avisoNoLista, itemActivo, type GrupoNav } from "@/lib/navegacion";
import {
  avisosDe,
  EV_MIO,
  eventosDe,
  noLeidasDe,
  normalizarNotificacion,
  normalizarPreferencias,
  prefDe,
  preferenciasPorDefecto,
  textoNumero,
  type ModoNotif,
} from "@/lib/notificaciones/comun";

// Campana de notificaciones (prototipo: #ntSheet, ntRender, ntCfgRender).
// Cliente y admin tienen su propia lista, sus eventos y sus preferencias: el
// modo sale de la sesión en el servidor y aquí solo se pide el que corresponde
// a este shell. Si GET /api/notificaciones falla o viene vacío, la campana
// queda vacía y sin número: nunca muestra un error.

const MES3 = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const CLAVE_LOCAL: Record<ModoNotif, string> = { cliente: "dmc-portal-ntver", admin: "dmc-admin-ntver" };

function leerLocal(modo: ModoNotif): PreferenciasNotif | null {
  try {
    const s = localStorage.getItem(CLAVE_LOCAL[modo]);
    return s ? normalizarPreferencias(modo, JSON.parse(s)) : null;
  } catch {
    return null;
  }
}
function guardarLocal(modo: ModoNotif, p: PreferenciasNotif) {
  try {
    localStorage.setItem(CLAVE_LOCAL[modo], JSON.stringify(p));
  } catch {
    /* sin almacenamiento local: queda solo en la cuenta */
  }
}

/** «Ding» corto (prototipo: ntDing). */
function ding() {
  try {
    const W = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const C = W.AudioContext ?? W.webkitAudioContext;
    if (!C) return;
    const a = new C();
    const o = a.createOscillator();
    const g = a.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.12, a.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + 0.35);
    o.connect(g);
    g.connect(a.destination);
    o.start();
    o.stop(a.currentTime + 0.36);
  } catch {
    /* sin audio */
  }
}

const textoPlano = (html: string) =>
  html
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|quot|#39);/g, (m) => ({ "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" })[m]!);

/** El texto del aviso con <b> como único marcado: el resto de etiquetas se descarta (nada de innerHTML). */
function ConNegritas({ html }: { html: string }) {
  return (
    <>
      {html.split(/(<b>[\s\S]*?<\/b>)/g).map((p, i) => (p.startsWith("<b>") && p.endsWith("</b>") ? <b key={i}>{textoPlano(p.slice(3, -4))}</b> : textoPlano(p)))}
    </>
  );
}

// ── Estado ──────────────────────────────────────────────────────────────────
export interface Campana {
  modo: ModoNotif;
  lista: Notificacion[];
  prefs: PreferenciasNotif;
  /** null mientras no llega la primera respuesta. */
  cargada: boolean;
  noLeidas: number;
  recargar: () => void;
  marcarLeida: (n: Notificacion) => void;
  marcarTodas: () => void;
  guardar: (p: PreferenciasNotif) => Promise<boolean>;
}

/** Lista, preferencias y número de la campana de un modo. `inicial` es el número que calculó el servidor al pintar la página. */
export function useCampana(modo: ModoNotif, inicial: number): Campana {
  const [lista, setLista] = useState<Notificacion[]>([]);
  const [prefs, setPrefs] = useState<PreferenciasNotif>(() => preferenciasPorDefecto(modo));
  const [cargada, setCargada] = useState(false);
  const pedido = useRef(0);
  const conocidos = useRef<Set<string> | null>(null);
  // Número del servidor con el que se pidió la última lista. Si el servidor manda otro
  // (p. ej. tras router.refresh() después de una acción), la lista quedó vieja: mientras
  // llega la nueva, el botón muestra el número del servidor.
  const inicialActual = useRef(inicial);
  const [cargadaCon, setCargadaCon] = useState<number | null>(null);
  useEffect(() => {
    inicialActual.current = inicial;
  }, [inicial]);

  const recargar = useCallback(async () => {
    const n = ++pedido.current;
    const con = inicialActual.current;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 10000);
    let nueva: Notificacion[] = [];
    let p: PreferenciasNotif | null = null;
    try {
      // ?mock-notif=vacio|error|lento en la URL de la página (solo demo o desarrollo) para probar la campana.
      const mock = new URLSearchParams(location.search).get("mock-notif");
      const r = await fetch(`/api/notificaciones?modo=${modo}${mock ? "&mock=" + encodeURIComponent(mock) : ""}`, { cache: "no-store", signal: ctrl.signal });
      if (r.ok) {
        const j: unknown = await r.json().catch(() => null);
        const o = (j && typeof j === "object" ? j : {}) as Record<string, unknown>;
        nueva = (Array.isArray(o.lista) ? o.lista : []).map(normalizarNotificacion).filter((x): x is Notificacion => !!x);
        if (o.preferencias) p = normalizarPreferencias(modo, o.preferencias);
      }
    } catch {
      /* red caída o sin respuesta: campana vacía */
    } finally {
      clearTimeout(t);
    }
    if (n !== pedido.current) return; // llegó una respuesta más nueva
    // Las preferencias guardadas en la cuenta mandan; sin API, las de este equipo.
    const pf = p ?? leerLocal(modo) ?? preferenciasPorDefecto(modo);
    // «navegador» es de este equipo: se respeta lo que diga el equipo si la cuenta no lo pidió.
    const loc = leerLocal(modo);
    if (loc && p) pf.navegador = loc.navegador;
    setPrefs(pf);
    setLista(nueva);
    setCargada(true);
    setCargadaCon(con);
    // Avisos nuevos desde la última carga: aviso del navegador y sonido (prototipo: «Avisar»).
    const antes = conocidos.current;
    conocidos.current = new Set(nueva.map((x) => x.id));
    if (!antes) return;
    const recien = nueva.filter((x) => !antes.has(x.id) && !x.leida && x.evento !== EV_MIO && prefDe(x, pf) === "avisar");
    if (!recien.length) return;
    if (pf.sonido) ding();
    if (pf.navegador && "Notification" in window && Notification.permission === "granted") {
      try {
        const x = recien[0];
        new Notification(recien.length > 1 ? `${recien.length} avisos nuevos` : `${x.actor.nombre} ${textoPlano(x.html)}`, { body: x.sub || "Portal de clientes · Grupo DMC", tag: "dmc-" + x.id });
      } catch {
        /* el navegador no deja crear avisos aquí */
      }
    }
  }, [modo]);

  const marcarLeida = useCallback((x: Notificacion) => {
    if (x.leida) return;
    setLista((L) => L.map((y) => (y.id === x.id ? { ...y, leida: true } : y)));
    // Si la API falla, queda leído en esta pantalla y vuelve en la próxima carga.
    marcarNotificacionLeida(x.id).catch(() => {});
  }, []);

  const marcarTodas = useCallback(() => {
    setLista((L) => L.map((y) => (y.evento === EV_MIO ? y : { ...y, leida: true })));
    marcarTodasAccion().catch(() => {});
  }, []);

  const guardar = useCallback(
    async (p: PreferenciasNotif) => {
      const limpio = normalizarPreferencias(modo, p);
      setPrefs(limpio);
      guardarLocal(modo, limpio);
      const r = await guardarPreferenciasNotif(limpio).catch(() => null);
      return !!r?.ok;
    },
    [modo]
  );

  const delServidor = Number.isFinite(inicial) ? Math.max(0, inicial) : 0;
  const noLeidas = cargada && cargadaCon === inicial ? noLeidasDe(lista, prefs) : delServidor;
  return { modo, lista, prefs, cargada, noLeidas, recargar, marcarLeida, marcarTodas, guardar };
}

// ── Botón ───────────────────────────────────────────────────────────────────
export function BotonCampana({ c, clase, onAbrir }: { c: Campana; clase: string; onAbrir: () => void }) {
  const n = textoNumero(c.noLeidas);
  return (
    <button type="button" className={"pc-ib " + clase} data-ntopen="" aria-label={n ? `Notificaciones, ${c.noLeidas} sin leer` : "Notificaciones"} aria-haspopup="dialog" onClick={onAbrir}>
      <IcCampana />
      {n && <span className="sb-bdg ntf-n">{n}</span>}
    </button>
  );
}

// ── Panel ───────────────────────────────────────────────────────────────────
type Tab = "todo" | "avisos" | "mios";

const VACIO: Record<ModoNotif, Record<Tab, [string, string]>> = {
  cliente: {
    todo: ["No hay notificaciones", "Cuando haya novedades en tus sucursales aparecerán aquí."],
    avisos: ["No tienes avisos", "Aquí llega lo que marcaste como «Avisar»: visitas completadas, tickets, cotizaciones y más."],
    mios: ["Aún no hay cambios tuyos", "Aquí verás lo que cambies en el portal: tu perfil, contraseña, sesiones y descargas."],
  },
  admin: {
    todo: ["No hay notificaciones", "Cuando haya novedades de los clientes aparecerán aquí."],
    avisos: ["No hay avisos", "Aquí llega lo que marcaste como «Avisar»: problemas abiertos, contraseñas pedidas, invitaciones y más."],
    mios: ["Aún no hay cambios tuyos", "Aquí verás lo que cambies: clientes, sucursales, malls, cuentas y tu perfil."],
  },
};

const IcAjustes = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="10" cy="17" r="2" />
  </svg>
);
const IcVolver = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="m15 18-6-6 6-6" />
  </svg>
);

interface PropsPanel {
  c: Campana;
  abierto: boolean;
  onCerrar: () => void;
  /** Menú ya filtrado por permisos: un aviso que lleva a una sección que la cuenta no ve no navega. */
  grupos: GrupoNav[];
}

export function PanelNotificaciones({ c, abierto, onCerrar, grupos }: PropsPanel) {
  const router = useRouter();
  const toast = useToast();
  const hoy = useHoy();
  const [tab, setTab] = useState<Tab>("todo");
  const [draft, setDraft] = useState<PreferenciasNotif | null>(null);
  const [guardando, setGuardando] = useState(false);
  const volver = useRef<HTMLButtonElement>(null);

  // Al abrir: la lista, no la configuración.
  useEffect(() => {
    if (abierto) setDraft(null);
  }, [abierto]);
  // Al entrar a «Qué quiero ver», el foco va a «Volver».
  const enConfig = draft !== null;
  useEffect(() => {
    if (enConfig) volver.current?.focus();
  }, [enConfig]);

  const ahora = () => {
    const n = new Date();
    return new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate(), n.getHours(), n.getMinutes());
  };
  const fechaDe = (x: Notificacion) => (x.fecha ? new Date(x.fecha) : null);
  const diaRel = (d: Date) => Math.round((+new Date(d.getFullYear(), d.getMonth(), d.getDate()) - +hoy) / DIA_MS);
  const cuando = (d: Date | null) => {
    if (!d || isNaN(+d)) return "Sin fecha";
    const min = Math.round((+ahora() - +d) / 60000);
    const hm = hhmm(d.getHours() * 60 + d.getMinutes());
    const dd = diaRel(d);
    if (dd === 0) return min < 1 ? "recién" : min < 60 ? `hace ${min} min` : `hoy ${hm}`;
    if (dd === -1) return `ayer ${hm}`;
    return `${d.getDate()} ${MES3[d.getMonth()]}${d.getFullYear() !== hoy.getFullYear() ? " " + d.getFullYear() : ""} ${hm}`;
  };
  const grupo = (d: Date | null) => {
    if (!d || isNaN(+d)) return "Antes";
    const dd = diaRel(d);
    return dd >= 0 ? "Hoy" : dd === -1 ? "Ayer" : "Antes";
  };

  /** Lleva al destino del aviso si existe en este modo y la cuenta lo ve; si no, avisa y no navega. */
  const ir = (href: string) => {
    const ruta = href.split("?")[0];
    const raiz = c.modo === "admin" ? "/panel" : "/portal";
    if (!(ruta === raiz || ruta.startsWith(raiz + "/"))) return toast("Ese aviso es de la otra vista.");
    const aviso = avisoNoLista(href);
    if (aviso) return toast(aviso);
    const ok = ruta === raiz + "/perfil" || grupos.some((g) => g.items.some((i) => itemActivo(i.href, ruta)));
    if (!ok) return toast("Tu cuenta no tiene acceso a esa sección.");
    onCerrar();
    router.push(href);
  };

  const abrir = (x: Notificacion) => {
    c.marcarLeida(x);
    if (x.enlace) ir(x.enlace);
  };

  // ── Configuración («Qué quiero ver») ──
  if (draft) {
    const set = (cambio: Partial<PreferenciasNotif>) => setDraft((d) => (d ? { ...d, ...cambio } : d));
    const chk = (k: "propios" | "navegador" | "sonido", t: string, s: string) => (
      <label className="nt-chk">
        <input
          type="checkbox"
          checked={draft[k]}
          onChange={(e) => {
            const v = e.target.checked;
            set({ [k]: v });
            if (k === "sonido" && v) ding();
            if (k === "navegador" && v) {
              const negar = (msg: string) => {
                setDraft((d) => (d ? { ...d, navegador: false } : d));
                toast(msg);
              };
              if (!("Notification" in window)) return negar("Este navegador no puede mostrar avisos.");
              if (Notification.permission === "denied") return negar("El navegador no dio permiso para mostrar avisos.");
              if (Notification.permission === "default") {
                try {
                  Promise.resolve(Notification.requestPermission())
                    .then((p) => {
                      if (p !== "granted") negar("El navegador no dio permiso para mostrar avisos.");
                    })
                    .catch(() => negar("El navegador no dio permiso para mostrar avisos."));
                } catch {
                  negar("El navegador no dio permiso para mostrar avisos.");
                }
              }
            }
          }}
        />
        <span>
          <b>{t}</b>
          <small>{s}</small>
        </span>
      </label>
    );
    return (
      <PanelLateral
        abierto={abierto}
        onCerrar={onCerrar}
        clase="nt-sheet"
        etiquetaCerrar="Cerrar notificaciones"
        titulo={
          <>
            <button ref={volver} type="button" className="nt-back" aria-label="Volver a notificaciones" onClick={() => setDraft(null)}>
              <IcVolver />
            </button>
            Qué quiero ver
          </>
        }
        pie={
          <>
            <button
              type="button"
              className="btn-out"
              onClick={() => {
                setDraft(preferenciasPorDefecto(c.modo));
                toast("Volviste a lo recomendado. Guarda para aplicarlo.");
              }}
            >
              Volver a lo recomendado
            </button>
            <button
              type="button"
              className="btn-pri"
              disabled={guardando}
              onClick={async () => {
                setGuardando(true);
                const ok = await c.guardar(draft);
                setGuardando(false);
                setDraft(null);
                toast(ok ? "Preferencias guardadas" : "Preferencias guardadas en este equipo. No pudimos guardarlas en tu cuenta.");
              }}
            >
              {guardando ? "Guardando…" : "Guardar"}
            </button>
          </>
        }
      >
        <div className="nt-cfg">
          <p className="nt-intro">
            <b>Avisar</b> suma al número rojo de la campanita. <b className="m">Mostrar</b> lo deja en la lista sin avisar. <b className="o">Ocultar</b> no lo muestra.
          </p>
          {chk("propios", "Mostrar mis propios cambios", "Lo que cambias en el portal queda en «Mis cambios». Nunca suma al número.")}
          {chk("navegador", "Avisos del navegador en este equipo", "Un aviso en pantalla con lo que esté en «Avisar», aunque estés en otra pestaña.")}
          {chk("sonido", "Sonido al llegar un aviso", "Un «ding» corto con lo que esté en «Avisar».")}
          {eventosDe(c.modo).map((g) => (
            <div key={g.g}>
              <div className="nt-gt">{g.g}</div>
              {g.items.map((i) => (
                <div key={i.k} className="nt-row">
                  <span>
                    {i.t}
                    {i.s && <small>{i.s}</small>}
                  </span>
                  <span className="nt-seg" role="group" aria-label={i.t}>
                    {(["avisar", "mostrar", "ocultar"] as PrefEvento[]).map((v) => (
                      <button key={v} type="button" data-v={v} aria-pressed={draft.ev[i.k] === v} onClick={() => set({ ev: { ...draft.ev, [i.k]: v } })}>
                        {v[0].toUpperCase() + v.slice(1)}
                      </button>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </PanelLateral>
    );
  }

  // ── Lista ──
  const p = c.prefs;
  const avisos = avisosDe(c.lista, p);
  const sets: Record<Tab, Notificacion[]> = {
    todo: c.lista.filter((x) => prefDe(x, p) !== "ocultar"),
    avisos,
    mios: c.lista.filter((x) => x.evento === EV_MIO),
  };
  const sinLeer = c.noLeidas;
  const cnt: Record<Tab, number> = { todo: sets.todo.length, avisos: sinLeer, mios: sets.mios.length };
  // Lo más nuevo primero; sin fecha válida, al final.
  const orden = sets[tab].slice().sort((a, b) => (b.fecha || "").localeCompare(a.fecha || ""));
  let previo: string | null = null;

  return (
    <PanelLateral
      abierto={abierto}
      onCerrar={onCerrar}
      clase="nt-sheet"
      etiquetaCerrar="Cerrar notificaciones"
      titulo="Notificaciones"
      subtitulo={
        sinLeer ? (
          <>
            {sinLeer} {plural(sinLeer, "aviso sin leer", "avisos sin leer")}
            <button
              type="button"
              className="nt-all"
              onClick={() => {
                c.marcarTodas();
                toast("Todo marcado como leído");
              }}
            >
              Marcar todo como leído
            </button>
          </>
        ) : c.cargada ? (
          "Estás al día"
        ) : (
          "Cargando…"
        )
      }
      accionesCabecera={
        <button
          type="button"
          className="pc-ib"
          aria-label="Qué quiero ver"
          title="Qué quiero ver"
          onClick={() => {
            setDraft(JSON.parse(JSON.stringify(c.prefs)));
          }}
        >
          <IcAjustes />
        </button>
      }
      subcabecera={
        <div className="nt-tabs vs-tabs" role="tablist" aria-label="Notificaciones">
          {(
            [
              ["todo", "Todo"],
              ["avisos", "Avisos"],
              ["mios", "Mis cambios"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
              {l}
              {!(k === "mios" && !cnt[k]) && <span>{cnt[k]}</span>}
            </button>
          ))}
        </div>
      }
    >
      <div className="nt-body" role="tabpanel">
        {!c.cargada && !c.lista.length ? (
          <div className="nt-empty" role="status">
            <b>Cargando…</b>Estamos trayendo tus notificaciones.
          </div>
        ) : !orden.length ? (
          <div className="nt-empty">
            <b>{VACIO[c.modo][tab][0]}</b>
            {VACIO[c.modo][tab][1]}
          </div>
        ) : (
          orden.map((x) => {
            const f = fechaDe(x);
            const g = grupo(f);
            const cab = g !== previo ? <div className="nt-g">{g}</div> : null;
            previo = g;
            const nuevo = !x.leida && x.evento !== EV_MIO && prefDe(x, p) === "avisar";
            return (
              <div key={x.id} style={{ display: "contents" }}>
                {cab}
                <button type="button" className={"nt-it" + (nuevo ? " new" : "")} onClick={() => abrir(x)}>
                  <span className={"nt-av " + x.actor.clase} aria-hidden="true">
                    {x.actor.iniciales}
                  </span>
                  <span>
                    <span>
                      <b>{x.actor.nombre}</b> <ConNegritas html={x.html} />
                    </span>
                    {x.sub && <span className="sub">{x.sub}</span>}
                    {x.detalle && <span className="det">{x.detalle}</span>}
                    <span className="nt-meta">
                      {cuando(f)}
                      {x.origen ? ", " + x.origen : ""}
                      {x.etiqueta && <span className="nt-tag">{x.etiqueta}</span>}
                      {nuevo && <span className="nt-new">Nuevo</span>}
                    </span>
                  </span>
                </button>
              </div>
            );
          })
        )}
      </div>
    </PanelLateral>
  );
}
