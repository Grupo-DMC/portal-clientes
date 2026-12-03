"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { atenderSolicitud } from "@/app/actions/panel/admin";
import { BotonConfirmar } from "@/components/ui/BotonConfirmar";
import { Buscador, Chips, EstadoVacio, MenuFiltros, Orden, Pestanas } from "@/components/ui/Barra";
import { ClaveUnaVez } from "@/components/ui/Campos";
import { Kpis, type DefKpi } from "@/components/ui/Kpis";
import { Lista } from "@/components/ui/Lista";
import { Selector } from "@/components/ui/Selector";
import { useToast } from "@/components/ui/Toast";
import type { CuentaPortal, RolPortal, SolicitudClaveAdm } from "@/lib/datos/contratos/modulos";
import { hhmm } from "@/lib/datos/reglas/fechas";
import { iniciales, normalizar, plural } from "@/lib/datos/reglas/texto";
import { AvatarCliente, cmp, fechaCorta, fechaDe, useAccion, useAdmin } from "../comun";
import { alcanceTexto, cuando, estadoCuenta, infoRol, PanelCuenta, PERMS } from "./PanelCuenta";

// Cuentas del portal (prototipo: data-view="adm-cuentas", renderCU): pestañas
// Cuentas, Contraseñas pedidas (SOLIC) y Roles y permisos; KPIs, buscador por
// persona, correo o cliente, filtros (cliente, rol, estado, creada por), orden
// y el panel de cada cuenta (o «+ Nueva cuenta»). Cada acción queda en «Mis cambios».

const F0 = { k: "", q: "", cli: "", rol: "", est: "", por: "", orden: "cli:1" };
let memo = { ...F0 };

interface Props {
  cuentas: CuentaPortal[];
  roles: RolPortal[];
  solicitudes: SolicitudClaveAdm[];
  inicial: { tab: string; id: string | null; nueva: string | null; rol?: string | null };
}

export function Cuentas({ cuentas, roles, solicitudes, inicial }: Props) {
  const a = useAdmin();
  const router = useRouter();
  const toast = useToast();
  const correr = useAccion();
  const { hoy } = a.datos;
  const [tab, setTab] = useState(inicial.tab);
  const [f, setF] = useState(memo);
  const [panel, setPanel] = useState<{ id: string | null; cli?: string } | null>(inicial.id ? { id: inicial.id } : inicial.nueva !== null ? { id: null, cli: inicial.nueva } : null);
  const [claveNueva, setClaveNueva] = useState<{ id: string; clave: string } | null>(null);
  const [clavesSol, setClavesSol] = useState<Record<string, string>>({});
  const [rolSel, setRolSel] = useState(inicial.rol && roles.some((r) => r.id === inicial.rol) ? inicial.rol : (roles[0]?.id ?? ""));
  useEffect(() => {
    memo = f;
  }, [f]);
  // ?id=, ?nueva= y ?tab= se aplican una vez y se quitan de la URL.
  useEffect(() => {
    if (location.search) router.replace("/panel/cuentas", { scroll: false });
  }, [router]);
  const cambia = (x: Partial<typeof F0>) => setF((y) => ({ ...y, ...x }));
  const nombreCli = (id: string) => a.cli(id)?.nombre ?? "";
  const rolDe = (id: string) => roles.find((r) => r.id === id);
  const nombreRol = (u: CuentaPortal) => infoRol(u, roles).nombre;
  const pend = solicitudes.filter((s) => s.estado === "pendiente");
  const hechas = solicitudes.filter((s) => s.estado !== "pendiente");
  const nClis = new Set(cuentas.map((u) => u.clienteId)).size;

  const kpis: (DefKpi & { f: (u: CuentaPortal) => boolean })[] = [
    { clave: "activa", etiqueta: "Cuentas activas", color: "var(--green)", f: (u) => u.estado === "activa", valor: 0, sub: `de ${nClis} clientes` },
    { clave: "invitada", etiqueta: "Invitaciones pendientes", color: "#257de0", f: (u) => u.estado === "invitada", valor: 0, sub: "Aún no activan su cuenta" },
    { clave: "suspendida", etiqueta: "Suspendidas", color: "var(--amber-bar)", f: (u) => u.estado === "suspendida", valor: 0, sub: "No pueden entrar al portal" },
    { clave: "cli", etiqueta: "Creadas por los clientes", color: "var(--purple)", f: (u) => !u.creadaPorDmc, valor: 0, sub: "Por sus administradores" },
  ];
  kpis.forEach((k) => (k.valor = cuentas.filter(k.f).length));
  const kf = kpis.find((k) => k.clave === f.k);
  const q = normalizar(f.q.trim());
  const filas = cuentas
    .filter((u) => (!kf || kf.f(u)) && (!f.cli || u.clienteId === f.cli) && (!f.rol || u.rolId === f.rol) && (!f.est || u.estado === f.est) && (!f.por || (f.por === "dmc") === u.creadaPorDmc) && (!q || normalizar([u.nombre, u.correo, nombreCli(u.clienteId), nombreRol(u)].join(" ")).includes(q)))
    .sort((x, y) => {
      const [k, dd] = f.orden.split(":");
      const dir = Number(dd);
      let r = 0;
      if (k === "cli") r = cmp(nombreCli(x.clienteId), nombreCli(y.clienteId));
      else if (k === "ult") r = (x.ultimoIngreso ?? "0000").localeCompare(y.ultimoIngreso ?? "0000");
      else if (k === "creada") r = String(x.creada ?? "").localeCompare(String(y.creada ?? ""));
      return k === "nombre" ? cmp(x.nombre, y.nombre) * dir : r * dir || cmp(x.nombre, y.nombre);
    });
  const pidieron = new Set(pend.map((s) => s.cuentaId));
  const chips = [
    ...(kf ? [{ clave: "k", texto: kf.etiqueta }] : []),
    ...(f.cli ? [{ clave: "cli", texto: nombreCli(f.cli) }] : []),
    ...(f.rol ? [{ clave: "rol", texto: rolDe(f.rol)?.nombre ?? f.rol }] : []),
    ...(f.est ? [{ clave: "est", texto: estadoCuenta(f.est)[1] }] : []),
    ...(f.por ? [{ clave: "por", texto: f.por === "dmc" ? "Creadas por DMC" : "Creadas por el cliente" }] : []),
  ];
  const limpiar = () => cambia({ k: "", q: "", cli: "", rol: "", est: "", por: "" });
  const sel = (id: string, etiqueta: string, valor: string, todos: string, opciones: [string, string][], onCambio: (v: string) => void) => (
    <>
      <label className="ms-fl" htmlFor={id}>{etiqueta}</label>
      <Selector id={id} etiqueta={etiqueta} className={valor ? "on" : undefined} valor={valor} onCambio={onCambio} placeholder={todos} opciones={[{ valor: "", texto: todos }, ...opciones.map(([v, l]) => ({ valor: v, texto: l }))]} />
    </>
  );
  const clisCta = [...new Set(cuentas.map((u) => u.clienteId))].sort((x, y) => cmp(nombreCli(x), nombreCli(y)));

  const atender = async (s: SolicitudClaveAdm, como: "enlace" | "temporal" | "descartar") => {
    const r = await correr(atenderSolicitud(s.id, como));
    if (!r.ok) return;
    if (como === "temporal" && r.datos.clave) setClavesSol((x) => ({ ...x, [s.id]: r.datos.clave! }));
    toast(como === "enlace" ? "Enlace enviado" : como === "descartar" ? "Solicitud descartada" : "Contraseña temporal generada");
  };
  const filaSol = (s: SolicitudClaveAdm) => {
    const u = cuentas.find((x) => x.id === s.cuentaId);
    if (!u) return null;
    const t = fechaDe(s.pedida);
    return (
      <div key={s.id} className="cu-sq">
        <span className="cu-av">{iniciales(u.nombre)}</span>
        <div>
          <b>{u.nombre}</b> · {nombreCli(u.clienteId)}
          <small>{[u.correo, s.canal, t ? `${cuando(s.pedida.slice(0, 10), hoy).toLowerCase()} a las ${hhmm(t.getHours() * 60 + t.getMinutes())}` : ""].filter(Boolean).join(" · ")}</small>
          {s.estado !== "pendiente" && <small>{s.resultado}</small>}
        </div>
        {s.estado === "pendiente" ? (
          <div className="acts">
            <button type="button" className="btn-out sm" onClick={() => atender(s, "enlace")}>Enviar enlace</button>
            <button type="button" className="btn-pri sm" onClick={() => atender(s, "temporal")}>Generar clave temporal</button>
            <BotonConfirmar className="btn-out sm cu-danger" textoConfirmar="¿Descartar?" onConfirmar={() => atender(s, "descartar")}>Descartar</BotonConfirmar>
          </div>
        ) : (
          <span className={"pb-st " + (s.estado === "descartada" ? "off" : "ok")}>{s.estado === "descartada" ? "Descartada" : "Atendida"}</span>
        )}
        {clavesSol[s.id] && <div className="cu-sq-pw"><ClaveUnaVez clave={clavesSol[s.id]} quien={u.nombre} /></div>}
      </div>
    );
  };
  const rol = roles.find((r) => r.id === rolSel) ?? roles[0];
  // «Editar los permisos del rol «X»» desde el panel de una cuenta: pestaña Roles con ese rol (prototipo L6031).
  const verRol = (id: string) => {
    if (roles.some((r) => r.id === id)) setRolSel(id);
    setPanel(null);
    setClaveNueva(null);
    setTab("roles");
  };

  return (
    <main className="pc-main">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">Cuentas del portal</h2>
          <p className="pc-sub ms-lead">{cuentas.length} {plural(cuentas.length, "cuenta", "cuentas")} de {nClis} {plural(nClis, "cliente", "clientes")}{pend.length ? ` · ${pend.length} ${plural(pend.length, "pidió", "pidieron")} cambiar su contraseña` : ""}.</p>
        </div>
        <button type="button" className="btn-pri ms-btn" onClick={() => setPanel({ id: null, cli: f.cli || undefined })}>+ Nueva cuenta</button>
      </div>
      <Pestanas
        etiqueta="Cuentas del portal"
        activa={tab}
        onElegir={setTab}
        pestanas={[
          { clave: "cuentas", texto: "Cuentas", cantidad: cuentas.length },
          { clave: "solic", texto: "Contraseñas pedidas", cantidad: pend.length, alerta: pend.length > 0 },
          { clave: "roles", texto: "Roles y permisos", cantidad: roles.length },
        ]}
      />

      {tab === "cuentas" && (
        <div className="cu-pane">
          <Kpis kpis={kpis} activo={f.k || null} onElegir={(k) => cambia({ k: k ?? "" })} etiqueta="Resumen de cuentas" />
          <section className="card" style={{ marginTop: 16 }}>
            <div className="ms-bar">
              <Buscador valor={f.q} onCambio={(v) => cambia({ q: v })} placeholder="Buscar persona, correo o cliente" etiqueta="Buscar cuenta" />
              <span className="ms-count">{filas.length} {plural(filas.length, "cuenta", "cuentas")}</span>
              <MenuFiltros cantidad={[f.cli, f.rol, f.est, f.por].filter(Boolean).length} etiqueta="Filtros de cuentas" onLimpiar={() => cambia({ cli: "", rol: "", est: "", por: "" })}>
                {sel("cuCli", "Cliente", f.cli, "Todos los clientes", clisCta.map((id) => [id, nombreCli(id)]), (v) => cambia({ cli: v }))}
                {sel("cuRol", "Rol", f.rol, "Todos los roles", roles.map((r) => [r.id, r.nombre]), (v) => cambia({ rol: v }))}
                {sel("cuEst", "Estado", f.est, "Todos", [["activa", "Activa"], ["invitada", "Invitación pendiente"], ["suspendida", "Suspendida"]], (v) => cambia({ est: v }))}
                {sel("cuPor", "Creada por", f.por, "Cualquiera", [["dmc", "Grupo DMC"], ["cli", "El propio cliente"]], (v) => cambia({ por: v }))}
              </MenuFiltros>
              <Orden valor={f.orden} onCambio={(v) => cambia({ orden: v })} opciones={[["cli:1", "Cliente (A–Z)"], ["nombre:1", "Persona (A–Z)"], ["ult:-1", "Ingreso más reciente"], ["ult:1", "Sin ingresar primero"], ["creada:-1", "Creada más reciente"]]} />
            </div>
            <Chips chips={chips} onQuitar={(k) => cambia({ [k]: "" })} onLimpiar={limpiar} />
            {filas.length ? (
              <Lista
                filas={filas}
                clave={(u) => u.id}
                onAbrir={(u) => setPanel({ id: u.id })}
                etiquetaFila={(u) => `Ver cuenta de ${u.nombre}`}
                claseTabla="cu-tbl"
                columnas={[
                  { encabezado: "Persona", celda: (u) => <div className="cu-who"><span className="cu-av">{iniciales(u.nombre)}</span><div><b>{u.nombre}{pidieron.has(u.id) && <span className="cl-flag" style={{ background: "var(--red-soft)", color: "var(--red)" }}>Pidió clave</span>}</b><small>{u.correo}</small></div></div> },
                  { encabezado: "Cliente", celda: (u) => { const c = a.cli(u.clienteId); return c ? <span className="as-cli"><AvatarCliente c={c} /><b>{c.nombre}</b></span> : "—"; } },
                  { encabezado: "Rol", celda: nombreRol },
                  { encabezado: "Alcance", clase: "c-alc", celda: alcanceTexto },
                  { encabezado: "Creada por", clase: "c-por", celda: (u) => <span className={"cu-por" + (u.creadaPorDmc ? "" : " cli")}><b>{u.creadaPorDmc ? "Grupo DMC" : u.creadaPor || "El cliente"}</b>{fechaCorta(u.creada)}</span> },
                  { encabezado: "Último ingreso", celda: (u) => (fechaDe(u.ultimoIngreso) ? <><span>{cuando(u.ultimoIngreso, hoy)}</span><small>{fechaCorta(u.ultimoIngreso)}</small></> : <span className="ms-none">Nunca</span>) },
                  { encabezado: "Estado", celda: (u) => { const e = estadoCuenta(u.estado); return <span className={"pb-st " + e[0]}>{e[1]}</span>; } },
                ]}
                tarjeta={(u) => (
                  <>
                    <div className="ms-cd-h">
                      <div className="cu-who"><span className="cu-av">{iniciales(u.nombre)}</span><div><b>{u.nombre}</b><small>{[nombreCli(u.clienteId), nombreRol(u)].filter(Boolean).join(" · ")}</small></div></div>
                      <span className={"pb-st " + estadoCuenta(u.estado)[0]}>{estadoCuenta(u.estado)[1]}</span>
                    </div>
                    <div className="ms-cd-m">
                      <div><span>Alcance</span><b>{alcanceTexto(u)}</b></div>
                      <div><span>Creada por</span><b>{u.creadaPorDmc ? "DMC" : String(u.creadaPor ?? "").split(" ")[0] || "Cliente"}</b></div>
                      <div><span>Último ingreso</span><b>{fechaDe(u.ultimoIngreso) ? fechaCorta(u.ultimoIngreso) : "Nunca"}</b></div>
                    </div>
                  </>
                )}
              />
            ) : cuentas.length ? (
              <EstadoVacio titulo="No hay cuentas con esos criterios" onLimpiar={limpiar} />
            ) : (
              <EstadoVacio titulo="Aún no hay cuentas del portal">Crea la primera con «+ Nueva cuenta».</EstadoVacio>
            )}
          </section>
        </div>
      )}

      {tab === "solic" && (
        <div className="cu-pane">
          <section className="card">
            <div className="cu-sh"><h2 className="pc-h2">Pendientes</h2><span className="pc-sub">Las personas pidieron recuperar su acceso. Nunca se muestra la contraseña actual.</span></div>
            {pend.length ? pend.map(filaSol) : <div className="cd-empty"><div><b>No hay solicitudes pendientes</b>Cuando alguien use «Olvidé mi contraseña» aparecerá aquí.</div></div>}
            {hechas.length > 0 && (
              <>
                <div className="cu-sh"><h2 className="pc-h2">Atendidas hoy</h2></div>
                {hechas.map(filaSol)}
              </>
            )}
          </section>
        </div>
      )}

      {tab === "roles" && !rol && (
        <div className="cu-pane">
          <section className="card">
            <EstadoVacio titulo="Aún no hay roles">Cuando haya roles para las cuentas del portal, verás aquí qué permite cada uno.</EstadoVacio>
          </section>
        </div>
      )}

      {tab === "roles" && rol && (
        <div className="cu-pane">
          <div className="cu-roles">
            <section className="card cu-rl">
              <div className="cu-rl-h"><b className="pc-h2" style={{ fontSize: 15 }}>Roles</b></div>
              {roles.map((r) => (
                <button key={r.id} type="button" className="cu-ri" aria-current={r.id === rol.id} onClick={() => setRolSel(r.id)}>
                  <b>{r.nombre}<span>{cuentas.filter((u) => u.rolId === r.id).length}</span></b>
                  <small>{(r.permisos ?? []).length} de {PERMS.flatMap((g) => g.items).length} permisos</small>
                </button>
              ))}
            </section>
            <section className="card cu-re">
              <h3 className="pc-h2" style={{ fontSize: 15 }}>{rol.nombre}</h3>
              <p className="pf-hint">{rol.descripcion ? rol.descripcion + " " : ""}{cuentas.filter((u) => u.rolId === rol.id).length} {plural(cuentas.filter((u) => u.rolId === rol.id).length, "cuenta usa", "cuentas usan")} este rol.</p>
              {PERMS.map((g) => (
                <div key={g.g} className="cu-pg">
                  <h4>{g.g}</h4>
                  {g.items.map(([k, l]) => (
                    <label key={k} className="cu-pr">
                      <span>{l}</span>
                      <span className="switch"><input type="checkbox" checked={(rol.permisos ?? []).includes(k as never)} disabled readOnly /><i /></span>
                    </label>
                  ))}
                </div>
              ))}
              <p className="ed-note">Crear, duplicar y editar roles llega en la segunda mitad de la administración.</p>
            </section>
          </div>
        </div>
      )}

      {panel && (
        <PanelCuenta
          id={panel.id}
          clienteInicial={panel.cli}
          cuentas={cuentas}
          roles={roles}
          solicitudes={solicitudes}
          claveInicial={claveNueva}
          onCerrar={() => { setPanel(null); setClaveNueva(null); }}
          onCreada={(id, clave) => { setClaveNueva(clave ? { id, clave } : null); setPanel({ id }); }}
          onVerRol={verRol}
        />
      )}
    </main>
  );
}
