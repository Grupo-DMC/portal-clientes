"use client";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  activarCliente,
  activarMall,
  activarSucursal,
  actualizarCliente,
  actualizarMall,
  actualizarSucursal,
  crearCliente,
  crearMall,
  crearSucursal,
  desactivarCliente,
  desactivarMall,
  desactivarSucursal,
} from "@/app/actions/panel/admin";
import { useIrA } from "@/components/shell/Shell";
import { CampoTelefono, Estado, Fila, MarcaPrueba } from "@/components/ui/Campos";
import { SelectorFechas } from "@/components/ui/Fechas";
import { MenuAcciones, type AccionMenu } from "@/components/ui/Menus";
import { DialogoConfirmacion, Modal } from "@/components/ui/Modal";
import { PanelLateral } from "@/components/ui/PanelLateral";
import { Selector } from "@/components/ui/Selector";
import { useToast } from "@/components/ui/Toast";
import type { Resultado } from "@/lib/datos/contratos/comun";
import type { ClienteAdm, CuentaPortal, MallAdm, SucursalAdm } from "@/lib/datos/contratos/modulos";
import { aFecha, deTexto, dmy, DIA_MS, hace, MESES } from "@/lib/datos/reglas/fechas";
import { iniciales, plural } from "@/lib/datos/reglas/texto";

// Piezas compartidas de la vista de administración (prototipo: cliAv, edKb,
// edMenu, cliForm, sucForm, mallForm, asOpen, edDesactivar y edActivar).
// ProveedorAdmin recibe los datos que cargó la página en el servidor y abre
// los formularios y paneles desde cualquier lista, ficha o menú ⋯.

export const SIN_VISITA = 180;
export const MES3 = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export const ESTADO_SUC: Record<string, [string, string]> = { activa: ["ok", "Activa"], observaciones: ["obs", "Con observaciones"], inactiva: ["off", "Inactiva"] };

export const fmt = (n: number) => (Number.isFinite(n) ? n.toLocaleString("es-CL", { maximumFractionDigits: 1 }) : "0");

/**
 * Fecha de los datos ("AAAA-MM-DD", "AAAA-MM-DDTHH:mm[:ss]", con o sin
 * milisegundos o zona) → Date local; null si viene vacía o no es una fecha.
 * Con datos reales pueden llegar null, "" o formatos inesperados: nunca NaN.
 */
export function fechaDe(v: string | null | undefined): Date | null {
  if (!v) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(String(v));
  if (!m) return null;
  const f = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0));
  return isNaN(+f) ? null : f;
}
/** 25/11/2026, o «—» si la fecha no sirve. */
export const fechaCorta = (iso: string | null | undefined) => {
  const f = fechaDe(iso);
  return f ? dmy(f) : "—";
};
/** Días entre la fecha y hoy (NaN si alguna no sirve: las comparaciones dan false). */
export const diasDesde = (iso: string | null | undefined, hoy: string) => {
  const f = fechaDe(iso), h = fechaDe(hoy);
  if (!f || !h) return NaN;
  return Math.round((+new Date(h.getFullYear(), h.getMonth(), h.getDate()) - +new Date(f.getFullYear(), f.getMonth(), f.getDate())) / DIA_MS);
};
/** «hoy», «ayer», «hace N días»; vacío si no hay dato. */
export const haceTxt = (n: number) => (Number.isFinite(n) ? hace(Math.max(0, n)) : "");
export const cmp = (a: string | null | undefined, b: string | null | undefined) => String(a ?? "").localeCompare(String(b ?? ""), "es", { sensitivity: "base" });

/** Descarga un CSV (separado por «;», con BOM para Excel). */
export function descargarCsv(nombre: string, cab: string[], filas: (string | number)[][], toast: (m: string) => void) {
  const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = [cab.join(";"), ...filas.map((f) => f.map(q).join(";"))].join("\r\n");
  try {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast(`CSV con ${filas.length} ${plural(filas.length, "fila", "filas")}`);
  } catch {
    toast("No se pudo generar el CSV");
  }
}

// ── Avatares y pills ────────────────────────────────────────────────────────
const inicialesCli = (n: string | null | undefined) => iniciales(String(n ?? "").replace(/[^\p{L}\p{N}\s]/gu, " ")).slice(0, 2) || "#";

/** Logo del cliente o sus iniciales (prototipo: cliAv). */
export function AvatarCliente({ c, clase, tip }: { c: Pick<ClienteAdm, "nombre" | "logo">; clase?: string; tip?: boolean }) {
  return (
    <span className={"cl-av" + (c.logo ? " lg" : "") + (clase ? " " + clase : "")} title={tip ? c.nombre : undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element -- logo subido por el admin (data URL) */}
      {c.logo ? <img src={c.logo} alt="" /> : inicialesCli(c.nombre)}
    </span>
  );
}

export const PillCliente = ({ c }: { c: ClienteAdm }) => <Estado tono={c.estado === "activo" ? "ok" : "off"}>{c.estado === "activo" ? "Activo" : "Inactivo"}</Estado>;
export const PillSucursal = ({ s }: { s: SucursalAdm }) => <Estado tono={(ESTADO_SUC[s.estado] ?? ESTADO_SUC.activa)[0]}>{(ESTADO_SUC[s.estado] ?? ESTADO_SUC.activa)[1]}</Estado>;
export const PillMall = ({ m }: { m: MallAdm }) => <Estado tono={m.estado === "activo" ? "ok" : "off"}>{m.estado === "activo" ? "Activo" : "Inactivo"}</Estado>;
export { MarcaPrueba };

/** Última visita: fecha y «hace N días» (en ámbar si pasaron más de 6 meses). */
export function UltimaVisita({ iso, hoy }: { iso: string | null; hoy: string }) {
  if (!fechaDe(iso)) return <span className="ms-none">Sin visitas</span>;
  const n = diasDesde(iso, hoy);
  return (
    <>
      <span>{fechaCorta(iso)}</span>
      <small className={n > SIN_VISITA ? "ms-old" : undefined}>{haceTxt(n)}</small>
    </>
  );
}

export const ProblemasPill = ({ n }: { n: number }) => (n ? <span className="as-pb">{n} {plural(n, "abierto", "abiertos")}</span> : <span className="as-pb z">Sin problemas</span>);

export function Garantia({ s, hoy }: { s: SucursalAdm; hoy: string }) {
  const g = fechaDe(s.garantiaHasta);
  if (!g || !s.garantiaHasta) return <span className="as-gar s">Sin datos</span>;
  return s.garantiaHasta.slice(0, 10) >= hoy ? <span className="as-gar v">Hasta {MES3[g.getMonth()]} {g.getFullYear()}</span> : <span className="as-gar s">Vencida</span>;
}

// ── Datos y contexto ────────────────────────────────────────────────────────
export interface DatosAdmin {
  hoy: string;
  clientes: ClienteAdm[];
  sucursales: SucursalAdm[];
  malls: MallAdm[];
  /** Comuna → región. */
  comunas: Record<string, string>;
  regiones: string[];
}

type Tipo = "cli" | "suc" | "mall";
interface Editores {
  datos: DatosAdmin;
  cli: (id: string) => ClienteAdm | undefined;
  suc: (id: string) => SucursalAdm | undefined;
  mall: (id: string) => MallAdm | undefined;
  editarCliente: (id: string | null) => void;
  editarSucursal: (id: string | null, o?: { clienteId?: string; mallId?: string }) => void;
  editarMall: (id: string | null) => void;
  verSucursal: (id: string, lista?: string[]) => void;
  desactivar: (t: Tipo, id: string) => void;
  activar: (t: Tipo, id: string) => void;
}
const Ctx = createContext<Editores | null>(null);
export function useAdmin(): Editores {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAdmin fuera de ProveedorAdmin");
  return c;
}

/** Mensaje cuando la acción no responde (red caída, error del servidor). */
export const ERROR_ACCION = "No pudimos completar la acción. Revisa tu conexión e intenta de nuevo.";

/**
 * Ejecuta una Server Action: si falla sin errores por campo (p. ej. «todavía no
 * está conectada…») o revienta, avisa con un toast y devuelve un fallo; quien
 * llama deja el panel abierto y revierte lo que haya cambiado antes de tiempo.
 */
export function useAccion() {
  const toast = useToast();
  return async <T,>(p: Promise<Resultado<T>>): Promise<Resultado<T>> => {
    let r: Resultado<T>;
    try {
      r = await p;
    } catch {
      r = { ok: false, error: ERROR_ACCION };
    }
    if (!r || typeof r !== "object") r = { ok: false, error: ERROR_ACCION };
    if (!r.ok && !(r.campos && Object.values(r.campos).some(Boolean))) toast(r.error || ERROR_ACCION);
    return r;
  };
}

const enfocarError = (raiz: HTMLElement | null) => setTimeout(() => raiz?.querySelector<HTMLElement>(".input.err")?.focus(), 30);
const inp = (err?: string) => "input" + (err ? " err" : "");
/** Opciones de los campos «sin indicar / sí / no» de clientes y sucursales. */
const OPC_TRI = [{ valor: "", texto: "Sin indicar" }, { valor: "si", texto: "Sí" }, { valor: "no", texto: "No" }];

/**
 * `cuentas` (opcional) afina el aviso de «¿Desactivar cliente?»: solo cuentan
 * las que no están suspendidas (prototipo L8214). Sin la lista se usa el total.
 */
export function ProveedorAdmin({ datos, children, sucursalInicial, cuentas }: { datos: DatosAdmin; children: React.ReactNode; sucursalInicial?: string | null; cuentas?: CuentaPortal[] }) {
  const toast = useToast();
  const router = useRouter();
  const correr = useAccion();
  const [formCli, setFormCli] = useState<{ id: string | null } | null>(null);
  const [formSuc, setFormSuc] = useState<{ id: string | null; clienteId?: string; mallId?: string } | null>(null);
  const [formMall, setFormMall] = useState<{ id: string | null; alCrear?: (m: { id: string; nombre: string; comuna: string; region: string; direccion: string }) => void; alCancelar?: () => void } | null>(null);
  const [panel, setPanel] = useState<{ id: string; lista: string[] } | null>(sucursalInicial ? { id: sucursalInicial, lista: [sucursalInicial] } : null);
  const [conf, setConf] = useState<{ t: Tipo; id: string } | null>(null);
  const [conSuc, setConSuc] = useState(true);

  const mapas = useMemo(
    () => ({ cli: new Map(datos.clientes.map((c) => [c.id, c])), suc: new Map(datos.sucursales.map((s) => [s.id, s])), mall: new Map(datos.malls.map((m) => [m.id, m])) }),
    [datos]
  );
  const api: Editores = {
    datos,
    cli: (id) => mapas.cli.get(id),
    suc: (id) => mapas.suc.get(id),
    mall: (id) => mapas.mall.get(id),
    editarCliente: (id) => setFormCli({ id }),
    editarSucursal: (id, o) => setFormSuc({ id, ...o }),
    editarMall: (id) => setFormMall({ id }),
    verSucursal: (id, lista) => setPanel({ id, lista: lista ?? [id] }),
    desactivar: (t, id) => {
      setConSuc(true);
      setConf({ t, id });
    },
    activar: async (t, id) => {
      if (t === "cli") {
        const c = mapas.cli.get(id);
        const r = await correr(activarCliente(id));
        if (r.ok) toast(`${c?.nombre ?? "Cliente"} activo${r.datos.sucursales ? ` · ${r.datos.sucursales} ${plural(r.datos.sucursales, "sucursal reactivada", "sucursales reactivadas")}` : ""}`);
      } else if (t === "suc") {
        const r = await correr(activarSucursal(id));
        if (r.ok) toast(r.datos.aviso ?? "Sucursal activa");
      } else {
        const r = await correr(activarMall(id));
        if (r.ok) toast("Mall activo");
      }
    },
  };

  // Desactivar (prototipo: edDesactivar).
  const confirmar = async () => {
    if (!conf) return;
    const { t, id } = conf;
    if (t === "cli") {
      const c = mapas.cli.get(id);
      const r = await correr(desactivarCliente(id, conSuc));
      if (r.ok) toast(`${c?.nombre ?? "El cliente"} quedó inactivo${r.datos.sucursales ? ` junto a ${r.datos.sucursales} ${plural(r.datos.sucursales, "sucursal", "sucursales")}` : ""}`);
    } else if (t === "suc") {
      const r = await correr(desactivarSucursal(id));
      if (r.ok) toast("Sucursal desactivada");
    } else {
      const r = await correr(desactivarMall(id));
      if (r.ok) toast("Mall desactivado");
    }
  };
  const dialogo = (() => {
    if (!conf) return null;
    if (conf.t === "cli") {
      const c = mapas.cli.get(conf.id);
      if (!c) return null;
      const act = datos.sucursales.filter((s) => s.clienteId === c.id && s.estado !== "inactiva").length;
      const ctas = cuentas ? cuentas.filter((u) => u.clienteId === c.id && u.estado !== "suspendida").length : (c.cuentasActivas ?? c.cuentas);
      return {
        titulo: `¿Desactivar ${c.nombre}?`,
        ok: "Desactivar cliente",
        cuerpo: (
          <>
            <p>Deja de contarse como cliente activo y no se le pueden agendar visitas nuevas. Su historial se conserva.</p>
            {ctas > 0 && <p>{ctas === 1 ? "Su cuenta" : `Sus ${ctas} cuentas`} del portal no podrán entrar mientras esté inactivo.</p>}
            {act > 0 && (
              <label>
                <input type="checkbox" checked={conSuc} onChange={(e) => setConSuc(e.target.checked)} />
                <span>
                  <b>Desactivar también {act === 1 ? "su sucursal" : `sus ${act} sucursales`}</b>
                  <small>Si lo vuelves a activar, se reactivan solas.</small>
                </span>
              </label>
            )}
          </>
        ),
      };
    }
    if (conf.t === "suc") {
      const s = mapas.suc.get(conf.id);
      if (!s) return null;
      return {
        titulo: `¿Desactivar ${s.nombre}?`,
        ok: "Desactivar sucursal",
        cuerpo: (
          <>
            <p>La sucursal{mapas.cli.get(s.clienteId) ? ` de ${mapas.cli.get(s.clienteId)!.nombre}` : ""} deja de verse en su portal y no se le pueden agendar visitas. Su historial se conserva.</p>
            {s.problemas.length > 0 && (
              <p>
                Tiene <b>{s.problemas.length} {plural(s.problemas.length, "problema abierto", "problemas abiertos")}</b>: {plural(s.problemas.length, "sigue abierto", "siguen abiertos")} hasta que se resuelvan.
              </p>
            )}
          </>
        ),
      };
    }
    const m = mapas.mall.get(conf.id);
    if (!m) return null;
    const n = m.sucursales.length;
    return { titulo: `¿Desactivar ${m.nombre}?`, ok: "Desactivar mall", cuerpo: <p>Ya no aparecerá al crear sucursales nuevas.{n ? (n === 1 ? " Su sucursal no cambia." : ` Sus ${n} sucursales no cambian.`) : ""}</p> };
  })();

  const panelSuc = panel ? mapas.suc.get(panel.id) : undefined;

  return (
    <Ctx.Provider value={api}>
      {children}
      {panelSuc && (
        <PanelSucursal
          s={panelSuc}
          lista={panel!.lista}
          onMover={(id) => setPanel({ id, lista: panel!.lista })}
          onCerrar={() => {
            setPanel(null);
            // Si se abrió por enlace (?id=), se limpia la URL.
            if (location.search.includes("id=")) router.replace(location.pathname, { scroll: false });
          }}
        />
      )}
      {formCli && <FormCliente id={formCli.id} onCerrar={() => setFormCli(null)} />}
      {formSuc && (
        <FormSucursal
          key={formSuc.id ?? "nueva"}
          inicial={formSuc}
          onCerrar={() => setFormSuc(null)}
          onCreada={(id) => {
            setFormSuc(null);
            setPanel({ id, lista: [id] });
          }}
          onNuevoMall={(alCrear, alCancelar) => setFormMall({ id: null, alCrear, alCancelar })}
        />
      )}
      {formMall && <FormMall id={formMall.id} alCrear={formMall.alCrear} onCerrar={(creado) => { if (!creado) formMall.alCancelar?.(); setFormMall(null); }} />}
      {dialogo && (
        <DialogoConfirmacion abierto onCerrar={() => setConf(null)} onConfirmar={confirmar} titulo={dialogo.titulo} textoConfirmar={dialogo.ok}>
          {dialogo.cuerpo}
        </DialogoConfirmacion>
      )}
    </Ctx.Provider>
  );
}

// ── Menús ⋯ ─────────────────────────────────────────────────────────────────
const IE = {
  ver: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>,
  edit: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>,
  plus: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>,
  user: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="4" /><path d="M2 21a7 7 0 0 1 14 0M19 8v6M16 11h6" /></svg>,
  go: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>,
  off: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 3v9" /><path d="M6.3 6.3a8 8 0 1 0 11.4 0" /></svg>,
};

export function MenuCliente({ c, enFicha, clase }: { c: ClienteAdm; enFicha?: boolean; clase?: string }) {
  const a = useAdmin();
  const router = useRouter();
  const on = c.estado === "activo";
  const acc: (AccionMenu | false)[] = [
    !enFicha && { clave: "ver", texto: "Ver ficha", icono: IE.ver, onClick: () => router.push(`/panel/clientes/${c.id}`) },
    { clave: "edit", texto: "Editar cliente", icono: IE.edit, onClick: () => a.editarCliente(c.id) },
    on && { clave: "nsuc", texto: "Nueva sucursal", icono: IE.plus, onClick: () => a.editarSucursal(null, { clienteId: c.id }) },
    on && { clave: "ncta", texto: "Nueva cuenta del portal", icono: IE.user, onClick: () => router.push(`/panel/cuentas?nueva=${c.id}`) },
    on
      ? { clave: "off", texto: "Desactivar cliente", icono: IE.off, peligro: true, separadorAntes: true, onClick: () => a.desactivar("cli", c.id) }
      : { clave: "on", texto: "Activar cliente", icono: IE.off, separadorAntes: true, onClick: () => a.activar("cli", c.id) },
  ];
  return <MenuAcciones acciones={acc.filter(Boolean) as AccionMenu[]} etiqueta={enFicha ? "Más acciones del cliente" : `Acciones de ${c.nombre}`} clase={clase} />;
}

export function MenuSucursal({ s, enPanel, clase }: { s: SucursalAdm; enPanel?: boolean; clase?: string }) {
  const a = useAdmin();
  const router = useRouter();
  const on = s.estado !== "inactiva";
  const acc: (AccionMenu | false)[] = [
    !enPanel && { clave: "ver", texto: "Ver detalle", icono: IE.ver, onClick: () => a.verSucursal(s.id) },
    { clave: "edit", texto: "Editar sucursal", icono: IE.edit, onClick: () => a.editarSucursal(s.id) },
    { clave: "vcli", texto: "Ir al cliente", icono: IE.go, onClick: () => router.push(`/panel/clientes/${s.clienteId}`) },
    on
      ? { clave: "off", texto: "Desactivar sucursal", icono: IE.off, peligro: true, separadorAntes: true, onClick: () => a.desactivar("suc", s.id) }
      : { clave: "on", texto: "Activar sucursal", icono: IE.off, separadorAntes: true, onClick: () => a.activar("suc", s.id) },
  ];
  return <MenuAcciones acciones={acc.filter(Boolean) as AccionMenu[]} etiqueta={enPanel ? "Acciones de la sucursal" : `Acciones de ${s.nombre}`} clase={clase} />;
}

export function MenuMall({ m, enPanel, clase, onVer }: { m: MallAdm; enPanel?: boolean; clase?: string; onVer?: () => void }) {
  const a = useAdmin();
  const router = useRouter();
  const ir = useIrA();
  const on = m.estado === "activo";
  const n = m.sucursales.length;
  const acc: (AccionMenu | false)[] = [
    !enPanel && !!onVer && { clave: "ver", texto: "Ver detalle", icono: IE.ver, onClick: onVer },
    { clave: "edit", texto: "Editar mall", icono: IE.edit, onClick: () => a.editarMall(m.id) },
    n > 0 && { clave: "vsuc", texto: "Ver sus sucursales", icono: IE.go, onClick: () => router.push(`/panel/sucursales?mall=${m.id}`) },
    n > 0 && { clave: "vvis", texto: "Ver sus visitas", icono: IE.go, onClick: () => ir(`/panel/visitas?mall=${m.id}`) },
    on
      ? { clave: "off", texto: "Desactivar mall", icono: IE.off, peligro: true, separadorAntes: true, onClick: () => a.desactivar("mall", m.id) }
      : { clave: "on", texto: "Activar mall", icono: IE.off, separadorAntes: true, onClick: () => a.activar("mall", m.id) },
  ];
  return <MenuAcciones acciones={acc.filter(Boolean) as AccionMenu[]} etiqueta={enPanel ? "Acciones del mall" : `Acciones de ${m.nombre}`} clase={clase} />;
}

// ── Panel de sucursal (prototipo: asSheet) ──────────────────────────────────
function PanelSucursal({ s, lista, onMover, onCerrar }: { s: SucursalAdm; lista: string[]; onMover: (id: string) => void; onCerrar: () => void }) {
  const a = useAdmin();
  const router = useRouter();
  const ir = useIrA();
  const hoy = a.datos.hoy;
  const c = a.cli(s.clienteId);
  const i = lista.indexOf(s.id);
  const anio = hoy.slice(0, 4);
  const enSuFicha = typeof location !== "undefined" && location.pathname === `/panel/clientes/${s.clienteId}`;
  const ult = s.ultimaVisita ? diasDesde(s.ultimaVisita, hoy) : null;
  const g = fechaDe(s.garantiaHasta);
  return (
    <PanelLateral
      abierto
      onCerrar={onCerrar}
      titulo={
        <>
          {s.nombre}
          <PillSucursal s={s} />
        </>
      }
      subtitulo={[c?.nombre, c && c.marcas.length > 1 ? s.marca : "", [s.comuna, s.region && s.region !== "—" ? s.region : ""].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}
      etiquetaCerrar="Cerrar detalle"
      anterior={{ onClick: () => onMover(lista[i - 1]), deshabilitado: i <= 0, etiqueta: "Sucursal anterior" }}
      siguiente={{ onClick: () => onMover(lista[i + 1]), deshabilitado: i < 0 || i >= lista.length - 1, etiqueta: "Sucursal siguiente" }}
      accionesCabecera={<MenuSucursal s={s} enPanel clase="pc-ib ed-shkb" />}
      pie={
        <>
          <button type="button" className="btn-out" onClick={() => { onCerrar(); ir(`/panel/visitas?sucursal=${s.id}`); }}>
            Ver visitas
          </button>
          {!enSuFicha && (
            <button type="button" className="btn-pri" onClick={() => { onCerrar(); router.push(`/panel/clientes/${s.clienteId}`); }}>
              Ver cliente
            </button>
          )}
        </>
      }
    >
      <div className="vs-facts">
        <div><span>Problemas</span><b style={s.problemas.length ? { color: "var(--red)" } : undefined}>{s.problemas.length}</b></div>
        <div><span>Visitas {anio}</span><b>{s.visitasAnio}</b></div>
        <div><span>Última visita</span><b className={ult != null && ult > SIN_VISITA ? "ms-old" : undefined}>{s.ultimaVisita ? fechaCorta(s.ultimaVisita) : "—"}</b></div>
        <div><span>Garantía</span><b>{g ? `Hasta ${MES3[g.getMonth()]} ${g.getFullYear()}` : <span className="ms-dash">Sin datos</span>}</b></div>
      </div>
      <section className="vs-sec">
        <h3><i>1</i>Problemas abiertos<em>{s.problemas.length || ""}</em></h3>
        {s.problemas.length ? (
          <div className="as-plist">
            {s.problemas
              .slice()
              .sort((x, y) => (x.fecha ?? "").localeCompare(y.fecha ?? ""))
              .map((p, k) => {
                const dd = diasDesde(p.fecha, hoy);
                return (
                  <div key={k} className="as-pi">
                    <div className="as-pi-h"><b>{p.tipo || "Problema"}</b><span className="pb-st open">{dd > 30 ? dd + " días" : "Abierto"}</span></div>
                    <small>{[p.folio, fechaDe(p.fecha) ? fechaCorta(p.fecha) : "", haceTxt(dd)].filter(Boolean).join(" · ")}</small>
                    {p.nota && <q>{p.nota}</q>}
                  </div>
                );
              })}
          </div>
        ) : (
          <span className="vs-none">No tiene problemas abiertos.</span>
        )}
      </section>
      <section className="vs-sec">
        <h3><i>2</i>Datos de la sucursal</h3>
        <dl className="ms-dl">
          <div><dt>Cliente</dt><dd>{c?.nombre ?? "—"}</dd></div>
          <div><dt>Marca</dt><dd>{s.marca || "—"}</dd></div>
          <div><dt>Ubicación</dt><dd>{s.mall ?? "A la calle"}</dd></div>
          <div><dt>Código</dt><dd>{s.codigo ? <span className="ms-code">{s.codigo}</span> : <span className="ms-dash">Sin código</span>}</dd></div>
          <div><dt>Comuna</dt><dd>{s.comuna || "—"}</dd></div>
          <div><dt>Región</dt><dd>{s.region || "—"}</dd></div>
          {s.direccion && <div><dt>Dirección</dt><dd>{s.direccion}</dd></div>}
          {s.telefono && <div><dt>Teléfono</dt><dd>+56 {s.telefono}</dd></div>}
          {fechaDe(s.instalacion) && <div><dt>Instalación</dt><dd>{fechaCorta(s.instalacion)}</dd></div>}
          {s.remota != null && <div><dt>Remota</dt><dd>{s.remota ? "Sí" : "No"}</dd></div>}
        </dl>
        {s.notas && <p className="ed-note"><b>Notas.</b> {s.notas}</p>}
      </section>
    </PanelLateral>
  );
}

// ── Formulario de cliente (prototipo: cliForm) ──────────────────────────────
const triVal = (v: boolean | null) => (v === true ? "si" : v === false ? "no" : "");
const triLeer = (v: string) => (v === "si" ? true : v === "no" ? false : null);

/** Lee un logo (PNG, JPG, WEBP o SVG de hasta 2 MB) y lo deja en 256 px sin recortar, con transparencia. */
export function leerLogo(f: File, ok: (url: string) => void, mal: (m: string) => void) {
  if (!["image/png", "image/jpeg", "image/webp", "image/svg+xml"].includes(f.type)) return mal("Usa una imagen PNG, JPG, WEBP o SVG.");
  if (f.size > 2 * 1024 * 1024) return mal("El logo pesa más de 2 MB.");
  const rd = new FileReader();
  rd.onload = () => {
    if (f.type === "image/svg+xml") return ok(String(rd.result));
    const img = new Image();
    img.onload = () => {
      const S = 256, k = Math.min(S / img.naturalWidth, S / img.naturalHeight, 1), w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
      const cv = document.createElement("canvas");
      cv.width = S;
      cv.height = S;
      cv.getContext("2d")!.drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
      ok(cv.toDataURL("image/png"));
    };
    img.onerror = () => mal("No pudimos leer la imagen.");
    img.src = String(rd.result);
  };
  rd.readAsDataURL(f);
}

function FormCliente({ id, onCerrar }: { id: string | null; onCerrar: () => void }) {
  const a = useAdmin();
  const toast = useToast();
  const router = useRouter();
  const correr = useAccion();
  const c = id ? a.cli(id) : undefined;
  const raiz = useRef<HTMLDivElement>(null);
  const [f, setF] = useState(() => ({
    razon: c?.razonSocial ?? "",
    rut: c?.rut ?? "",
    nombre: c?.nombre ?? "",
    marcas: c && !(c.marcas.length === 1 && c.marcas[0] === c.nombre) ? c.marcas.join(", ") : "",
    plan: triVal(c?.planCalibracion ?? null),
    gar: c?.garantiaMeses != null ? String(c.garantiaMeses) : "",
    estado: c?.estado ?? "activo",
    notas: c?.notas ?? "",
  }));
  const [logo, setLogo] = useState<string | null>(c?.logo ?? null);
  const [err, setErr] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    setErr((e) => ({ ...e, [k === "razon" ? "razonSocial" : k === "gar" ? "garantiaMeses" : k]: "" }));
  };
  const guardar = async () => {
    const datos = {
      razonSocial: f.razon,
      rut: f.rut,
      nombre: f.nombre,
      marcas: f.marcas.split(",").map((x) => x.trim()).filter(Boolean),
      planCalibracion: triLeer(f.plan),
      garantiaMeses: f.gar.trim() ? (/^\d+$/.test(f.gar.trim()) ? Number(f.gar) : -1) : null,
      estado: f.estado as "activo" | "inactivo",
      notas: f.notas,
      // El logo viaja solo si cambió (undefined = no se toca): no se reenvía una imagen que ya está guardada.
      ...(logo !== (c?.logo ?? null) ? { logo } : {}),
    };
    setEnviando(true);
    const r = id ? await correr(actualizarCliente(id, datos)) : await correr(crearCliente(datos));
    setEnviando(false);
    if (!r.ok) {
      setErr(r.campos ?? {});
      enfocarError(raiz.current);
      return;
    }
    onCerrar();
    if (id) toast("Cliente guardado");
    else {
      toast(`Cliente ${f.nombre.trim()} creado`);
      router.push(`/panel/clientes/${(r.datos as { id: string }).id}`);
    }
  };
  const O = <span className="pf-opt">opcional</span>;
  return (
    <PanelLateral
      abierto
      onCerrar={onCerrar}
      clase="ed-sheet"
      titulo={id ? "Editar cliente" : "Nuevo cliente"}
      subtitulo={id && c ? `${c.nombre} · RUT ${c.rut}` : "El RUT no se puede repetir."}
      pie={
        <>
          <button type="button" className="btn-out" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="btn-pri" onClick={guardar} disabled={enviando}>{id ? "Guardar cambios" : "Crear cliente"}</button>
        </>
      }
    >
      <div ref={raiz} onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).matches("input")) { e.preventDefault(); guardar(); } }}>
        <section className="vs-sec">
          <h3><i>1</i>Empresa</h3>
          <div className="ed-form">
            <div className="pf-photo ed-logo">
              <span className={"cl-av cd-av" + (logo ? " lg" : "")}>
                {/* eslint-disable-next-line @next/next/no-img-element -- logo elegido (data URL) */}
                {logo ? <img src={logo} alt="Logo" /> : f.nombre.trim() ? inicialesCli(f.nombre) : <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="9" cy="9" r="2" /><path d="m21 15-5-5L5 21" /></svg>}
              </span>
              <div>
                <div className="pf-pbtns">
                  <label className="btn-out sm">
                    {logo ? "Cambiar logo" : "Subir logo"}
                    <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ""; setErr((y) => ({ ...y, logo: "" })); if (x) leerLogo(x, setLogo, (m) => setErr((y) => ({ ...y, logo: m }))); }} />
                  </label>
                  {logo && <button type="button" className="pf-link" onClick={() => setLogo(null)}>Quitar logo</button>}
                </div>
                <p className="pf-hint">Logo {O}. PNG, JPG, WEBP o SVG de hasta 2 MB. Se ve en las listas y en el portal del cliente.</p>
                <p className="msg" role={err.logo ? "alert" : undefined}>{err.logo ?? ""}</p>
              </div>
            </div>
            <Fila etiqueta="Razón social" htmlFor="edCRaz" error={err.razonSocial}>
              <input className={inp(err.razonSocial)} id="edCRaz" value={f.razon} onChange={(e) => set("razon")(e.target.value)} maxLength={120} autoComplete="off" />
            </Fila>
            <div className="g2">
              <Fila etiqueta="RUT" htmlFor="edCRut" error={err.rut}>
                <input className={inp(err.rut)} id="edCRut" value={f.rut} onChange={(e) => set("rut")(e.target.value)} maxLength={12} placeholder="76.123.456-7" autoComplete="off" spellCheck={false} />
              </Fila>
              <Fila etiqueta="Nombre fantasía" htmlFor="edCNom" error={err.nombre}>
                <input className={inp(err.nombre)} id="edCNom" value={f.nombre} onChange={(e) => set("nombre")(e.target.value)} maxLength={60} autoComplete="off" />
              </Fila>
            </div>
            <Fila etiqueta={<>Marcas {O}</>} htmlFor="edCMar" error={err.marcas} ayuda="Si lo dejas vacío, se usa el nombre fantasía como única marca.">
              <input className={inp(err.marcas)} id="edCMar" value={f.marcas} onChange={(e) => set("marcas")(e.target.value)} maxLength={200} placeholder="Separadas por coma, por ejemplo: Bata, Power" autoComplete="off" />
            </Fila>
          </div>
        </section>
        <section className="vs-sec">
          <h3><i>2</i>Planes</h3>
          <div className="g2">
            <Fila etiqueta={<>En plan de calibración {O}</>} htmlFor="edCPlan" ayuda="Si está en plan, todas sus sucursales lo están. Si no, cada sucursal puede estarlo por su cuenta.">
              <Selector className="input" id="edCPlan" etiqueta="En plan de calibración" valor={f.plan} onCambio={set("plan")} opciones={OPC_TRI} />
            </Fila>
            <Fila etiqueta={<>Garantía, en meses {O}</>} htmlFor="edCGar" error={err.garantiaMeses} ayuda="Cubre todos sus locales desde la instalación de cada uno. Un local con garantía propia manda sobre esta.">
              <input className={inp(err.garantiaMeses)} id="edCGar" type="number" inputMode="numeric" min={1} max={120} value={f.gar} onChange={(e) => set("gar")(e.target.value)} placeholder="12" />
            </Fila>
          </div>
        </section>
        <section className="vs-sec">
          <h3><i>3</i>Estado y notas</h3>
          <div className="ed-form">
            <div>
              <div className="pc-seg ed-seg" role="group" aria-label="Estado">
                {(["activo", "inactivo"] as const).map((v) => (
                  <button key={v} type="button" aria-pressed={f.estado === v} onClick={() => set("estado")(v)}>{v === "activo" ? "Activo" : "Inactivo"}</button>
                ))}
              </div>
              {id && c?.estado === "activo" && c.sucursales > 0 && <p className="ed-hint" style={{ marginTop: 6 }}>Marcarlo inactivo no cambia sus sucursales. Para desactivarlas también, usa «Desactivar cliente» en el menú ⋯.</p>}
            </div>
            <Fila etiqueta="Notas" htmlFor="edCNot">
              <textarea className="input" id="edCNot" maxLength={1000} placeholder="Lo que conviene saber de este cliente" value={f.notas} onChange={(e) => set("notas")(e.target.value)} />
            </Fila>
          </div>
        </section>
      </div>
    </PanelLateral>
  );
}

// ── Formulario de sucursal (prototipo: sucForm) ─────────────────────────────
type MallNuevo = { id: string; nombre: string; comuna: string; region: string; direccion: string };

function FormSucursal({ inicial, onCerrar, onCreada, onNuevoMall }: { inicial: { id: string | null; clienteId?: string; mallId?: string }; onCerrar: () => void; onCreada: (id: string) => void; onNuevoMall: (alCrear: (m: MallNuevo) => void, alCancelar: () => void) => void }) {
  const a = useAdmin();
  const toast = useToast();
  const correr = useAccion();
  const id = inicial.id;
  const s = id ? a.suc(id) : undefined;
  const raiz = useRef<HTMLDivElement>(null);
  const [f, setF] = useState(() => ({
    cli: s?.clienteId ?? inicial.clienteId ?? "",
    marca: s?.marca ?? "",
    mall: s?.mallId ?? inicial.mallId ?? "",
    nombre: s?.nombre ?? "",
    dir: s?.direccion ?? "",
    comuna: s?.comuna ?? "",
    region: s?.region && s.region !== "—" ? s.region : "Metropolitana",
    codigo: s?.codigo ?? "",
    tel: s?.telefono ?? "",
    inst: fechaDe(s?.instalacion) ? s!.instalacion!.slice(0, 10) : "",
    remota: triVal(s?.remota ?? null),
    gar: s?.garantiaMeses != null ? String(s.garantiaMeses) : "",
    plan: triVal(s?.planPropio ?? null),
    estado: s?.estado ?? "activa",
    notas: s?.notas ?? "",
  }));
  const [mallsExtra, setMallsExtra] = useState<MallNuevo[]>([]);
  const [err, setErr] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);
  const mallPrev = useRef(f.mall);
  const c = a.cli(f.cli);
  const hoy = a.datos.hoy;
  const clis = a.datos.clientes.filter((x) => x.estado === "activo" || x.id === f.cli).sort((x, y) => cmp(x.nombre, y.nombre));
  const malls = [...a.datos.malls.filter((m) => m.estado === "activo" || m.id === f.mall), ...mallsExtra.filter((m) => !a.mall(m.id))].sort((x, y) => cmp(x.nombre, y.nombre));
  const mallDe = (mid: string): MallNuevo | undefined => {
    const m = a.mall(mid);
    return m ? { id: m.id, nombre: m.nombre, comuna: m.comuna, region: m.region, direccion: m.direccion ?? "" } : mallsExtra.find((x) => x.id === mid);
  };
  const m = f.mall ? mallDe(f.mall) : undefined;
  const set = (k: keyof typeof f) => (v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    const campo = ({ cli: "clienteId", mall: "mallId", dir: "direccion", tel: "telefono", inst: "instalacion", gar: "garantiaMeses" } as Record<string, string>)[k] ?? k;
    setErr((e) => ({ ...e, [campo]: "" }));
  };
  const elegirMall = (v: string) => {
    if (v === "__new") {
      onNuevoMall(
        (nm) => {
          setMallsExtra((x) => [...x, nm]);
          aplicarMall(nm);
        },
        () => setF((x) => ({ ...x, mall: mallPrev.current }))
      );
      return;
    }
    const nm = v ? mallDe(v) : undefined;
    if (nm) aplicarMall(nm);
    else {
      setF((x) => ({ ...x, mall: "" }));
      mallPrev.current = "";
    }
  };
  // Al elegir un mall toma su dirección, comuna y región; el nombre, si estaba vacío o era el del mall anterior.
  const aplicarMall = (nm: MallNuevo) => {
    const antes = mallPrev.current ? mallDe(mallPrev.current) : undefined;
    setF((x) => ({ ...x, mall: nm.id, dir: nm.direccion, comuna: nm.comuna, region: nm.region, nombre: !x.nombre.trim() || (antes && x.nombre.trim() === antes.nombre) ? nm.nombre : x.nombre }));
    mallPrev.current = nm.id;
  };
  const guardar = async () => {
    const datos = {
      clienteId: f.cli,
      marca: f.marca || c?.marcas[0] || "",
      mallId: f.mall || null,
      nombre: f.nombre,
      direccion: f.dir,
      comuna: f.comuna,
      region: f.region,
      codigo: f.codigo,
      telefono: f.tel,
      instalacion: f.inst || null,
      remota: triLeer(f.remota),
      garantiaMeses: f.gar.trim() ? (/^\d+$/.test(f.gar.trim()) ? Number(f.gar) : -1) : null,
      planPropio: triLeer(f.plan),
      estado: f.estado as "activa" | "observaciones" | "inactiva",
      notas: f.notas,
    };
    setEnviando(true);
    const r = id ? await correr(actualizarSucursal(id, datos)) : await correr(crearSucursal(datos));
    setEnviando(false);
    if (!r.ok) {
      setErr(r.campos ?? {});
      enfocarError(raiz.current);
      return;
    }
    if (id) {
      toast("Sucursal guardada");
      onCerrar();
    } else {
      toast(`Sucursal ${f.nombre.trim()} creada`);
      onCreada((r.datos as { id: string }).id);
    }
  };
  const enPlan = c?.planCalibracion === true;
  const O = <span className="pf-opt">opcional</span>;
  const comunas = useMemo(() => Object.keys(a.datos.comunas).sort(cmp), [a.datos.comunas]);
  useEffect(() => {
    // La marca por defecto es la primera del cliente elegido.
    if (c && !c.marcas.includes(f.marca)) setF((x) => ({ ...x, marca: c.marcas[0] ?? "" }));
  }, [c, f.marca]);
  return (
    <PanelLateral
      abierto
      onCerrar={onCerrar}
      clase="ed-sheet"
      titulo={id ? "Editar sucursal" : "Nueva sucursal"}
      subtitulo={id && s ? `${s.nombre} · ${a.cli(s.clienteId)?.nombre ?? ""}` : "Siempre pertenece a un cliente. Si eliges un mall, toma su dirección, comuna y región."}
      pie={
        <>
          <button type="button" className="btn-out" onClick={onCerrar}>Cancelar</button>
          <button type="button" className="btn-pri" onClick={guardar} disabled={enviando}>{id ? "Guardar cambios" : "Crear sucursal"}</button>
        </>
      }
    >
      <div ref={raiz} onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).matches("input")) { e.preventDefault(); guardar(); } }}>
        <section className="vs-sec">
          <h3><i>1</i>Cliente y marca</h3>
          <div className="g2">
            <Fila etiqueta="Cliente" htmlFor="edSCli" error={err.clienteId} ayuda={c ? (id ? "Para pasarla a otro cliente, desactívala y crea una nueva." : c.sucursales ? `Ya tiene ${c.sucursales} ${plural(c.sucursales, "sucursal", "sucursales")}.` : "Será su primera sucursal.") : undefined}>
              <Selector className={inp(err.clienteId)} id="edSCli" etiqueta="Cliente" invalido={!!err.clienteId} valor={f.cli} disabled={!!id} onCambio={set("cli")} placeholder="Elige el cliente" opciones={[{ valor: "", texto: "Elige el cliente" }, ...clis.map((x) => ({ valor: x.id, texto: x.nombre }))]} />
            </Fila>
            <Fila etiqueta="Marca" htmlFor="edSMar">
              <Selector className="input" id="edSMar" etiqueta="Marca" valor={f.marca} disabled={!c || c.marcas.length < 2} onCambio={set("marca")} placeholder="Elige la marca" opciones={c ? c.marcas.map((x) => ({ valor: x, texto: x })) : [{ valor: "", texto: "Elige primero el cliente" }]} />
            </Fila>
          </div>
        </section>
        <section className="vs-sec">
          <h3><i>2</i>Ubicación</h3>
          <div className="ed-form">
            <div className="g2">
              <Fila etiqueta={<>Mall {O}</>} htmlFor="edSMall" error={err.mallId}>
                <Selector
                  className={inp(err.mallId)}
                  id="edSMall"
                  etiqueta="Mall"
                  invalido={!!err.mallId}
                  valor={f.mall}
                  onCambio={elegirMall}
                  opciones={[
                    { valor: "", texto: "Sin mall (a la calle)" },
                    ...malls.map((x) => ({ valor: x.id, texto: x.nombre + ("estado" in x && x.estado !== "activo" ? " (inactivo)" : "") })),
                    { valor: "__new", texto: "+ Agregar un mall nuevo…" },
                  ]}
                />
              </Fila>
              <Fila etiqueta="Nombre de la sucursal" htmlFor="edSNom" error={err.nombre}>
                <input className={inp(err.nombre)} id="edSNom" value={f.nombre} onChange={(e) => set("nombre")(e.target.value)} maxLength={80} autoComplete="off" />
              </Fila>
            </div>
            <Fila etiqueta="Dirección" htmlFor="edSDir" error={err.direccion} ayuda={m ? "Se toman del mall. Para cambiarlas, edita el mall." : undefined}>
              <input className={inp(err.direccion)} id="edSDir" value={f.dir} disabled={!!m} onChange={(e) => set("dir")(e.target.value)} maxLength={120} placeholder="Calle y número" autoComplete="off" />
            </Fila>
            <div className="g2">
              <Fila etiqueta="Comuna" htmlFor="edSCom" error={err.comuna}>
                <input
                  className={inp(err.comuna)}
                  id="edSCom"
                  value={f.comuna}
                  disabled={!!m}
                  list="edComunas"
                  maxLength={40}
                  autoComplete="off"
                  onChange={(e) => {
                    set("comuna")(e.target.value);
                    const r = a.datos.comunas[e.target.value];
                    if (r) set("region")(r);
                  }}
                />
                <datalist id="edComunas">{comunas.map((k) => <option key={k} value={k} />)}</datalist>
              </Fila>
              <Fila etiqueta="Región" htmlFor="edSReg" error={err.region}>
                <Selector className={inp(err.region)} id="edSReg" etiqueta="Región" invalido={!!err.region} valor={f.region} disabled={!!m} onCambio={set("region")} placeholder="Elige la región" opciones={a.datos.regiones.map((r) => ({ valor: r, texto: r }))} />
              </Fila>
            </div>
            <div className="g2">
              <Fila etiqueta={<>Código interno {O}</>} htmlFor="edSCod">
                <input className="input" id="edSCod" value={f.codigo} onChange={(e) => set("codigo")(e.target.value)} maxLength={20} placeholder="MS-118" autoComplete="off" />
              </Fila>
              <Fila etiqueta={<>Teléfono {O}</>} htmlFor="edSTel" error={err.telefono}>
                <CampoTelefono id="edSTel" valor={f.tel} onCambio={set("tel")} error={err.telefono} />
              </Fila>
            </div>
          </div>
        </section>
        <section className="vs-sec">
          <h3><i>3</i>Instalación y planes</h3>
          <div className="ed-form">
            <div className="g2">
              <div className="fr">
                <label id="edSInstL">Fecha de instalación {O}</label>
                <SelectorFechas
                  modo="dia"
                  a={fechaDe(f.inst)}
                  b={null}
                  max={deTexto(hoy)}
                  min={new Date(Number(hoy.slice(0, 4)) - 15, 0, 1)}
                  placeholder="Elegir fecha"
                  etiqueta={fechaDe(f.inst) ? `Fecha de instalación: ${fechaCorta(f.inst)}` : "Fecha de instalación: elegir fecha"}
                  onAplicar={(x) => set("inst")(x ? aFecha(x) : "")}
                />
                <p className="msg" role={err.instalacion ? "alert" : undefined}>{err.instalacion ?? ""}</p>
              </div>
              <Fila etiqueta={<>Es remota {O}</>} htmlFor="edSRem">
                <Selector className="input" id="edSRem" etiqueta="Es remota" valor={f.remota} onCambio={set("remota")} opciones={OPC_TRI} />
              </Fila>
            </div>
            <div className="g2">
              <Fila etiqueta={<>Garantía propia, en meses {O}</>} htmlFor="edSGar" error={err.garantiaMeses} ayuda={`Cuenta desde la instalación. Vacía: rige la garantía del cliente${c?.garantiaMeses ? ` (${c.garantiaMeses} meses).` : "."}`}>
                <input className={inp(err.garantiaMeses)} id="edSGar" type="number" inputMode="numeric" min={1} max={120} value={f.gar} onChange={(e) => set("gar")(e.target.value)} placeholder="12" />
              </Fila>
              <Fila etiqueta="En plan de calibración" htmlFor="edSPlan" ayuda={enPlan ? "Todas las tiendas de un cliente en plan lo están. Se cambia en el cliente." : c ? "El cliente no está en plan: esta tienda puede estarlo por su cuenta." : undefined}>
                <Selector className="input" id="edSPlan" etiqueta="En plan de calibración" valor={enPlan ? "si" : f.plan} disabled={enPlan || !c} onCambio={set("plan")} opciones={enPlan ? [{ valor: "si", texto: "Sí, por el plan de su cliente" }] : OPC_TRI} />
              </Fila>
            </div>
          </div>
        </section>
        <section className="vs-sec">
          <h3><i>4</i>Estado y notas</h3>
          <div className="ed-form">
            <div className="pc-seg ed-seg" role="group" aria-label="Estado">
              {(["activa", "observaciones", "inactiva"] as const).map((v) => (
                <button key={v} type="button" aria-pressed={f.estado === v} onClick={() => set("estado")(v)}>{ESTADO_SUC[v][1]}</button>
              ))}
            </div>
            <Fila etiqueta="Notas" htmlFor="edSNot">
              <textarea className="input" id="edSNot" maxLength={1000} placeholder="Lo que conviene saber de esta tienda" value={f.notas} onChange={(e) => set("notas")(e.target.value)} />
            </Fila>
          </div>
        </section>
      </div>
    </PanelLateral>
  );
}

// ── Formulario de mall (modal; prototipo: mallForm) ─────────────────────────
function FormMall({ id, alCrear, onCerrar }: { id: string | null; alCrear?: (m: MallNuevo) => void; onCerrar: (creado: boolean) => void }) {
  const a = useAdmin();
  const toast = useToast();
  const router = useRouter();
  const correr = useAccion();
  const m = id ? a.mall(id) : undefined;
  const raiz = useRef<HTMLDivElement>(null);
  const [f, setF] = useState({ nombre: m?.nombre ?? "", dir: m?.direccion ?? "", comuna: m?.comuna ?? "", region: m && m.region !== "—" ? m.region : "Metropolitana", estado: m?.estado ?? "activo" });
  const [err, setErr] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);
  const comunas = useMemo(() => Object.keys(a.datos.comunas).sort(cmp), [a.datos.comunas]);
  const n = m?.sucursales.length ?? 0;
  const guardar = async () => {
    const datos = { nombre: f.nombre, direccion: f.dir, comuna: f.comuna, region: f.region, estado: (alCrear ? "activo" : f.estado) as "activo" | "inactivo" };
    setEnviando(true);
    const r = id ? await correr(actualizarMall(id, datos)) : await correr(crearMall(datos));
    setEnviando(false);
    if (!r.ok) {
      setErr(r.campos ?? {});
      enfocarError(raiz.current);
      return;
    }
    toast(id ? "Mall guardado" : `Mall ${f.nombre.trim()} creado`);
    onCerrar(true);
    if (!id) {
      const nid = (r.datos as { id: string }).id;
      if (alCrear) alCrear({ id: nid, nombre: f.nombre.trim(), comuna: f.comuna.trim(), region: f.region, direccion: f.dir.trim() });
      else router.push(`/panel/malls?id=${nid}`, { scroll: false });
    }
  };
  return (
    <Modal
      abierto
      onCerrar={() => onCerrar(false)}
      titulo={id ? "Editar mall" : "Nuevo mall"}
      subtitulo={id ? `${n} ${plural(n, "sucursal", "sucursales")} en este mall` : "Sus tiendas se agregan después, desde la ficha o la fila del mall."}
      pie={
        <>
          <button type="button" className="btn-out" onClick={() => onCerrar(false)}>Cancelar</button>
          <button type="button" className="btn-pri" onClick={guardar} disabled={enviando}>{id ? "Guardar cambios" : "Crear mall"}</button>
        </>
      }
    >
      <div ref={raiz} className="ed-form" onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).matches("input")) { e.preventDefault(); guardar(); } }}>
        <Fila etiqueta="Nombre del mall" htmlFor="edMNom" error={err.nombre}>
          <input className={inp(err.nombre)} id="edMNom" value={f.nombre} onChange={(e) => { setF({ ...f, nombre: e.target.value }); setErr({ ...err, nombre: "" }); }} maxLength={80} placeholder="Mall Plaza Vespucio" autoComplete="off" />
        </Fila>
        <Fila etiqueta={<>Dirección <span className="pf-opt">opcional</span></>} htmlFor="edMDir">
          <input className="input" id="edMDir" value={f.dir} onChange={(e) => setF({ ...f, dir: e.target.value })} maxLength={120} placeholder="Av. Vicuña Mackenna 7110" autoComplete="off" />
        </Fila>
        <div className="g2">
          <Fila etiqueta="Comuna" htmlFor="edMCom" error={err.comuna}>
            <input className={inp(err.comuna)} id="edMCom" value={f.comuna} list="edComunasM" maxLength={40} placeholder="La Florida" autoComplete="off" onChange={(e) => { const r = a.datos.comunas[e.target.value]; setF({ ...f, comuna: e.target.value, ...(r ? { region: r } : {}) }); setErr({ ...err, comuna: "" }); }} />
            <datalist id="edComunasM">{comunas.map((k) => <option key={k} value={k} />)}</datalist>
          </Fila>
          <Fila etiqueta="Región" htmlFor="edMReg" error={err.region}>
            <Selector className={inp(err.region)} id="edMReg" etiqueta="Región" invalido={!!err.region} valor={f.region} onCambio={(v) => setF({ ...f, region: v })} placeholder="Elige la región" opciones={a.datos.regiones.map((r) => ({ valor: r, texto: r }))} />
          </Fila>
        </div>
        {!alCrear && (
          <div className="pc-seg ed-seg" role="group" aria-label="Estado">
            {(["activo", "inactivo"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={f.estado === v} onClick={() => setF({ ...f, estado: v })}>{v === "activo" ? "Activo" : "Inactivo"}</button>
            ))}
          </div>
        )}
        {id && n > 0 && <p className="ed-hint">Si cambias la dirección o la comuna, se {n === 1 ? "actualiza también su sucursal" : `actualizan también sus ${n} sucursales`}.</p>}
      </div>
    </Modal>
  );
}

/** Etiquetas de los 12 meses («Ene»…) para los gráficos. */
export { MESES };
