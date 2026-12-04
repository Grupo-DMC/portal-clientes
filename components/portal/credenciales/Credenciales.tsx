"use client";
import { useMemo, useState } from "react";
import { actualizarCuenta, crearCuenta, eliminarCuenta, enviarEnlaceClave, generarClaveTemporal, reactivarCuenta, suspenderCuenta } from "@/app/actions/portal";
import { Buscador, Pestanas } from "@/components/ui/Barra";
import { BotonConfirmar } from "@/components/ui/BotonConfirmar";
import { CampoTelefono, ClaveUnaVez, Estado } from "@/components/ui/Campos";
import { useHoy } from "@/components/ui/Fechas";
import { IcCheck, IcQuitar } from "@/components/ui/Iconos";
import { Kpis, type DefKpi } from "@/components/ui/Kpis";
import { Lista } from "@/components/ui/Lista";
import { PanelLateral } from "@/components/ui/PanelLateral";
import { Selector } from "@/components/ui/Selector";
import { useToast } from "@/components/ui/Toast";
import type { Permiso } from "@/lib/datos/contratos/comun";
import type { CuentaPortal, RolPortal } from "@/lib/datos/contratos/modulos";
import type { CambiosCuenta } from "@/lib/datos/repos";
import { deTexto, diasDesde, dmy, hace } from "@/lib/datos/reglas/fechas";
import { iniciales, normalizar, plural } from "@/lib/datos/reglas/texto";
import type { SucursalMini } from "../comun";

// Credenciales de locales (prototipo: data-view="credenciales"): quién de la
// empresa del cliente entra al portal y qué tiendas ve. Por tienda, por cuenta
// y los roles con sus permisos. Las contraseñas nunca se muestran: se envía un
// enlace o se genera una temporal que aparece una sola vez (tapada, con
// «Mostrar» y «Copiar»).

const EST: Record<string, [string, string]> = { activa: ["ok", "Activa"], invitada: ["inv", "Invitación pendiente"], suspendida: ["sus", "Suspendida"] };
const ALC_TXT: Record<string, string> = { todo: "Todas las tiendas", varias: "Varias tiendas (por zona)", una: "Una sola tienda", libre: "Las que elijas" };
export const PERMISOS_P: { g: string; items: [Permiso, string][] }[] = [
  { g: "Información", items: [["dash", "Ver el dashboard"], ["suc", "Ver sus sucursales"], ["vis", "Ver visitas y actas"], ["pdf", "Descargar actas en PDF"]] },
  { g: "Acciones", items: [["tk", "Crear y seguir tickets"], ["cot", "Ver cotizaciones y despachos"], ["cred", "Ver credenciales de locales"]] },
  { g: "Administración de su empresa", items: [["usr", "Crear y editar cuentas de su empresa"], ["rol", "Asignar roles a esas cuentas"]] },
];
const TODOS_P = PERMISOS_P.flatMap((g) => g.items);
const FIJOS = ["r-adm", "r-zona", "r-tienda", "r-local"];
const TIPOS: [string, string][] = [["", "Todas"], ["r-zona", "Jefes de zona"], ["r-tienda", "Jefes de tienda"], ["r-local", "Cuentas de local"], ["r-adm", "Administradores"], ["otro", "Otros roles"]];
/** «puma.costanera» / «costanera@tiendas.puma.cl» desde el nombre del local. */
const slugLocal = (t: string) =>
  normalizar(t.replace(/^(mall\s*plaza|mallplaza|cenco|vivo|portal|outlet)\s+/i, ""))
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "");

const IcLocal = () => (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 9l1.5-5h15L21 9" /><path d="M4 9v11h16V9" /><path d="M9 20v-6h6v6" /></svg>);
const Avatar = ({ u }: { u: CuentaPortal }) => (<span className={"cu-av" + (u.rolId === "r-local" ? " loc" : "")} aria-hidden="true">{u.rolId === "r-local" ? <IcLocal /> : iniciales(u.nombre)}</span>);
const est = (e: string): [string, string] => EST[e] ?? ["off", e ? e[0].toUpperCase() + e.slice(1) : "Sin estado"];
const Pill = ({ u }: { u: CuentaPortal }) => <Estado tono={est(u.estado)[0]}>{est(u.estado)[1]}</Estado>;

interface Props {
  cuentas: CuentaPortal[];
  roles: RolPortal[];
  tiendas: SucursalMini[];
  yoId: string;
  cliente: string;
  /** Dominio de correo de la empresa para sugerir cuentas de local («puma»). */
  marca: string;
  puedeEditar: boolean;
  /** Permiso «rol»: cambiar el tipo de una cuenta (además de «usr»). */
  puedeRol?: boolean;
}

type Panel = { t: "tienda"; id: string } | { t: "cuenta"; id: string } | { t: "nueva"; rol: string; tienda: string };

export function Credenciales({ cuentas, roles, tiendas, yoId, cliente, marca, puedeEditar, puedeRol = false }: Props) {
  const [tab, setTab] = useState<"tiendas" | "cuentas" | "roles">("tiendas");
  const [k, setK] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [tipo, setTipo] = useState("");
  const [panel, setPanel] = useState<Panel | null>(null);
  const rol = useMemo(() => new Map(roles.map((r) => [r.id, r])), [roles]);
  const ordenadas = useMemo(() => tiendas.slice().sort((a, b) => a.nombre.localeCompare(b.nombre, "es")), [tiendas]);
  const veTienda = (u: CuentaPortal, s: SucursalMini) => u.alcance.t === "todo" || (u.alcance.t === "regiones" ? u.alcance.v.includes(s.region) : u.alcance.v.includes(s.id));
  const acceso = (s: SucursalMini) => {
    const cs = cuentas.filter((u) => veTienda(u, s));
    return { local: cs.find((u) => u.rolId === "r-local"), jefe: cs.find((u) => u.rolId === "r-tienda"), zona: cs.filter((u) => u.rolId === "r-zona"), adm: cs.filter((u) => u.rolId === "r-adm"), otros: cs.filter((u) => !FIJOS.includes(u.rolId)) };
  };
  const ve = (u: CuentaPortal) => {
    const n = ordenadas.filter((s) => veTienda(u, s)).length;
    if (u.alcance.t === "todo") return `Todas las tiendas (${n})`;
    if (u.alcance.t === "regiones") return `${u.alcance.v.length === 1 ? "Región " + u.alcance.v[0] : u.alcance.v.length + " regiones"} · ${n} ${plural(n, "tienda", "tiendas")}`;
    return n === 1 ? (ordenadas.find((s) => veTienda(u, s))?.nombre ?? "1 tienda") : `${n} tiendas`;
  };
  const conLocal = ordenadas.filter((s) => acceso(s).local).length;
  const lead = `${cuentas.length} ${plural(cuentas.length, "cuenta", "cuentas")} de tu equipo · ${conLocal} de ${ordenadas.length} tiendas con cuenta de local. Las contraseñas nunca se muestran.`;
  const qn = normalizar(q.trim());
  const cambiarTab = (t: string) => {
    setTab(t as typeof tab);
    setQ("");
  };

  // ── Por tienda ──
  const acc = new Map(ordenadas.map((s) => [s.id, acceso(s)]));
  const KF: Record<string, (a: ReturnType<typeof acceso>) => boolean> = { local: (a) => !!a.local, jefe: (a) => !!a.jefe, nada: (a) => !a.local && !a.jefe };
  const kpis: DefKpi[] = [
    { clave: "local", etiqueta: "Con cuenta de local", color: "var(--purple)", valor: ordenadas.filter((s) => KF.local(acc.get(s.id)!)).length, sub: `de ${ordenadas.length} tiendas` },
    { clave: "jefe", etiqueta: "Con jefe de tienda", color: "var(--green)", valor: ordenadas.filter((s) => KF.jefe(acc.get(s.id)!)).length, sub: `de ${ordenadas.length} tiendas` },
    { clave: "nada", etiqueta: "Sin cuenta propia", color: "var(--amber-bar)", valor: ordenadas.filter((s) => KF.nada(acc.get(s.id)!)).length, sub: `de ${ordenadas.length} tiendas` },
  ];
  const filasT = ordenadas.filter((s) => (!k || KF[k](acc.get(s.id)!)) && (!qn || normalizar([s.nombre, s.comuna, s.region].join(" ")).includes(qn)));
  const nuevaDesde = (e: React.MouseEvent, r: string, s: string) => {
    e.stopPropagation();
    setPanel({ t: "nueva", rol: r, tienda: s });
  };

  // ── Cuentas ──
  const esOtro = (u: CuentaPortal) => !FIJOS.includes(u.rolId);
  const cnt = (t: string) => (t === "" ? cuentas.length : t === "otro" ? cuentas.filter(esOtro).length : cuentas.filter((u) => u.rolId === t).length);
  const filasC = cuentas
    .filter((u) => (!tipo || (tipo === "otro" ? esOtro(u) : u.rolId === tipo)) && (!qn || normalizar([u.nombre, u.correo, u.usuario, rol.get(u.rolId)?.nombre, ve(u)].filter(Boolean).join(" ")).includes(qn)))
    .sort((a, b) => FIJOS.indexOf(a.rolId) - FIJOS.indexOf(b.rolId) || a.nombre.localeCompare(b.nombre, "es"));
  const hoy = useHoy();
  const cuandoTxt = (f: string | null) => {
    if (!f) return "Nunca";
    const n = diasDesde(deTexto(f), hoy) ?? 0;
    return n <= 0 ? "Hoy" : hace(n)[0].toUpperCase() + hace(n).slice(1);
  };

  return (
    <main className="pc-main">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">Credenciales de locales</h2>
          <p className="pc-sub ms-lead">{lead}</p>
        </div>
        {puedeEditar && (
          <button type="button" className="btn-pri ms-btn" onClick={() => setPanel({ t: "nueva", rol: "r-tienda", tienda: "" })}>
            + Nueva cuenta
          </button>
        )}
      </div>
      <Pestanas
        etiqueta="Vistas de credenciales"
        activa={tab}
        onElegir={cambiarTab}
        pestanas={[
          { clave: "tiendas", texto: "Por tienda", cantidad: ordenadas.length },
          { clave: "cuentas", texto: "Cuentas", cantidad: cuentas.length },
          { clave: "roles", texto: "Roles y permisos", cantidad: roles.length },
        ]}
      />

      {tab === "tiendas" && (
        <div className="cu-pane" role="tabpanel">
          <Kpis kpis={kpis} activo={k} onElegir={setK} etiqueta="Resumen de tiendas" clase="cr-kpis" />
          <section className="card" style={{ marginTop: 16 }}>
            <div className="ms-bar">
              <Buscador valor={q} onCambio={setQ} placeholder="Buscar tienda, comuna o región" etiqueta="Buscar tienda" />
              <span className="ms-count">{filasT.length} {plural(filasT.length, "tienda", "tiendas")}</span>
            </div>
            {!filasT.length ? (
              <div className="ms-empty"><b>No hay tiendas con esos criterios</b>Prueba con otra búsqueda o quita el filtro.</div>
            ) : (
              <Lista
                filas={filasT}
                clave={(s) => s.id}
                onAbrir={(s) => setPanel({ t: "tienda", id: s.id })}
                etiquetaFila={(s) => `Ver accesos de ${s.nombre}`}
                claseTabla="cr-tbl"
                claseFila={(s) => (s.activa ? undefined : "cr-off")}
                columnas={[
                  { encabezado: "Tienda", celda: (s) => (<><b>{s.nombre}</b><small>{s.comuna} · {s.region}{!s.activa ? " · inactiva" : ""}</small></>) },
                  {
                    encabezado: "Cuenta del local",
                    celda: (s) => {
                      const a = acc.get(s.id)!;
                      if (a.local) return (<span className="cr-who"><b>{a.local.usuario || a.local.nombre}</b><Pill u={a.local} /></span>);
                      if (!s.activa || !puedeEditar) return <span className="ms-none">—</span>;
                      return (<button type="button" className="btn-out sm" onClick={(e) => nuevaDesde(e, "r-local", s.id)} onKeyDown={(e) => e.stopPropagation()}>Crear</button>);
                    },
                  },
                  {
                    encabezado: "Jefe de tienda",
                    celda: (s) => {
                      const a = acc.get(s.id)!;
                      if (a.jefe) return (<span className="cr-who"><b>{a.jefe.nombre}</b>{a.jefe.estado !== "activa" && <Pill u={a.jefe} />}</span>);
                      if (!s.activa || !puedeEditar) return <span className="ms-none">—</span>;
                      return (<button type="button" className="btn-out sm" onClick={(e) => nuevaDesde(e, "r-tienda", s.id)} onKeyDown={(e) => e.stopPropagation()}>Asignar</button>);
                    },
                  },
                  { encabezado: "Jefe de zona", clase: "c-zona", celda: (s) => { const a = acc.get(s.id)!; return a.zona.length ? a.zona.map((u) => u.nombre).join(", ") : <span className="ms-none">Sin jefe de zona</span>; } },
                ]}
                tarjeta={(s) => {
                  const a = acc.get(s.id)!;
                  return (
                    <>
                      <div className="ms-cd-h"><div><b>{s.nombre}</b><small>{s.comuna} · {s.region}</small></div></div>
                      <div className="ms-cd-m">
                        <div><span>Cuenta del local</span><b>{a.local ? est(a.local.estado)[1] : "Sin cuenta"}</b></div>
                        <div><span>Jefe de tienda</span><b>{a.jefe ? a.jefe.nombre.split(" ")[0] : "Sin asignar"}</b></div>
                        <div><span>Jefe de zona</span><b>{a.zona.length ? a.zona[0].nombre.split(" ")[0] : "—"}</b></div>
                      </div>
                    </>
                  );
                }}
              />
            )}
          </section>
        </div>
      )}

      {tab === "cuentas" && (
        <div className="cu-pane" role="tabpanel">
          <section className="card">
            <div className="ms-bar">
              <Buscador valor={q} onCambio={setQ} placeholder="Buscar persona, usuario, correo o tienda" etiqueta="Buscar cuenta" />
              <span className="ms-count">{filasC.length} {plural(filasC.length, "cuenta", "cuentas")}</span>
            </div>
            <div className="cr-tps" role="group" aria-label="Tipo de cuenta">
              {TIPOS.filter(([t]) => t !== "otro" || cnt("otro")).map(([t, l]) => (
                <button key={t} type="button" className="cr-tp" aria-pressed={tipo === t} onClick={() => setTipo(t)}>
                  {l}
                  <span>{cnt(t)}</span>
                </button>
              ))}
            </div>
            {!filasC.length ? (
              <div className="ms-empty"><b>No hay cuentas con esos criterios</b>Prueba con otra búsqueda o tipo.</div>
            ) : (
              <Lista
                filas={filasC}
                clave={(u) => u.id}
                onAbrir={(u) => setPanel({ t: "cuenta", id: u.id })}
                etiquetaFila={(u) => `Ver cuenta ${u.usuario || u.nombre}`}
                claseTabla="cr-tbl"
                columnas={[
                  { encabezado: "Cuenta", celda: (u) => (<div className="cu-who"><Avatar u={u} /><div><b>{u.usuario || u.nombre}{u.id === yoId && <span className="cl-flag">Tú</span>}</b><small>{u.correo}</small></div></div>) },
                  { encabezado: "Tipo", celda: (u) => rol.get(u.rolId)?.nombre ?? "—" },
                  { encabezado: "Ve", celda: (u) => ve(u) },
                  { encabezado: "Último ingreso", clase: "c-zona", celda: (u) => (u.ultimoIngreso ? cuandoTxt(u.ultimoIngreso) : <span className="ms-none">Nunca</span>) },
                  { encabezado: "Estado", celda: (u) => <Pill u={u} /> },
                ]}
                tarjeta={(u) => (
                  <>
                    <div className="ms-cd-h">
                      <div className="cu-who"><Avatar u={u} /><div><b>{u.usuario || u.nombre}</b><small>{rol.get(u.rolId)?.nombre ?? ""}</small></div></div>
                      <Pill u={u} />
                    </div>
                    <div className="ms-cd-m">
                      <div><span>Ve</span><b>{ve(u)}</b></div>
                      <div><span>Último ingreso</span><b>{u.ultimoIngreso ? dmy(deTexto(u.ultimoIngreso)) : "Nunca"}</b></div>
                    </div>
                  </>
                )}
              />
            )}
          </section>
        </div>
      )}

      {tab === "roles" && (
        <div className="cu-pane ms-grid" role="tabpanel" style={{ padding: 0, marginTop: 4 }}>
          {roles.map((r) => {
            const uso = cuentas.filter((u) => u.rolId === r.id).length;
            return (
              <section key={r.id} className="card cu-card" aria-labelledby={"rol-" + r.id} style={{ margin: 0 }}>
                <div className="cu-ch">
                  <div>
                    <h4 id={"rol-" + r.id}>{r.nombre}</h4>
                    <p>{ALC_TXT[r.alcance]} · {r.permisos.length} {plural(r.permisos.length, "permiso", "permisos")} · {uso} {plural(uso, "cuenta", "cuentas")}</p>
                  </div>
                  {r.base ? <Estado tono="prog">De DMC</Estado> : <Estado tono="cur">Propio</Estado>}
                </div>
                <p className="cu-desc">{r.descripcion}</p>
                <Permisos permisos={r.permisos} />
              </section>
            );
          })}
          <p className="tp-src" style={{ gridColumn: "1 / -1" }}>Los roles base son de Grupo DMC. Si necesitas ajustar los permisos de un rol para tu empresa, pídeselo a tu ejecutivo.</p>
        </div>
      )}

      <PanelCredencial
        panel={panel}
        setPanel={setPanel}
        cuentas={cuentas}
        roles={roles}
        tiendas={ordenadas}
        acceso={acceso}
        ve={ve}
        veTienda={veTienda}
        cuandoTxt={cuandoTxt}
        yoId={yoId}
        cliente={cliente}
        marca={marca}
        puedeEditar={puedeEditar}
        puedeRol={puedeEditar && puedeRol}
      />
    </main>
  );
}

function Permisos({ permisos }: { permisos: Permiso[] }) {
  const no = TODOS_P.filter(([k]) => !permisos.includes(k));
  return (
    <div className="cu-can">
      <div>
        <h5>Puede</h5>
        <ul>{TODOS_P.filter(([k]) => permisos.includes(k)).map(([k, l]) => (<li key={k} className="si"><IcCheck tam={13} />{l}</li>))}</ul>
      </div>
      {no.length > 0 && (
        <div>
          <h5>No puede</h5>
          <ul>{no.map(([k, l]) => (<li key={k} className="no"><IcQuitar tam={13} />{l}</li>))}</ul>
        </div>
      )}
    </div>
  );
}

// ── Panel lateral: tienda, cuenta o cuenta nueva ────────────────────────────
interface PropsPanel {
  panel: Panel | null;
  setPanel: (p: Panel | null) => void;
  cuentas: CuentaPortal[];
  roles: RolPortal[];
  tiendas: SucursalMini[];
  acceso: (s: SucursalMini) => { local?: CuentaPortal; jefe?: CuentaPortal; zona: CuentaPortal[]; adm: CuentaPortal[]; otros: CuentaPortal[] };
  ve: (u: CuentaPortal) => string;
  veTienda: (u: CuentaPortal, s: SucursalMini) => boolean;
  cuandoTxt: (f: string | null) => string;
  yoId: string;
  cliente: string;
  marca: string;
  puedeEditar: boolean;
  puedeRol: boolean;
}

function PanelCredencial(p: PropsPanel) {
  const { panel, setPanel } = p;
  const cerrar = () => setPanel(null);
  const rol = (id: string) => p.roles.find((r) => r.id === id);
  if (!panel) return null;

  if (panel.t === "tienda") {
    const s = p.tiendas.find((x) => x.id === panel.id);
    if (!s) return null;
    const a = p.acceso(s);
    const fila = (u: CuentaPortal, extra = "") => (
      <button key={u.id} type="button" className="cr-fila" onClick={() => setPanel({ t: "cuenta", id: u.id })}>
        <Avatar u={u} />
        <span><b>{u.usuario || u.nombre}</b><small>{u.correo}{extra}</small></span>
        <Pill u={u} />
      </button>
    );
    const crear = (r: string, titulo: string, texto: string) =>
      !s.activa ? <p className="vd-none">La tienda está inactiva.</p> : p.puedeEditar ? (
        <button type="button" className="cu-opt" style={{ marginTop: 10, width: "100%" }} onClick={() => setPanel({ t: "nueva", rol: r, tienda: s.id })}><b>{titulo}</b><small>{texto}</small></button>
      ) : <p className="vd-none">Sin cuenta todavía.</p>;
    return (
      <PanelLateral
        abierto
        onCerrar={cerrar}
        etiquetaCerrar="Cerrar tienda"
        avatar={<span className="cu-av loc" aria-hidden="true"><IcLocal /></span>}
        titulo={s.nombre}
        subtitulo={`${s.comuna} · ${s.region}${s.mall && normalizar(s.mall) !== normalizar(s.nombre) ? " · " + s.mall : ""}`}
        pie={(<><span className="sp" /><button type="button" className="btn-out" onClick={cerrar}>Cerrar</button></>)}
      >
        <p className="cr-intro">Quiénes pueden entrar al portal y ver esta tienda.</p>
        <section className="cu-card">
          <div className="cu-ch"><div><h4>Cuenta del local</h4><p>Una credencial compartida por el equipo de la tienda. Solo ve esta tienda.</p></div></div>
          {a.local ? fila(a.local, a.local.ultimoIngreso ? " · último ingreso " + p.cuandoTxt(a.local.ultimoIngreso).toLowerCase() : "") : crear("r-local", "+ Crear cuenta del local", "Te sugerimos el usuario y le entregas una contraseña temporal o una invitación al correo de la tienda.")}
        </section>
        <section className="cu-card">
          <div className="cu-ch"><div><h4>Jefe de tienda</h4><p>Solo tiene acceso a esta tienda.</p></div></div>
          {a.jefe ? fila(a.jefe) : crear("r-tienda", "+ Asignar jefe de tienda", "Crea su cuenta con acceso solo a esta tienda.")}
        </section>
        <section className="cu-card">
          <div className="cu-ch"><div><h4>Jefes de zona</h4><p>Ven esta tienda junto a otras de su zona.</p></div></div>
          {a.zona.length ? a.zona.map((u) => fila(u, " · " + p.ve(u))) : <p className="vd-none">Ningún jefe de zona ve esta tienda.</p>}
        </section>
        <section className="cu-card">
          <div className="cu-ch"><div><h4>Administradores{a.otros.length ? " y otros roles" : ""}</h4><p>Ven todas las tiendas.</p></div></div>
          {[...a.adm, ...a.otros].map((u) => fila(u, " · " + (rol(u.rolId)?.nombre ?? "")))}
        </section>
      </PanelLateral>
    );
  }

  if (panel.t === "cuenta") {
    const u = p.cuentas.find((x) => x.id === panel.id);
    if (!u) return null;
    return <PanelCuenta key={u.id} u={u} {...p} />;
  }
  return <NuevaCuenta key={panel.rol + panel.tienda} rolInicial={panel.rol} tiendaInicial={panel.tienda} {...p} />;
}

function PanelCuenta({ u, setPanel, roles, tiendas, ve, veTienda, cuandoTxt, yoId, puedeEditar, puedeRol }: PropsPanel & { u: CuentaPortal }) {
  const toast = useToast();
  const r = roles.find((x) => x.id === u.rolId);
  const alc = r?.alcance ?? "libre";
  const soyYo = u.id === yoId;
  const editable = puedeEditar && !soyYo;
  const [ed, setEd] = useState<"" | "rol" | "alc" | "datos">("");
  const [rolSel, setRolSel] = useState(u.rolId);
  const [alcT, setAlcT] = useState<"todo" | "regiones" | "sucursales">(alc === "una" ? "sucursales" : u.alcance.t);
  const [alcV, setAlcV] = useState<string[]>(u.alcance.v);
  const [nombre, setNombre] = useState(u.nombre);
  const [usuario, setUsuario] = useState(u.usuario ?? "");
  const [correo, setCorreo] = useState(u.correo);
  const [tel, setTel] = useState(u.telefono);
  const [err, setErr] = useState<Record<string, string>>({});
  const [clave, setClave] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const regiones = [...new Set(tiendas.map((s) => s.region))].sort((a, b) => a.localeCompare(b, "es"));
  const veLista = tiendas.filter((s) => veTienda(u, s));
  const loc = u.rolId === "r-local";
  const cerrar = () => setPanel(null);

  const correr = async (fn: () => Promise<{ ok: boolean; error?: string; campos?: Record<string, string>; datos?: unknown }>, exito?: string) => {
    setOcupado(true);
    const res = await fn();
    setOcupado(false);
    if (!res.ok) {
      setErr(res.campos ?? { general: res.error ?? "" });
      if (!res.campos) toast(res.error ?? "No se pudo guardar.");
      return null;
    }
    setErr({});
    if (exito) toast(exito);
    return res;
  };
  const guardar = async (c: CambiosCuenta) => {
    const res = await correr(() => actualizarCuenta(u.id, c));
    if (!res) return;
    const aviso = (res.datos as { aviso?: string } | undefined)?.aviso;
    if (aviso) toast(aviso);
    // Si el tipo nuevo exige elegir tiendas, se abre ese bloque.
    if (aviso?.startsWith("Ahora elige")) {
      setAlcT(aviso.includes("su tienda") ? "sucursales" : "regiones");
      setAlcV([]);
      setEd("alc");
    } else setEd("");
  };
  const estado: [string, string, string, React.ReactNode] =
    u.estado === "activa"
      ? ["ok", "Puede entrar al portal", u.ultimoIngreso ? `Último ingreso ${cuandoTxt(u.ultimoIngreso).toLowerCase()} (${dmy(deTexto(u.ultimoIngreso))}).` : "Todavía no ha ingresado.", null]
      : u.estado === "invitada"
        ? ["inv", "Aún no activa su cuenta", `Le enviamos una invitación a ${u.correo}.`, editable ? <button type="button" className="btn-out sm" onClick={() => correr(() => enviarEnlaceClave(u.id), "Invitación reenviada")}>Reenviar invitación</button> : null]
        : ["sus", "No puede entrar al portal", "La cuenta está suspendida.", editable ? <button type="button" className="btn-out sm" onClick={() => correr(() => reactivarCuenta(u.id), "Cuenta reactivada")}>Reactivar</button> : null];
  const btn = (e: typeof ed, t: string) => (editable && ed !== e ? (<button type="button" className="btn-out sm" onClick={() => { setEd(e); setErr({}); }}>{t}</button>) : null);
  const pie = (e: Exclude<typeof ed, "">, fn: () => void) => (
    <div className="cu-edf">
      <button type="button" className="btn-out sm" onClick={() => { setEd(""); setErr({}); }}>Cancelar</button>
      <button type="button" className="btn-pri sm" onClick={fn} disabled={ocupado} data-ok={e}>Guardar</button>
    </div>
  );
  const msg = (k: string) => (<p className="msg" id={"cr" + k + "Msg"} role={err[k] ? "alert" : undefined}>{err[k] ?? ""}</p>);
  // Enter en un campo de texto del bloque abierto lo guarda (prototipo: data-crok).
  const enter = (e: React.KeyboardEvent<HTMLElement>) => {
    const t = e.target as HTMLElement;
    if (e.key !== "Enter" || !ed || !t.matches("input.input") || ocupado) return;
    e.preventDefault();
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-ok="${ed}"]`)?.click();
  };
  const historial = u.bitacora.map((b, i) => [b, i] as const).sort((a, b) => b[0].fecha.localeCompare(a[0].fecha) || b[1] - a[1]).map((x) => x[0]).slice(0, 6);

  return (
    <PanelLateral
      abierto
      onCerrar={cerrar}
      etiquetaCerrar="Cerrar cuenta"
      avatar={<Avatar u={u} />}
      titulo={(<>{u.usuario || u.nombre}<Pill u={u} /></>)}
      subtitulo={`${r?.nombre ?? ""} · ${u.correo}`}
      pie={
        !editable ? (
          <><span className="sp" /><button type="button" className="btn-out" onClick={cerrar}>Cerrar</button></>
        ) : (
          <>
            <BotonConfirmar className="btn-out cu-danger" textoConfirmar="¿Eliminar? No se puede deshacer" onConfirmar={async () => { if (await correr(() => eliminarCuenta(u.id), `Cuenta ${u.usuario || u.nombre} eliminada`)) setPanel(null); }}>
              Eliminar
            </BotonConfirmar>
            <span className="sp" />
            {u.estado === "suspendida" ? (
              <button type="button" className="btn-out" onClick={() => correr(() => reactivarCuenta(u.id), "Cuenta reactivada")}>Reactivar</button>
            ) : (
              <BotonConfirmar className="btn-out cu-danger" textoConfirmar="¿Suspender? Toca de nuevo" onConfirmar={() => correr(() => suspenderCuenta(u.id), "Cuenta suspendida: ya no puede entrar")}>
                Suspender
              </BotonConfirmar>
            )}
          </>
        )
      }
    >
      <div className={"cu-state " + estado[0]}><i /><div><b>{estado[1]}</b><span>{estado[2]}</span></div>{estado[3]}</div>
      {soyYo && <p className="ed-note" style={{ marginTop: 12 }}><b>Es tu cuenta.</b> Tu rol y tus tiendas los cambia Grupo DMC. Tus datos y tu contraseña se cambian en Mi perfil.</p>}

      <section className="cu-card">
        <div className="cu-ch"><div><h4>Qué puede hacer</h4><p>Tipo: <b>{r?.nombre ?? "—"}</b></p></div>{puedeRol && btn("rol", "Cambiar tipo")}</div>
        {ed === "rol" ? (
          <>
            <div className="cu-radio" role="radiogroup" aria-label="Tipo de cuenta">
              {roles.filter((x) => x.id !== "r-adm" || u.rolId === "r-adm").map((x) => (
                <label key={x.id}><input type="radio" name="crRolR" value={x.id} checked={rolSel === x.id} onChange={() => setRolSel(x.id)} /><span><b>{x.nombre}</b><small>{x.descripcion} · {ALC_TXT[x.alcance]}</small></span></label>
              ))}
            </div>
            {pie("rol", () => guardar({ rol: rolSel }))}
          </>
        ) : (
          <>
            <p className="cu-desc">{r?.descripcion}</p>
            <Permisos permisos={r?.permisos ?? []} />
          </>
        )}
      </section>

      <section className="cu-card" onKeyDown={enter}>
        <div className="cu-ch"><div><h4>Qué tiendas ve</h4><p>{ALC_TXT[alc]}</p></div>{alc !== "todo" && btn("alc", "Cambiar")}</div>
        {ed === "alc" ? (
          <>
            {alc === "una" ? (
              <div className="fr" style={{ marginTop: 10 }}>
                <label htmlFor="crAlcUna">Tienda</label>
                <Selector className="input" id="crAlcUna" etiqueta="Tienda" valor={alcV[0] ?? ""} onCambio={(v) => setAlcV(v ? [v] : [])} describedBy="crgeneralMsg" placeholder="Elige la tienda" opciones={[{ valor: "", texto: "Elige la tienda" }, ...tiendas.filter((s) => s.activa).map((s) => ({ valor: s.id, texto: s.nombre }))]} />
              </div>
            ) : (
              <>
                <div className="cu-radio" role="radiogroup" aria-label="Qué tiendas ve">
                  {alc === "libre" && (<label><input type="radio" name="crAlcR" checked={alcT === "todo"} onChange={() => { setAlcT("todo"); setAlcV([]); }} /><span><b>Todas las tiendas</b><small>{tiendas.length} hoy, y las que se agreguen</small></span></label>)}
                  <label><input type="radio" name="crAlcR" checked={alcT === "regiones"} onChange={() => { setAlcT("regiones"); setAlcV([]); }} /><span><b>Por zona (regiones)</b><small>Incluye las tiendas nuevas de esas regiones</small></span></label>
                  <label><input type="radio" name="crAlcR" checked={alcT === "sucursales"} onChange={() => { setAlcT("sucursales"); setAlcV([]); }} /><span><b>Elegir tiendas una por una</b></span></label>
                </div>
                {alcT !== "todo" && (
                  <div className="cu-chk">
                    {(alcT === "regiones" ? regiones.map((g) => [g, g, tiendas.filter((s) => s.region === g).length] as const) : tiendas.map((s) => [s.id, s.nombre, null] as const)).map(([v, l, n]) => (
                      <label key={v}>
                        <input type="checkbox" checked={alcV.includes(v)} onChange={(e) => setAlcV((x) => (e.target.checked ? [...x, v] : x.filter((y) => y !== v)))} />
                        {l} {n != null && <small>{n}</small>}
                      </label>
                    ))}
                  </div>
                )}
              </>
            )}
            {msg("general")}
            {pie("alc", () => {
              if (alc === "una" && !alcV.length) return setErr({ general: "Elige la tienda." });
              if (alcT !== "todo" && !alcV.length) return setErr({ general: alcT === "regiones" ? "Marca al menos una región." : "Marca al menos una tienda." });
              guardar({ alcance: { t: alc === "una" ? "sucursales" : alcT, v: alcV } });
            })}
          </>
        ) : (
          <p className="cu-sum">
            <b>{ve(u)}</b>
            <span>{veLista.length === 1 ? `${veLista[0].comuna} · ${veLista[0].region}. Solo ve esta tienda.` : `${veLista.slice(0, 5).map((s) => s.nombre).join(", ")}${veLista.length > 5 ? ` y ${veLista.length - 5} más` : ""}.`}</span>
          </p>
        )}
      </section>

      <section className="cu-card" onKeyDown={enter}>
        <div className="cu-ch"><div><h4>{loc ? "Datos de la cuenta" : "Datos de contacto"}</h4></div>{btn("datos", "Editar")}</div>
        {ed === "datos" ? (
          <>
            <div className="cu-form">
              {loc ? (
                <div className="fr">
                  <label htmlFor="crFUsr">Usuario</label>
                  <input className={"input" + (err.usuario ? " err" : "")} id="crFUsr" value={usuario} maxLength={40} autoComplete="off" onChange={(e) => setUsuario(e.target.value)} aria-describedby="crusuarioMsg" />
                  <p className="pf-hint">Con este usuario o el correo entra el equipo de la tienda.</p>
                  {msg("usuario")}
                </div>
              ) : (
                <div className="fr">
                  <label htmlFor="crFNom">Nombre y apellido</label>
                  <input className={"input" + (err.nombre ? " err" : "")} id="crFNom" value={nombre} maxLength={80} autoComplete="off" onChange={(e) => setNombre(e.target.value)} aria-describedby="crnombreMsg" />
                  {msg("nombre")}
                </div>
              )}
              <div className="g2">
                <div className="fr">
                  <label htmlFor="crFMail">Correo{loc ? " de la tienda" : ""}</label>
                  <input className={"input" + (err.correo ? " err" : "")} id="crFMail" type="email" value={correo} maxLength={120} autoComplete="off" onChange={(e) => setCorreo(e.target.value)} aria-describedby="crcorreoMsg" />
                  {msg("correo")}
                </div>
                <div className="fr">
                  <label htmlFor="crtelefono">Teléfono <span className="pf-opt">(opcional)</span></label>
                  <CampoTelefono id="crtelefono" valor={tel} onCambio={setTel} error={err.telefono} />
                  {msg("telefono")}
                </div>
              </div>
            </div>
            {pie("datos", () => guardar({ datos: { nombre, usuario, correo, telefono: tel } }))}
          </>
        ) : (
          <dl className="cu-dl">
            {u.usuario ? <div><dt>Usuario</dt><dd>{u.usuario}</dd></div> : <div><dt>Nombre</dt><dd>{u.nombre}</dd></div>}
            <div><dt>Correo</dt><dd>{u.correo}</dd></div>
            <div><dt>Teléfono</dt><dd>{u.telefono ? "+56 " + u.telefono : <span className="ms-none">Sin teléfono</span>}</dd></div>
            <div><dt>Creada</dt><dd>{dmy(deTexto(u.creada))} por {u.creadaPorDmc ? "Grupo DMC" : u.creadaPor}</dd></div>
          </dl>
        )}
      </section>

      {editable && (
        <section className="cu-card">
          <div className="cu-ch"><div><h4>Contraseña</h4><p>Por seguridad, la contraseña actual nunca se muestra.</p></div></div>
          <div className="cu-opts">
            {u.estado === "invitada" ? (
              <button type="button" className="cu-opt" onClick={() => correr(() => enviarEnlaceClave(u.id), "Invitación reenviada")}><b>Reenviar invitación</b><small>Recibe de nuevo el correo para crear su contraseña.</small></button>
            ) : (
              <button type="button" className="cu-opt" onClick={() => correr(() => enviarEnlaceClave(u.id), `Enlace enviado a ${u.correo}`)}><b>Enviar enlace al correo</b><small>{loc ? "Llega al correo de la tienda, válido por 24 horas." : "Válido por 24 horas para crear una nueva. Recomendado."}</small></button>
            )}
            <button
              type="button"
              className="cu-opt"
              onClick={async () => {
                const res = await correr(() => generarClaveTemporal(u.id));
                if (res) setClave((res.datos as { clave: string }).clave);
              }}
            >
              <b>Generar contraseña temporal</b>
              <small>Se muestra una sola vez para que la entregues. Deberá cambiarla al entrar.</small>
            </button>
          </div>
          {clave && <ClaveUnaVez clave={clave} quien={u.usuario || u.nombre} ocultable />}
        </section>
      )}

      <section className="cu-card">
        <div className="cu-ch"><div><h4>Historial</h4></div></div>
        <ol className="cu-hist">
          {historial.map((b, i) => (<li key={i}><span>{b.texto}</span><small>{b.fecha ? dmy(deTexto(b.fecha)) : ""}</small></li>))}
        </ol>
      </section>
    </PanelLateral>
  );
}

function NuevaCuenta({ rolInicial, tiendaInicial, setPanel, roles, tiendas, cliente, marca }: PropsPanel & { rolInicial: string; tiendaInicial: string }) {
  const toast = useToast();
  const activas = tiendas.filter((s) => s.activa);
  const regiones = [...new Set(activas.map((s) => s.region))].sort((a, b) => a.localeCompare(b, "es"));
  const [rol, setRol] = useState(rolInicial);
  const r = roles.find((x) => x.id === rol);
  const alc = r?.alcance ?? "libre";
  const loc = rol === "r-local";
  const sugerir = (sid: string) => {
    const s = activas.find((x) => x.id === sid);
    const sl = s ? slugLocal(s.nombre) : "";
    return { usuario: sl ? `${marca}.${sl}` : "", correo: sl ? `${sl}@tiendas.${marca}.cl` : "" };
  };
  const [tienda, setTienda] = useState(tiendaInicial);
  const [regs, setRegs] = useState<string[]>([]);
  const [usuario, setUsuario] = useState(loc ? sugerir(tiendaInicial).usuario : "");
  const [nombre, setNombre] = useState("");
  const [correo, setCorreo] = useState(loc ? sugerir(tiendaInicial).correo : "");
  const [tel, setTel] = useState("");
  const [entrega, setEntrega] = useState<"inv" | "tmp">(loc ? "tmp" : "inv");
  const [err, setErr] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const [creada, setCreada] = useState<{ id: string; clave: string; quien: string } | null>(null);
  const cerrar = () => setPanel(null);
  const msg = (k: string) => (<p className="msg" id={"crN" + k + "Msg"} role={err[k] ? "alert" : undefined}>{err[k] ?? ""}</p>);

  const elegirRol = (id: string) => {
    setRol(id);
    setErr({});
    const esLoc = id === "r-local";
    setEntrega(esLoc ? "tmp" : "inv");
    if (esLoc) {
      const sg = sugerir(tienda);
      setUsuario(sg.usuario);
      setCorreo(sg.correo);
    } else if (rol === "r-local") {
      setUsuario("");
      setCorreo("");
    }
  };
  const elegirTienda = (id: string) => {
    setTienda(id);
    setErr((e) => ({ ...e, tienda: "" }));
    if (loc) {
      const sg = sugerir(id);
      setUsuario(sg.usuario);
      setCorreo(sg.correo);
    }
  };
  const crear = async () => {
    setOcupado(true);
    const res = await crearCuenta({ rol, tienda: alc === "una" ? tienda : undefined, regiones: alc !== "una" && alc !== "todo" ? regs : undefined, usuario, nombre, correo, telefono: tel, entrega });
    setOcupado(false);
    if (!res.ok) {
      setErr(res.campos ?? {});
      toast(res.error);
      return;
    }
    if (res.datos.claveTemporal) {
      toast("Cuenta creada");
      setCreada({ id: res.datos.id, clave: res.datos.claveTemporal, quien: loc ? usuario : nombre });
    } else {
      toast(`Invitación enviada a ${correo.trim().toLowerCase()}`);
      setPanel({ t: "cuenta", id: res.datos.id });
    }
  };

  if (creada) {
    return (
      <PanelLateral
        abierto
        onCerrar={cerrar}
        etiquetaCerrar="Cerrar"
        avatar={<span className="cu-av" aria-hidden="true">+</span>}
        titulo="Cuenta creada"
        subtitulo={creada.quien}
        pie={(<><button type="button" className="btn-out" onClick={() => setPanel({ t: "cuenta", id: creada.id })}>Ver la cuenta</button><span className="sp" /><button type="button" className="btn-pri" onClick={cerrar}>Listo</button></>)}
      >
        <div className="cu-state ok"><i /><div><b>Ya puede entrar al portal</b><span>Entrégale esta contraseña temporal. Al entrar deberá crear la suya.</span></div></div>
        <ClaveUnaVez clave={creada.clave} quien={creada.quien} ocultable />
      </PanelLateral>
    );
  }

  return (
    <PanelLateral
      abierto
      onCerrar={cerrar}
      etiquetaCerrar="Cerrar cuenta nueva"
      avatar={<span className="cu-av" aria-hidden="true">+</span>}
      titulo="Nueva cuenta"
      subtitulo={`Acceso al portal para tu equipo de ${cliente}`}
      pie={(<><button type="button" className="btn-out" onClick={cerrar}>Cancelar</button><span className="sp" /><button type="button" className="btn-pri" onClick={crear} disabled={ocupado}>{ocupado ? "Creando…" : "Crear cuenta"}</button></>)}
    >
      <div className="cu-form" style={{ paddingTop: 16 }}>
        <div className="fr">
          <label id="crNRolL">Tipo de cuenta</label>
          <div className="cr-tipos" role="radiogroup" aria-labelledby="crNRolL">
            {roles.filter((x) => x.id !== "r-adm").map((x) => (
              <label key={x.id}><input type="radio" name="crNRol" value={x.id} checked={rol === x.id} onChange={() => elegirRol(x.id)} /><span><b>{x.nombre}</b><small>{x.descripcion}</small></span></label>
            ))}
          </div>
        </div>
        {alc === "una" ? (
          <div className="fr">
            <label htmlFor="crNSuc">Tienda</label>
            <Selector className={"input" + (err.tienda ? " err" : "")} id="crNSuc" etiqueta="Tienda" invalido={!!err.tienda} valor={tienda} onCambio={elegirTienda} describedBy="crNtiendaMsg" placeholder="Elige la tienda" opciones={[{ valor: "", texto: "Elige la tienda" }, ...activas.map((s) => ({ valor: s.id, texto: s.nombre }))]} />
            {msg("tienda")}
          </div>
        ) : alc === "todo" ? (
          <p className="ed-note">Verá todas las tiendas.</p>
        ) : (
          <div className="fr">
            <label id="crNRegL">Regiones que ve</label>
            <div className="cu-chk" role="group" aria-labelledby="crNRegL">
              {regiones.map((g) => (
                <label key={g}><input type="checkbox" checked={regs.includes(g)} onChange={(e) => { setRegs((x) => (e.target.checked ? [...x, g] : x.filter((y) => y !== g))); setErr((x) => ({ ...x, regiones: "" })); }} />{g} <small>{activas.filter((s) => s.region === g).length}</small></label>
              ))}
            </div>
            <p className="pf-hint">Puedes ajustar tienda por tienda después.</p>
            {msg("regiones")}
          </div>
        )}
        {loc ? (
          <div className="g2">
            <div className="fr">
              <label htmlFor="crNUsr">Usuario</label>
              <input className={"input" + (err.usuario ? " err" : "")} id="crNUsr" value={usuario} maxLength={40} autoComplete="off" onChange={(e) => setUsuario(e.target.value)} aria-describedby="crNusuarioMsg" />
              {msg("usuario")}
            </div>
            <div className="fr">
              <label htmlFor="crNMail">Correo de la tienda</label>
              <input className={"input" + (err.correo ? " err" : "")} id="crNMail" type="email" value={correo} maxLength={120} autoComplete="off" onChange={(e) => setCorreo(e.target.value)} aria-describedby="crNcorreoMsg" />
              {msg("correo")}
            </div>
          </div>
        ) : (
          <>
            <div className="g2">
              <div className="fr">
                <label htmlFor="crNNom">Nombre y apellido</label>
                <input className={"input" + (err.nombre ? " err" : "")} id="crNNom" value={nombre} maxLength={80} autoComplete="off" onChange={(e) => setNombre(e.target.value)} aria-describedby="crNnombreMsg" />
                {msg("nombre")}
              </div>
              <div className="fr">
                <label htmlFor="crNMail">Correo</label>
                <input className={"input" + (err.correo ? " err" : "")} id="crNMail" type="email" value={correo} maxLength={120} autoComplete="off" onChange={(e) => setCorreo(e.target.value)} aria-describedby="crNcorreoMsg" />
                {msg("correo")}
              </div>
            </div>
            <div className="fr">
              <label htmlFor="crNtelefono">Teléfono <span className="pf-opt">(opcional)</span></label>
              <CampoTelefono id="crNtelefono" valor={tel} onCambio={setTel} error={err.telefono} />
              {msg("telefono")}
            </div>
          </>
        )}
        <div className="fr">
          <label id="crNEntL">Cómo entregas el acceso</label>
          <div className="cu-radio" role="radiogroup" aria-labelledby="crNEntL">
            <label><input type="radio" name="crNEnt" checked={entrega === "inv"} onChange={() => setEntrega("inv")} /><span><b>Enviar invitación por correo</b><small>Recibe un enlace para crear su propia contraseña.</small></span></label>
            <label><input type="radio" name="crNEnt" checked={entrega === "tmp"} onChange={() => setEntrega("tmp")} /><span><b>Generar contraseña temporal</b><small>Se muestra una sola vez para que la entregues. Deberá cambiarla al entrar.</small></span></label>
          </div>
        </div>
      </div>
    </PanelLateral>
  );
}
