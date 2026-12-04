import "server-only";
/* eslint-disable @typescript-eslint/no-explicit-any -- los datos crudos del prototipo no tienen tipos; los repos los traducen a los contratos */
import { readFileSync } from "node:fs";
import path from "node:path";
import { env } from "@/lib/env";

// Almacén del modo demo: los datos del prototipo (lib/datos/demo/prototipo.json,
// extraídos con scripts/demo/extraer-datos-prototipo.mjs) en la memoria del
// servidor. Lo que el usuario crea o edita se guarda aquí y lo ven todas las
// vistas y cuentas, hasta «Reiniciar datos demo» o hasta que el proceso se
// reinicie. Vive en globalThis para sobrevivir a la recarga en caliente.
//
// Fechas: el prototipo se generó en hora de Chile. El proceso usa esa zona para
// que «hoy», los folios y las horas sean los mismos, y todas las fechas se
// desplazan juntas si DEMO_HOY cambia el «hoy» (por defecto 25-11-2026).

const HOY_PROTOTIPO = "2026-11-25";

if (!process.env.TZ) process.env.TZ = "America/Santiago";

export type Crudo = Record<string, any>;

export interface SesionDemo {
  id: string;
  cuentaId: string;
  dispositivo: string;
  creada: Date;
  ultimoUso: Date;
  revocada: Date | null;
}

export interface TokenDemo {
  token: string;
  cuentaId: string;
  vence: Date;
  usado: Date | null;
}

export interface Almacen {
  /** Datos del prototipo, con fechas como Date (hora local). */
  d: Crudo;
  hoy: Date;
  /** Corte de los tickets (25-11 08:45 en el prototipo). */
  ahora: Date;
  sesiones: Map<string, SesionDemo>;
  tokens: Map<string, TokenDemo>;
  auditoria: { fecha: Date; cuentaId: string; accion: string; entidad: string; entidadId: string; detalle: string }[];
  /** Contraseñas fijadas en el demo (cuentaId → sí): solo marca que se cambió; nunca se guarda el texto. */
  clavesCambiadas: Set<string>;
  /** Mi perfil: foto (data URL ya recortada) y avisos por correo de cada cuenta. */
  perfiles: Map<string, { foto: string | null; avisos: Record<string, boolean> }>;
  /** Sesiones de ejemplo del prototipo (SESIONES) que cada cuenta cerró: «cuentaId:id». */
  sesionesDemoCerradas: Set<string>;
  /** «Mis cambios» de la campana por cuenta (prototipo: ntMine), lo más nuevo primero. */
  cambios: Map<string, { id: string; html: string; fecha: string; enlace: string | null }[]>;
  /** Campana: avisos leídos y preferencias guardadas, por «cuentaId:modo» (cliente y admin van por separado). */
  notifLeidas: Map<string, Set<string>>;
  notifPrefs: Map<string, unknown>;
  creado: Date;
}

function leerHoyDemo(): Date {
  const v = env("DEMO_HOY") ?? HOY_PROTOTIPO;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) throw new Error(`DEMO_HOY debe tener el formato AAAA-MM-DD; llegó «${v}».`);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function diasEntre(a: Date, b: Date): number {
  return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5);
}

/** Revive {$fecha} como Date desplazada `delta` días; {$set} como Set. */
function revivir(v: any, delta: number): any {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map((x) => revivir(x, delta));
  if (typeof v.$fecha === "string") {
    const [f, h] = v.$fecha.split("T");
    const [y, m, d] = f.split("-").map(Number);
    const [hh, mi, ss] = h.split(":").map(Number);
    return new Date(y, m - 1, d + delta, hh, mi, ss);
  }
  if (Array.isArray(v.$set)) return new Set(v.$set.map((x: any) => revivir(x, delta)));
  const r: Crudo = {};
  for (const k of Object.keys(v)) r[k] = revivir(v[k], delta);
  return r;
}

function cargar(): Almacen {
  const archivo = path.join(process.cwd(), "lib", "datos", "demo", "prototipo.json");
  const crudo = JSON.parse(readFileSync(archivo, "utf8"));
  const hoy = leerHoyDemo();
  const [y, m, d] = HOY_PROTOTIPO.split("-").map(Number);
  const delta = diasEntre(new Date(y, m - 1, d), hoy);
  const datos: Crudo = revivir(crudo.datos, delta);
  normalizar(datos);
  return {
    d: datos,
    hoy,
    ahora: datos.TK_NOW,
    sesiones: new Map(),
    tokens: new Map(),
    auditoria: [],
    clavesCambiadas: new Set(),
    perfiles: new Map(),
    sesionesDemoCerradas: new Set(),
    cambios: new Map(),
    notifLeidas: new Map(),
    notifPrefs: new Map(),
    creado: new Date(),
  };
}

/**
 * El prototipo usa dos espacios de ids de sucursal: el del portal de Puma
 * (101…127) y el del admin (s1…s451, con `ref` al primero). La capa de datos usa
 * siempre el del admin (`sa`) y el cliente (`cli`): aquí se completan los que faltan.
 */
function normalizar(d: Crudo): void {
  const puma: string = d.PUMA_ID;
  const saDe = new Map<number, string>();
  for (const s of d.SUC_ADM) if (s.ref != null) saDe.set(s.ref, s.id);
  const completar = (lista: Crudo[]) => {
    for (const x of lista) {
      if (x.cli == null) x.cli = puma;
      if (x.sa == null && x.suc != null) x.sa = saDe.get(x.suc) ?? null;
    }
  };
  completar(d.VIS_ALL);
  completar(d.TICKETS);
  completar(d.TRABAJOS);
  completar(d.COTIZ);
  completar(d.DESP);
  d.$saDe = saDe;

  // En el prototipo los problemas de cada sucursal (SUC_ADM[].prob y .res) son
  // los mismos objetos de PB_ALL (JS:5444); al extraerlos a JSON quedaron como
  // copias. Se reenlazan por id para que editar un problema se vea en el
  // dashboard, en Sucursales y en Malls (JS:5604-5605 los mueve entre prob y res).
  const pb = new Map<string, Crudo>(((d.PB_ALL ?? []) as Crudo[]).map((p) => [p.id, p]));
  const enlazar = (lista: Crudo[] | undefined) => (lista ?? []).map((p) => (p?.id != null && pb.get(p.id)) || p);
  for (const s of d.SUC_ADM as Crudo[]) {
    s.prob = enlazar(s.prob);
    s.res = enlazar(s.res);
  }

  // TP_OTROS guarda «otra fecha» como texto («Motivo: … · prefieren …», JS:7040);
  // TRABAJOS y el repo usan { fecha, motivo } (cliente.ts: pedirOtraFecha).
  for (const t of (d.TP_OTROS ?? []) as Crudo[]) {
    if (typeof t.pedido === "string") t.pedido = { fecha: "", motivo: t.pedido.replace(/^\s*Motivo:\s*/i, "").trim() };
  }
}

const clave = "__dmcAlmacenDemo";
type ConAlmacen = typeof globalThis & { [clave]?: Almacen };

/** El almacén (se crea la primera vez). */
export function almacen(): Almacen {
  const g = globalThis as ConAlmacen;
  if (!g[clave]) g[clave] = cargar();
  // Un almacén creado por una versión anterior (recarga en caliente) recibe los campos nuevos.
  g[clave].perfiles ??= new Map();
  g[clave].sesionesDemoCerradas ??= new Set();
  g[clave].cambios ??= new Map();
  g[clave].notifLeidas ??= new Map();
  g[clave].notifPrefs ??= new Map();
  return g[clave];
}

/** «Reiniciar datos demo»: vuelve a los datos del prototipo. Las sesiones abiertas siguen. */
export function reiniciarAlmacen(): void {
  const g = globalThis as ConAlmacen;
  const antes = g[clave];
  const nuevo = cargar();
  if (antes) {
    nuevo.sesiones = antes.sesiones;
    nuevo.cambios = antes.cambios;
    nuevo.notifPrefs = antes.notifPrefs;
  }
  g[clave] = nuevo;
}
