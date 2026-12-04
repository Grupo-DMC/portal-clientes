// Notificaciones (campana): catálogo de eventos de cada modo, preferencias por
// defecto y las reglas que usan el servidor y el navegador por igual (qué suma
// al número rojo, qué se lista). Sin dependencias de servidor: la campana sigue
// funcionando con esto aunque GET /notificaciones falle.
import type { Notificacion, PrefEvento, PreferenciasNotif } from "@/lib/datos/contratos/modulos";

export type ModoNotif = "cliente" | "admin";

export interface EventoNotif {
  k: string;
  t: string;
  s?: string;
  def: PrefEvento;
}
export interface GrupoEventosNotif {
  g: string;
  items: EventoNotif[];
}

/** Evento de «Mis cambios»: lo que hizo la propia cuenta. Nace leído y nunca suma al número. */
export const EV_MIO = "mio";

// Prototipo NT_EV_C, más «Trabajos y cotizaciones» (sus avisos llevan a esas pantallas).
export const EVENTOS_CLIENTE: GrupoEventosNotif[] = [
  {
    g: "Visitas",
    items: [
      { k: "completa", t: "Un técnico completa una visita", s: "Se cierra el acta con fotos y firma", def: "avisar" },
      { k: "inicia", t: "Un técnico inicia una visita", s: "Llega a tu sucursal", def: "mostrar" },
      { k: "agenda", t: "Se agenda una visita", def: "mostrar" },
      { k: "reagenda", t: "Se reagenda o cancela una visita", def: "avisar" },
      { k: "problema", t: "Se registra un problema en una visita", def: "avisar" },
    ],
  },
  {
    g: "Tickets",
    items: [
      { k: "ticket", t: "Un ticket cambia de estado", def: "avisar" },
      { k: "respuesta", t: "Grupo DMC responde un ticket", def: "avisar" },
    ],
  },
  {
    g: "Trabajos y cotizaciones",
    items: [
      { k: "trabajo", t: "DMC propone la fecha de un trabajo", s: "Espera que la confirmes", def: "avisar" },
      { k: "cotizacion", t: "DMC te envía una cotización", def: "avisar" },
    ],
  },
  {
    g: "Sucursales y garantía",
    items: [
      { k: "sucursal", t: "Cambia el estado de una sucursal", s: "Queda con observaciones o inactiva", def: "avisar" },
      { k: "garantia", t: "Una garantía está por vencer", def: "avisar" },
    ],
  },
  {
    g: "Tu cuenta",
    items: [
      { k: "usuarios", t: "Alguien de tu empresa crea o edita usuarios", def: "mostrar" },
      { k: "login", t: "Inicio de sesión en un dispositivo nuevo", def: "avisar" },
    ],
  },
];

// Prototipo NT_EV_A, más «Tickets» y «Agenda y comercial».
export const EVENTOS_ADMIN: GrupoEventosNotif[] = [
  {
    g: "Visitas y problemas",
    items: [
      { k: "problema", t: "Una visita deja un problema abierto", s: "El técnico lo registra en el acta", def: "avisar" },
      { k: "resuelto", t: "Se resuelve un problema", def: "mostrar" },
      { k: "completa", t: "Un técnico completa una visita", def: "mostrar" },
    ],
  },
  {
    g: "Tickets",
    items: [{ k: "ticket", t: "Un cliente reporta, confirma o reabre un ticket", def: "avisar" }],
  },
  {
    g: "Agenda y comercial",
    items: [
      { k: "repr", t: "Un cliente pide otra fecha para un trabajo", def: "avisar" },
      { k: "solcot", t: "Un cliente pide una cotización", def: "avisar" },
      { k: "preg", t: "Un cliente pregunta por una cotización", def: "avisar" },
      { k: "probdesp", t: "Un cliente reporta un problema con un despacho", def: "avisar" },
    ],
  },
  {
    g: "Cuentas del portal",
    items: [
      { k: "clave", t: "Alguien pide recuperar su contraseña", s: "Aparece en Contraseñas pedidas", def: "avisar" },
      { k: "inv", t: "Una invitación sigue sin aceptarse", s: "A los 3 días de enviada", def: "avisar" },
      { k: "ctacli", t: "Un cliente crea una cuenta en su empresa", def: "mostrar" },
    ],
  },
  { g: "Sucursales", items: [{ k: "sinvis", t: "Sucursales con más de 6 meses sin visita", s: "Resumen de los lunes", def: "mostrar" }] },
  { g: "Tu cuenta", items: [{ k: "login", t: "Inicio de sesión en un dispositivo nuevo", def: "avisar" }] },
];

export const eventosDe = (modo: ModoNotif) => (modo === "admin" ? EVENTOS_ADMIN : EVENTOS_CLIENTE);

const VALORES: PrefEvento[] = ["avisar", "mostrar", "ocultar"];

/** Lo recomendado (prototipo: ntDefDe). */
export function preferenciasPorDefecto(modo: ModoNotif): PreferenciasNotif {
  return { propios: true, navegador: false, sonido: false, ev: Object.fromEntries(eventosDe(modo).flatMap((g) => g.items).map((i) => [i.k, i.def])) };
}

/** Preferencias guardadas (o lo que llegue del navegador o de la API) sobre lo recomendado: lo desconocido o mal formado se ignora. */
export function normalizarPreferencias(modo: ModoNotif, v: unknown): PreferenciasNotif {
  const base = preferenciasPorDefecto(modo);
  if (!v || typeof v !== "object") return base;
  const o = v as Record<string, unknown>;
  const ev = { ...base.ev };
  if (o.ev && typeof o.ev === "object") {
    for (const [k, x] of Object.entries(o.ev as Record<string, unknown>)) if (k in ev && VALORES.includes(x as PrefEvento)) ev[k] = x as PrefEvento;
  }
  const b = (x: unknown, def: boolean) => (typeof x === "boolean" ? x : def);
  return { propios: b(o.propios, base.propios), navegador: b(o.navegador, base.navegador), sonido: b(o.sonido, base.sonido), ev };
}

/** Qué hace la campana con este aviso (prototipo: ntPref). Un evento que no está en el catálogo se lista sin avisar. */
export function prefDe(n: Pick<Notificacion, "evento">, p: PreferenciasNotif): PrefEvento {
  if (n.evento === EV_MIO) return p.propios ? "mostrar" : "ocultar";
  return p.ev[n.evento] ?? "mostrar";
}

/** Avisos (lo que está en «Avisar»), leídos o no. */
export const avisosDe = (lista: Notificacion[], p: PreferenciasNotif) => lista.filter((n) => n.evento !== EV_MIO && prefDe(n, p) === "avisar");

/** El número rojo: avisos sin leer. «Mis cambios» nunca suma. */
export const noLeidasDe = (lista: Notificacion[], p: PreferenciasNotif) => avisosDe(lista, p).filter((n) => !n.leida).length;

/** «9+» sobre 9; null si no hay nada (el número no se muestra). */
export const textoNumero = (n: number): string | null => (Number.isFinite(n) && n > 0 ? (n > 9 ? "9+" : String(Math.floor(n))) : null);

const FECHA_HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

/**
 * Un aviso tal como llega de la API, revisado campo por campo: lo que falta o
 * no tiene el tipo esperado toma un valor neutro; sin id ni texto se descarta.
 */
export function normalizarNotificacion(v: unknown, i: number): Notificacion | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const s = (x: unknown) => (typeof x === "string" ? x : "");
  const html = s(o.html);
  if (!html) return null;
  const a = (o.actor && typeof o.actor === "object" ? o.actor : {}) as Record<string, unknown>;
  const clase = a.clase === "sis" || a.clase === "yo" ? a.clase : "";
  const nombre = s(a.nombre) || (clase === "yo" ? "Tú" : "Grupo DMC");
  const fecha = s(o.fecha);
  return {
    id: s(o.id) || `sin-id-${i}`,
    evento: s(o.evento) || "otro",
    actor: { nombre, iniciales: (s(a.iniciales) || nombre.slice(0, 2)).slice(0, 3).toUpperCase(), clase },
    html,
    sub: s(o.sub),
    detalle: s(o.detalle),
    fecha: FECHA_HORA.test(fecha) ? fecha : "",
    etiqueta: s(o.etiqueta),
    origen: s(o.origen),
    leida: o.leida === true || s(o.evento) === EV_MIO,
    enlace: typeof o.enlace === "string" && o.enlace.startsWith("/") && !o.enlace.startsWith("//") ? o.enlace : null,
  };
}
