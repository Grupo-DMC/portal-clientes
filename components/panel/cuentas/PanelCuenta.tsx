"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { actualizarCuentaAdm, claveTemporalAdm, crearCuentaAdm, eliminarCuentaAdm, enviarEnlaceAdm, reactivarCuentaAdm, suspenderCuentaAdm } from "@/app/actions/panel/admin";
import { BotonConfirmar } from "@/components/ui/BotonConfirmar";
import { CampoTelefono, ClaveUnaVez, Estado, Fila } from "@/components/ui/Campos";
import { PanelLateral } from "@/components/ui/PanelLateral";
import { useToast } from "@/components/ui/Toast";
import type { CuentaPortal, RolPortal, SolicitudClaveAdm } from "@/lib/datos/contratos/modulos";
import { hhmm } from "@/lib/datos/reglas/fechas";
import { iniciales, plural } from "@/lib/datos/reglas/texto";
import { cmp, diasDesde, fechaCorta, fechaDe, haceTxt, useAccion, useAdmin } from "../comun";

// Panel de una cuenta del portal (prototipo: cuSheet, cuBody y cuFormHTML):
// vista por bloques, cada uno editable por separado (qué puede hacer, qué
// sucursales ve, datos de contacto, contraseña e historial), o el formulario
// de cuenta nueva. La contraseña temporal se muestra una sola vez.

export const PERMS: { g: string; items: [string, string][] }[] = [
  { g: "Información", items: [["dash", "Ver el dashboard"], ["suc", "Ver sus sucursales"], ["vis", "Ver visitas y actas"], ["pdf", "Descargar actas en PDF"]] },
  { g: "Acciones", items: [["tk", "Crear y seguir tickets"], ["cot", "Ver cotizaciones y despachos"], ["cred", "Ver credenciales de locales"]] },
  { g: "Administración de su empresa", items: [["usr", "Crear y editar cuentas de su empresa"], ["rol", "Asignar roles a esas cuentas"]] },
];
const TODOS = PERMS.flatMap((g) => g.items);
export const CU_EST: Record<string, [string, string]> = { activa: ["ok", "Activa"], invitada: ["inv", "Invitación pendiente"], suspendida: ["sus", "Suspendida"] };
/** Tono y texto del estado de una cuenta (un estado desconocido no rompe la fila). */
export const estadoCuenta = (e: string | null | undefined): [string, string] => CU_EST[e ?? ""] ?? ["off", e ? e[0].toUpperCase() + e.slice(1) : "Sin estado"];

/** Alcance de la cuenta, siempre bien formado (con datos reales puede llegar incompleto). */
export const alcanceDe = (u: CuentaPortal): Alc => {
  const a = u.alcance as Partial<Alc> | null | undefined;
  const t = a?.t === "regiones" || a?.t === "sucursales" ? a.t : "todo";
  return { t, v: Array.isArray(a?.v) ? a.v.filter((x): x is string => typeof x === "string") : [] };
};
export const alcanceTexto = (u: CuentaPortal) => {
  const a = alcanceDe(u);
  return a.t === "todo" ? "Todo el cliente" : a.t === "regiones" ? (a.v.length === 1 ? "Región " + a.v[0] : `${a.v.length} regiones`) : `${a.v.length} ${plural(a.v.length, "sucursal", "sucursales")}`;
};
export const cuando = (iso: string | null, hoy: string) => {
  if (!iso) return "Nunca";
  const n = diasDesde(iso, hoy);
  if (!Number.isFinite(n)) return "—";
  const h = haceTxt(n);
  return n <= 0 ? "Hoy" : h[0].toUpperCase() + h.slice(1);
};

/** Rol de una cuenta. Un rol propio de su cliente (no está en la lista de roles base) muestra el nombre y los permisos que traiga la cuenta, o «Rol propio». */
export function infoRol(u: CuentaPortal, roles: RolPortal[]): { nombre: string; descripcion: string; permisos: string[]; conocido: boolean } {
  const r = roles.find((x) => x.id === u.rolId);
  if (r) return { nombre: r.nombre, descripcion: r.descripcion ?? "", permisos: r.permisos ?? [], conocido: true };
  // Campos opcionales que puede traer la cuenta cuando su rol no está en la lista (contrato: aún no declarados).
  const x = u as CuentaPortal & { rolNombre?: unknown; permisos?: unknown };
  return {
    nombre: typeof x.rolNombre === "string" && x.rolNombre.trim() ? x.rolNombre : u.rolId ? "Rol propio" : "Sin rol",
    descripcion: u.rolId ? "Rol creado por el cliente para su empresa." : "",
    permisos: Array.isArray(x.permisos) ? x.permisos.filter((k): k is string => typeof k === "string") : [],
    conocido: false,
  };
}

const IOK = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>;
const INO = <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>;

type Alc = { t: "todo" | "regiones" | "sucursales"; v: string[] };

interface Props {
  /** null = cuenta nueva. */
  id: string | null;
  clienteInicial?: string;
  cuentas: CuentaPortal[];
  roles: RolPortal[];
  solicitudes: SolicitudClaveAdm[];
  onCerrar: () => void;
  onCreada: (id: string, claveTemporal?: string) => void;
  /** Clave temporal recién generada al crear (se muestra una vez). */
  claveInicial?: { id: string; clave: string } | null;
  /** «Editar los permisos del rol «X»»: abre la pestaña Roles con ese rol. Sin él, navega a /panel/cuentas?tab=roles&rol=. */
  onVerRol?: (rolId: string) => void;
}

export function PanelCuenta({ id, clienteInicial, cuentas, roles, solicitudes, onCerrar, onCreada, claveInicial, onVerRol }: Props) {
  const u = id ? cuentas.find((x) => x.id === id) : undefined;
  if (id && !u) return null;
  return u ? <VerCuenta key={u.id} u={u} roles={roles} solicitudes={solicitudes} onCerrar={onCerrar} onVerRol={onVerRol} claveInicial={claveInicial?.id === u.id ? claveInicial.clave : null} /> : <NuevaCuenta clienteInicial={clienteInicial} roles={roles} onCerrar={onCerrar} onCreada={onCreada} />;
}

/** Selector de alcance (radios o select + casillas de regiones o sucursales). */
function EligeAlcance({ cli, a, onCambio, error, radios }: { cli: string; a: Alc; onCambio: (a: Alc) => void; error?: string; radios?: boolean }) {
  const ad = useAdmin();
  const sucs = ad.datos.sucursales.filter((s) => s.clienteId === cli).sort((x, y) => cmp(x.nombre, y.nombre));
  const regs = [...new Set(sucs.map((s) => s.region))].sort(cmp);
  const marcar = (v: string, on: boolean) => onCambio({ ...a, v: on ? [...a.v, v] : a.v.filter((x) => x !== v) });
  return (
    <>
      {radios ? (
        <div className="cu-radio">
          {([["todo", "Todas las sucursales", `${sucs.length} hoy, y las nuevas que se agreguen`], ["regiones", "Solo algunas regiones", "Por ejemplo, un jefe zonal"], ["sucursales", "Solo algunas sucursales", "Por ejemplo, la jefa de una tienda"]] as const).map(([v, b, s]) => (
            <label key={v}>
              <input type="radio" name="cuAlcR" checked={a.t === v} onChange={() => onCambio({ t: v, v: [] })} />
              <span><b>{b}</b><small>{s}</small></span>
            </label>
          ))}
        </div>
      ) : (
        <select id="cuFAlc" className={"input" + (error ? " err" : "")} value={a.t} disabled={!cli} onChange={(e) => onCambio({ t: e.target.value as Alc["t"], v: [] })} aria-describedby="cuFAlcMsg">
          <option value="todo">Todo el cliente</option>
          <option value="regiones">Solo algunas regiones</option>
          <option value="sucursales">Solo algunas sucursales</option>
        </select>
      )}
      {cli && a.t !== "todo" && (
        <div className="cu-chk" role="group" aria-label={a.t === "regiones" ? "Regiones que ve" : "Sucursales que ve"}>
          {a.t === "regiones"
            ? regs.map((r) => (
                <label key={r}>
                  <input type="checkbox" checked={a.v.includes(r)} onChange={(e) => marcar(r, e.target.checked)} />
                  {r} <small>{sucs.filter((s) => s.region === r).length}</small>
                </label>
              ))
            : sucs.map((s) => (
                <label key={s.id}>
                  <input type="checkbox" checked={a.v.includes(s.id)} onChange={(e) => marcar(s.id, e.target.checked)} />
                  {s.nombre}
                </label>
              ))}
        </div>
      )}
      <p className="msg" id="cuFAlcMsg" role={error ? "alert" : undefined}>{error ?? ""}</p>
    </>
  );
}

function NuevaCuenta({ clienteInicial, roles, onCerrar, onCreada }: { clienteInicial?: string; roles: RolPortal[]; onCerrar: () => void; onCreada: (id: string, clave?: string) => void }) {
  const ad = useAdmin();
  const toast = useToast();
  const correr = useAccion();
  const raiz = useRef<HTMLDivElement>(null);
  const [f, setF] = useState({ cli: clienteInicial ?? "", nombre: "", correo: "", tel: "", rol: roles.find((r) => r.id === "r-zona")?.id ?? roles[0]?.id ?? "", entrega: "inv" as "inv" | "tmp" });
  const [a, setA] = useState<Alc>({ t: "todo", v: [] });
  const [err, setErr] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);
  const clis = ad.datos.clientes.filter((c) => c.estado === "activo" && !c.prueba).sort((x, y) => cmp(x.nombre, y.nombre));
  const set = (k: keyof typeof f, campo = k as string) => (v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    setErr((e) => ({ ...e, [campo]: "" }));
  };
  const crear = async () => {
    setEnviando(true);
    const r = await correr(crearCuentaAdm({ clienteId: f.cli, nombre: f.nombre, correo: f.correo, telefono: f.tel, rol: f.rol, alcance: a, entrega: f.entrega }));
    setEnviando(false);
    if (!r.ok) {
      setErr(r.campos ?? {});
      setTimeout(() => raiz.current?.querySelector<HTMLElement>(".err")?.focus(), 30);
      return;
    }
    toast(f.entrega === "tmp" ? "Cuenta creada" : `Invitación enviada a ${f.correo.trim().toLowerCase()}`);
    onCreada(r.datos.id, r.datos.claveTemporal);
  };
  return (
    <PanelLateral
      abierto
      onCerrar={onCerrar}
      titulo="Nueva cuenta"
      subtitulo="Acceso al portal para una persona del cliente"
      avatar={<span className="cu-av">+</span>}
      pie={
        <>
          <button type="button" className="btn-out" onClick={onCerrar}>Cancelar</button>
          <span className="sp" />
          <button type="button" className="btn-pri" onClick={crear} disabled={enviando}>Crear cuenta</button>
        </>
      }
    >
      <div ref={raiz} className="cu-form" style={{ paddingTop: 16 }}>
        <Fila etiqueta="Cliente" htmlFor="cuFCli" error={err.clienteId}>
          <select id="cuFCli" className={"input" + (err.clienteId ? " err" : "")} value={f.cli} onChange={(e) => { set("cli", "clienteId")(e.target.value); setA({ t: "todo", v: [] }); }}>
            <option value="">Elige el cliente</option>
            {clis.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </Fila>
        <div className="g2">
          <Fila etiqueta="Nombre y apellido" htmlFor="cuFNom" error={err.nombre}>
            <input className={"input" + (err.nombre ? " err" : "")} id="cuFNom" value={f.nombre} onChange={(e) => set("nombre")(e.target.value)} maxLength={80} autoComplete="off" />
          </Fila>
          <Fila etiqueta="Correo" htmlFor="cuFMail" error={err.correo}>
            <input className={"input" + (err.correo ? " err" : "")} id="cuFMail" type="email" value={f.correo} onChange={(e) => set("correo")(e.target.value)} maxLength={120} autoComplete="off" />
          </Fila>
        </div>
        <div className="g2">
          <Fila etiqueta="Teléfono" opcional htmlFor="cuFTel" error={err.telefono}>
            <CampoTelefono id="cuFTel" valor={f.tel} onCambio={set("tel", "telefono")} error={err.telefono} />
          </Fila>
          <Fila etiqueta="Rol" htmlFor="cuFRol" error={err.rol}>
            <select id="cuFRol" className={"input" + (err.rol ? " err" : "")} value={f.rol} disabled={!roles.length} onChange={(e) => { set("rol")(e.target.value); setErr((x) => ({ ...x, alcance: "" })); }}>
              {roles.length ? roles.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>) : <option value="">No hay roles disponibles</option>}
            </select>
          </Fila>
        </div>
        <div className="fr">
          <label htmlFor="cuFAlc">Qué puede ver</label>
          <EligeAlcance cli={f.cli} a={a} onCambio={(x) => { setA(x); setErr((e) => ({ ...e, alcance: "" })); }} error={err.alcance} />
        </div>
        <div className="fr">
          <label id="cuEntL">Cómo le entregas el acceso</label>
          <div className="cu-radio" role="radiogroup" aria-labelledby="cuEntL">
            <label>
              <input type="radio" name="cuEnt" checked={f.entrega === "inv"} onChange={() => setF({ ...f, entrega: "inv" })} />
              <span><b>Enviar invitación por correo</b><small>Recibe un enlace para crear su propia contraseña. Recomendado.</small></span>
            </label>
            <label>
              <input type="radio" name="cuEnt" checked={f.entrega === "tmp"} onChange={() => setF({ ...f, entrega: "tmp" })} />
              <span><b>Generar contraseña temporal</b><small>Se muestra una sola vez para que se la entregues. Deberá cambiarla al entrar.</small></span>
            </label>
          </div>
        </div>
      </div>
    </PanelLateral>
  );
}

function VerCuenta({ u, roles, solicitudes, onCerrar, claveInicial, onVerRol }: { u: CuentaPortal; roles: RolPortal[]; solicitudes: SolicitudClaveAdm[]; onCerrar: () => void; claveInicial: string | null; onVerRol?: (rolId: string) => void }) {
  const ad = useAdmin();
  const toast = useToast();
  const router = useRouter();
  const correr = useAccion();
  const hoy = ad.datos.hoy;
  const c = ad.cli(u.clienteId);
  const r = infoRol(u, roles);
  const ua = alcanceDe(u);
  const sq = solicitudes.find((s) => s.cuentaId === u.id && s.estado === "pendiente");
  const sucsC = ad.datos.sucursales.filter((s) => s.clienteId === u.clienteId);
  const [ed, setEd] = useState<"rol" | "alc" | "datos" | null>(null);
  const [rolSel, setRolSel] = useState(u.rolId);
  const [alc, setAlc] = useState<Alc>(ua);
  const [dt, setDt] = useState({ nombre: u.nombre, correo: u.correo, tel: u.telefono });
  const [err, setErr] = useState<Record<string, string>>({});
  const [clave, setClave] = useState<string | null>(claveInicial);
  const raiz = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ed) setTimeout(() => raiz.current?.querySelector<HTMLElement>(".cu-card input:checked, .cu-card .input")?.focus(), 30);
  }, [ed]);

  const editar = (k: typeof ed) => {
    setErr({});
    setRolSel(u.rolId);
    setAlc(ua);
    setDt({ nombre: u.nombre, correo: u.correo, tel: u.telefono });
    setEd(k);
  };
  const guardar = async (k: "rol" | "alc" | "datos") => {
    const res = await correr(actualizarCuentaAdm(u.id, k === "rol" ? { rol: rolSel } : k === "alc" ? { alcance: alc } : { datos: { nombre: dt.nombre, correo: dt.correo, telefono: dt.tel } }));
    if (!res.ok) {
      setErr(res.campos ?? {});
      return;
    }
    const aviso = res.datos.aviso;
    if (aviso) toast(aviso);
    // Un rol de una sola tienda o de varias pide elegirlas de nuevo (prototipo).
    if (k === "rol" && aviso?.startsWith("Ahora elige")) {
      const nuevo = roles.find((x) => x.id === rolSel);
      setAlc({ t: nuevo?.alcance === "una" ? "sucursales" : "regiones", v: [] });
      setEd("alc");
      return;
    }
    setEd(null);
  };
  const enlace = async () => {
    const res = await correr(enviarEnlaceAdm(u.id));
    if (res.ok) toast(res.datos.invitacion ? "Invitación reenviada" : `Enlace enviado a ${u.correo}`);
  };
  const temporal = async () => {
    const res = await correr(claveTemporalAdm(u.id));
    if (res.ok) setClave(res.datos.clave);
  };
  const est = estadoCuenta(u.estado);
  const perms = r.permisos;
  const verRol = () => {
    if (onVerRol) onVerRol(u.rolId);
    else {
      onCerrar();
      router.push(`/panel/cuentas?tab=roles&rol=${encodeURIComponent(u.rolId)}`);
    }
  };
  const n = ua.t === "todo" ? sucsC.length : ua.t === "regiones" ? sucsC.filter((s) => ua.v.includes(s.region)).length : ua.v.length;
  const resumen =
    ua.t === "todo" ? (
      <><b>Todas las sucursales{c ? ` de ${c.nombre}` : ""}</b><span>{sucsC.length} {plural(sucsC.length, "sucursal", "sucursales")}, incluidas las que se agreguen después.</span></>
    ) : ua.t === "regiones" ? (
      ua.v.length ? <><b>Solo {ua.v.length === 1 ? "la región " + ua.v[0] : ua.v.slice(0, -1).join(", ") + " y " + ua.v.at(-1)}</b><span>{n} de {sucsC.length} sucursales.</span></> : <><b>Ninguna región elegida</b><span>Elige qué regiones ve con «Cambiar».</span></>
    ) : (
      (() => {
        const nom = ua.v.map((x) => ad.suc(x)?.nombre).filter(Boolean) as string[];
        return <><b>Solo {n} {plural(n, "sucursal", "sucursales")} de {sucsC.length}</b><span>{nom.slice(0, 4).join(", ")}{nom.length > 4 ? ` y ${nom.length - 4} más` : ""}.</span></>;
      })()
    );
  const guardarBtns = (k: "rol" | "alc" | "datos") => (
    <div className="cu-edf">
      <button type="button" className="btn-out sm" onClick={() => setEd(null)}>Cancelar</button>
      <button type="button" className="btn-pri sm" onClick={() => guardar(k)}>Guardar</button>
    </div>
  );
  const pedida = sq ? fechaDe(sq.pedida) : null;
  return (
    <PanelLateral
      abierto
      onCerrar={onCerrar}
      titulo={<>{u.nombre}<Estado tono={est[0]}>{est[1]}</Estado></>}
      subtitulo={[u.correo, c?.nombre].filter(Boolean).join(" · ")}
      avatar={<span className="cu-av">{iniciales(u.nombre)}</span>}
      pie={
        <>
          <BotonConfirmar
            className="btn-out cu-danger"
            textoConfirmar="¿Eliminar? No se puede deshacer"
            onConfirmar={async () => {
              const res = await correr(eliminarCuentaAdm(u.id));
              if (res.ok) {
                toast(`Cuenta de ${u.nombre} eliminada`);
                onCerrar();
              }
            }}
          >
            Eliminar cuenta
          </BotonConfirmar>
          <span className="sp" />
          {u.estado === "suspendida" ? (
            <button type="button" className="btn-out" onClick={async () => { const res = await correr(reactivarCuentaAdm(u.id)); if (res.ok) toast("Cuenta reactivada"); }}>Reactivar</button>
          ) : (
            <BotonConfirmar className="btn-out cu-danger" textoConfirmar="¿Suspender? Toca de nuevo" onConfirmar={async () => { const res = await correr(suspenderCuentaAdm(u.id)); if (res.ok) toast("Cuenta suspendida: ya no puede entrar"); }}>
              Suspender
            </BotonConfirmar>
          )}
        </>
      }
    >
      <div ref={raiz} onKeyDown={(e) => { if (e.key === "Enter" && ed && (e.target as HTMLElement).matches(".cu-card input.input")) { e.preventDefault(); guardar(ed); } }}>
        <div className={"cu-state " + est[0]}>
          <i />
          <div>
            <b>{u.estado === "activa" ? "Puede entrar al portal" : u.estado === "invitada" ? "Aún no activa su cuenta" : "No puede entrar al portal"}</b>
            <span>{u.estado === "activa" ? (u.ultimoIngreso ? `Último ingreso ${cuando(u.ultimoIngreso, hoy).toLowerCase()} (${fechaCorta(u.ultimoIngreso)}).` : "Todavía no ha ingresado.") : u.estado === "invitada" ? `Le enviamos una invitación a ${u.correo}. Podrá entrar cuando cree su contraseña.` : "La cuenta está suspendida. Reactívala para devolverle el acceso."}</span>
          </div>
          {u.estado === "invitada" && <button type="button" className="btn-out sm" onClick={enlace}>Reenviar invitación</button>}
          {u.estado === "suspendida" && <button type="button" className="btn-out sm" onClick={async () => { const res = await correr(reactivarCuentaAdm(u.id)); if (res.ok) toast("Cuenta reactivada"); }}>Reactivar</button>}
        </div>
        {sq && pedida && (
          <div className="cu-state pide">
            <i />
            <div>
              <b>Pidió recuperar su contraseña</b>
              <span>{cuando(sq.pedida.slice(0, 10), hoy)} a las {hhmm(pedida.getHours() * 60 + pedida.getMinutes())}{sq.canal ? ` · ${sq.canal}` : ""}. Elige cómo ayudarle en «Contraseña».</span>
            </div>
          </div>
        )}

        <section className="cu-card">
          <div className="cu-ch">
            <div><h4>Qué puede hacer</h4><p>Rol: <b>{r.nombre}</b></p></div>
            {ed !== "rol" && roles.length > 0 && <button type="button" className="btn-out sm" onClick={() => editar("rol")}>Cambiar rol</button>}
          </div>
          {ed === "rol" ? (
            <>
              <div className="cu-radio">
                {roles.map((x) => (
                  <label key={x.id}>
                    <input type="radio" name="cuRolR" checked={rolSel === x.id} onChange={() => setRolSel(x.id)} />
                    <span><b>{x.nombre}</b><small>{[x.descripcion, `${(x.permisos ?? []).length} de ${TODOS.length} permisos`].filter(Boolean).join(" · ")}</small></span>
                  </label>
                ))}
              </div>
              {guardarBtns("rol")}
            </>
          ) : (
            <>
              {r.descripcion && <p className="cu-desc">{r.descripcion}</p>}
              <div className="cu-can">
                <div><h5>Puede</h5><ul>{TODOS.some(([k]) => perms.includes(k)) ? TODOS.filter(([k]) => perms.includes(k)).map(([k, l]) => <li key={k} className="si">{IOK}{l}</li>) : <li>Nada todavía</li>}</ul></div>
                {TODOS.some(([k]) => !perms.includes(k)) && <div><h5>No puede</h5><ul>{TODOS.filter(([k]) => !perms.includes(k)).map(([k, l]) => <li key={k} className="no">{INO}{l}</li>)}</ul></div>}
              </div>
              {r.conocido && <button type="button" className="ms-clear cu-lk" onClick={verRol}>Editar los permisos del rol «{r.nombre}»</button>}
            </>
          )}
        </section>

        <section className="cu-card">
          <div className="cu-ch">
            <div><h4>Qué sucursales ve</h4></div>
            {ed !== "alc" && <button type="button" className="btn-out sm" onClick={() => editar("alc")}>Cambiar</button>}
          </div>
          {ed === "alc" ? (
            <>
              <EligeAlcance cli={u.clienteId} a={alc} onCambio={(x) => { setAlc(x); setErr({}); }} error={err.alcance} radios />
              {guardarBtns("alc")}
            </>
          ) : (
            <p className="cu-sum">{resumen}</p>
          )}
        </section>

        <section className="cu-card">
          <div className="cu-ch">
            <div><h4>Datos de contacto</h4></div>
            {ed !== "datos" && <button type="button" className="btn-out sm" onClick={() => editar("datos")}>Editar</button>}
          </div>
          {ed === "datos" ? (
            <>
              <div className="cu-form">
                <Fila etiqueta="Nombre y apellido" htmlFor="cuFNom" error={err.nombre}>
                  <input className={"input" + (err.nombre ? " err" : "")} id="cuFNom" value={dt.nombre} onChange={(e) => setDt({ ...dt, nombre: e.target.value })} maxLength={80} autoComplete="off" />
                </Fila>
                <div className="g2">
                  <Fila etiqueta="Correo" htmlFor="cuFMail" error={err.correo} ayuda="Con este correo entra al portal.">
                    <input className={"input" + (err.correo ? " err" : "")} id="cuFMail" type="email" value={dt.correo} onChange={(e) => setDt({ ...dt, correo: e.target.value })} maxLength={120} autoComplete="off" />
                  </Fila>
                  <Fila etiqueta="Teléfono" opcional htmlFor="cuFTel" error={err.telefono}>
                    <CampoTelefono id="cuFTel" valor={dt.tel} onCambio={(v) => setDt({ ...dt, tel: v })} error={err.telefono} />
                  </Fila>
                </div>
              </div>
              {guardarBtns("datos")}
            </>
          ) : (
            <dl className="cu-dl">
              <div><dt>Nombre</dt><dd>{u.nombre}</dd></div>
              <div><dt>Correo</dt><dd>{u.correo}</dd></div>
              <div><dt>Teléfono</dt><dd>{u.telefono ? "+56 " + u.telefono : <span className="ms-none">Sin teléfono</span>}</dd></div>
              <div><dt>Empresa</dt><dd>{c?.nombre ?? "—"}</dd></div>
              <div><dt>Cuenta creada</dt><dd>{fechaCorta(u.creada)}{u.creadaPorDmc ? " por Grupo DMC" : u.creadaPor ? ` por ${u.creadaPor}` : ""}</dd></div>
            </dl>
          )}
        </section>

        <section className="cu-card">
          <div className="cu-ch"><div><h4>Contraseña</h4><p>Por seguridad, la contraseña actual nunca se muestra.</p></div></div>
          <div className="cu-opts">
            {u.estado === "invitada" ? (
              <button type="button" className="cu-opt" onClick={enlace}><b>Reenviar invitación</b><small>Recibe de nuevo el correo para crear su contraseña.</small></button>
            ) : (
              <button type="button" className="cu-opt" onClick={enlace} disabled={u.estado === "suspendida"}><b>Enviar enlace al correo</b><small>Recibe un enlace válido por 24 horas para crear una nueva. Recomendado.</small></button>
            )}
            <button type="button" className="cu-opt" onClick={temporal} disabled={u.estado === "suspendida"}><b>Generar contraseña temporal</b><small>Se muestra una sola vez para que se la entregues. Deberá cambiarla al entrar.</small></button>
          </div>
          {clave && <ClaveUnaVez clave={clave} quien={u.nombre} />}
        </section>

        <section className="cu-card">
          <div className="cu-ch"><div><h4>Historial</h4></div></div>
          {(u.bitacora ?? []).length ? (
            <ol className="cu-hist">
              {(u.bitacora ?? [])
                .map((b, i) => [b, i] as const)
                .sort((x, y) => String(y[0].fecha ?? "").localeCompare(String(x[0].fecha ?? "")) || y[1] - x[1])
                .slice(0, 6)
                .map(([b], i) => (
                  <li key={i}><span>{b.texto}</span><small>{fechaCorta(b.fecha)}</small></li>
                ))}
            </ol>
          ) : (
            <p className="vs-none">Sin movimientos registrados.</p>
          )}
        </section>
      </div>
    </PanelLateral>
  );
}
