"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useIrA } from "@/components/shell/Shell";
import { Buscador, Chips, EstadoVacio, MenuFiltros, Orden } from "@/components/ui/Barra";
import { IcDescargar } from "@/components/ui/Iconos";
import { Kpis, type DefKpi } from "@/components/ui/Kpis";
import { Lista } from "@/components/ui/Lista";
import { Paginacion, paginar } from "@/components/ui/Paginacion";
import { PanelLateral } from "@/components/ui/PanelLateral";
import { Selector } from "@/components/ui/Selector";
import { useToast } from "@/components/ui/Toast";
import type { MallAdm } from "@/lib/datos/contratos/modulos";
import { normalizar, plural } from "@/lib/datos/reglas/texto";
import { AvatarCliente, cmp, descargarCsv, fechaCorta, fechaDe, MenuMall, PillMall, PillSucursal, ProblemasPill, useAdmin } from "../comun";

// Malls (prototipo: data-view="adm-malls", renderML y mlSheet): KPIs, buscador
// por mall, dirección o comuna, filtros (región, comuna y estado), orden, chips,
// tabla ↔ tarjetas, panel con sus clientes y tiendas (las con problemas primero),
// y crear o editar en un modal. Un mall tiene una sola dirección, que heredan sus sucursales.

const F0 = { k: "", q: "", reg: "", com: "", est: "", orden: "nombre:1", pagina: 1, por: 20 };
let memo = { ...F0 };

export function Malls({ idInicial }: { idInicial: string | null }) {
  const a = useAdmin();
  const router = useRouter();
  const toast = useToast();
  const { malls, sucursales, hoy } = a.datos;
  const [f, setF] = useState(memo);
  const [abierto, setAbierto] = useState<{ id: string; lista: string[] } | null>(idInicial ? { id: idInicial, lista: [idInicial] } : null);
  useEffect(() => {
    memo = f;
  }, [f]);
  useEffect(() => {
    if (idInicial) setAbierto({ id: idInicial, lista: [idInicial] });
  }, [idInicial]);
  const cambia = (x: Partial<typeof F0>, pagina = true) => setF((y) => ({ ...y, ...x, ...(pagina ? { pagina: 1 } : {}) }));

  const kpis: (DefKpi & { f: (m: MallAdm) => boolean })[] = [
    { clave: "activos", etiqueta: "Malls activos", color: "var(--green)", f: (m) => m.estado === "activo", valor: 0, sub: (() => { const n = malls.filter((m) => m.estado !== "activo").length; return `${n} ${plural(n, "inactivo", "inactivos")}`; })() },
    { clave: "consuc", etiqueta: "Con sucursales de clientes", color: "var(--purple)", f: (m) => m.sucursales.length > 0, valor: 0, sub: `${sucursales.filter((s) => s.mallId).length} sucursales en malls` },
    { clave: "sinsuc", etiqueta: "Sin sucursales", color: "var(--grey)", f: (m) => !m.sucursales.length, valor: 0, sub: "Registrados, sin clientes hoy" },
    { clave: "prob", etiqueta: "Con problemas abiertos", color: "var(--red)", f: (m) => m.problemas > 0, valor: 0, alerta: true, sub: (() => { const n = malls.reduce((x, m) => x + m.problemas, 0); return `${n} ${plural(n, "problema", "problemas")} en sus sucursales`; })() },
  ];
  kpis.forEach((k) => (k.valor = malls.filter(k.f).length));
  const kf = kpis.find((k) => k.clave === f.k);
  const q = normalizar(f.q.trim());
  const filas = malls
    .filter((m) => (!kf || kf.f(m)) && (!f.reg || m.region === f.reg) && (!f.com || m.comuna === f.com) && (!f.est || m.estado === f.est) && (!q || normalizar([m.nombre, m.direccion, m.comuna, m.region, ...(m.alias ?? [])].join(" ")).includes(q)))
    .sort((x, y) => {
      const [k, dd] = f.orden.split(":");
      const dir = Number(dd);
      let r = 0;
      if (k === "suc") r = x.sucursales.length - y.sucursales.length;
      else if (k === "cli") r = x.clientes.length - y.clientes.length;
      else if (k === "prob") r = x.problemas - y.problemas;
      else if (k === "reg") r = cmp(x.region, y.region);
      return k === "nombre" ? cmp(x.nombre, y.nombre) * dir : r * dir || cmp(x.nombre, y.nombre);
    });
  const pg = paginar(filas, f.pagina, f.por);
  const maxS = Math.max(1, ...malls.map((m) => m.sucursales.length));
  const regs = [...new Set(malls.map((m) => m.region))].sort(cmp);
  const coms = [...new Set(malls.filter((m) => !f.reg || m.region === f.reg).map((m) => m.comuna))].sort(cmp);
  const chips = [
    ...(kf ? [{ clave: "k", texto: kf.etiqueta }] : []),
    ...(f.reg ? [{ clave: "reg", texto: f.reg }] : []),
    ...(f.com ? [{ clave: "com", texto: f.com }] : []),
    ...(f.est ? [{ clave: "est", texto: f.est === "activo" ? "Activos" : "Inactivos" }] : []),
  ];
  const limpiar = () => cambia({ k: "", q: "", reg: "", com: "", est: "" });
  const abrir = (m: MallAdm) => setAbierto({ id: m.id, lista: filas.map((x) => x.id) });
  const menu = (m: MallAdm) => (
    <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <MenuMall m={m} onVer={() => abrir(m)} />
    </span>
  );
  const pila = (m: MallAdm) =>
    m.clientes.length ? (
      <span className="ml-stack">
        {m.clientes.slice(0, 3).map((id) => { const c = a.cli(id); return c ? <AvatarCliente key={id} c={c} tip /> : null; })}
        <em>{m.clientes.length} {plural(m.clientes.length, "cliente", "clientes")}</em>
      </span>
    ) : (
      <span className="ms-none">Sin clientes</span>
    );
  const act = malls.filter((m) => m.estado === "activo").length;
  const panel = abierto ? a.mall(abierto.id) : undefined;
  const sel = (id: string, etiqueta: string, valor: string, todos: string, opciones: [string, string][], onCambio: (v: string) => void) => (
    <>
      <label className="ms-fl" htmlFor={id}>{etiqueta}</label>
      <Selector id={id} etiqueta={etiqueta} className={valor ? "on" : undefined} valor={valor} onCambio={onCambio} placeholder={todos} opciones={[{ valor: "", texto: todos }, ...opciones.map(([v, l]) => ({ valor: v, texto: l }))]} />
    </>
  );

  return (
    <main className="pc-main">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">Malls</h2>
          <p className="pc-sub ms-lead">{act} malls activos · {kpis[1].valor} con sucursales de clientes.</p>
        </div>
        <div className="ed-hb">
          <button type="button" className="btn-out ms-btn" onClick={() => descargarCsv(`malls-${fechaCorta(hoy).replace(/\//g, "-")}.csv`, ["Mall", "Dirección", "Comuna", "Región", "Sucursales", "Clientes", "Problemas abiertos", "Estado"], filas.map((m) => [m.nombre, m.direccion ?? "", m.comuna, m.region, m.sucursales.length, m.clientes.length, m.problemas, m.estado]), toast)}>
            <IcDescargar />Exportar CSV
          </button>
          {/* API: GET /admin/malls.csv */}
          <button type="button" className="btn-pri ms-btn" onClick={() => a.editarMall(null)}>+ Nuevo mall</button>
        </div>
      </div>
      <Kpis kpis={kpis} activo={f.k || null} onElegir={(k) => cambia({ k: k ?? "" })} etiqueta="Resumen de malls" />
      <section className="card">
        <div className="ms-bar">
          <Buscador valor={f.q} onCambio={(v) => cambia({ q: v })} placeholder="Buscar mall, dirección o comuna" etiqueta="Buscar mall" />
          <span className="ms-count">{filas.length} {plural(filas.length, "mall", "malls")}</span>
          <MenuFiltros cantidad={[f.reg, f.com, f.est].filter(Boolean).length} etiqueta="Filtros de malls" onLimpiar={() => cambia({ reg: "", com: "", est: "" })}>
            {sel("mlReg", "Región", f.reg, "Todas las regiones", regs.map((r) => [r, r]), (v) => cambia({ reg: v, com: "" }))}
            {sel("mlCom", "Comuna", f.com, "Todas las comunas", coms.map((c) => [c, c]), (v) => cambia({ com: v }))}
            {sel("mlEst", "Estado", f.est, "Todos", [["activo", "Activo"], ["inactivo", "Inactivo"]], (v) => cambia({ est: v }))}
          </MenuFiltros>
          <Orden valor={f.orden} onCambio={(v) => cambia({ orden: v })} opciones={[["nombre:1", "Nombre (A–Z)"], ["suc:-1", "Más sucursales"], ["cli:-1", "Más clientes"], ["prob:-1", "Más problemas"], ["reg:1", "Región (A–Z)"]]} />
        </div>
        <Chips chips={chips} onQuitar={(k) => cambia({ [k]: "" })} onLimpiar={limpiar} />
        {filas.length ? (
          <Lista
            filas={pg.visibles}
            clave={(m) => m.id}
            onAbrir={abrir}
            etiquetaFila={(m) => `Ver detalle de ${m.nombre}`}
            claseTabla="ml-tbl"
            flecha={false}
            columnas={[
              { encabezado: "Mall", celda: (m) => <><b>{m.nombre}</b><span className="ml-dir">{m.direccion ?? <span className="ms-dash">Sin dirección registrada</span>}</span></> },
              { encabezado: "Comuna", celda: (m) => <><span>{m.comuna}</span><small>{m.region}</small></> },
              { encabezado: "Sucursales", celda: (m) => <div className="cl-suc"><b>{m.sucursales.length}</b><span className="bar"><i style={{ width: `${((m.sucursales.length / maxS) * 100).toFixed(1)}%` }} /></span></div> },
              { encabezado: "Clientes", clase: "c-cli", celda: pila },
              { encabezado: "Problemas", celda: (m) => <ProblemasPill n={m.problemas} /> },
              { encabezado: "Estado", celda: (m) => <PillMall m={m} /> },
              { encabezado: "Acciones", oculto: true, celda: menu },
            ]}
            tarjeta={(m) => (
              <>
                <div className="ms-cd-h">
                  <div><b>{m.nombre}</b><small>{[m.comuna, m.region && m.region !== "—" ? m.region : ""].filter(Boolean).join(", ")}</small></div>
                  <span className="ed-r"><PillMall m={m} />{menu(m)}</span>
                </div>
                <div className="ms-cd-m">
                  <div><span>Sucursales</span><b>{m.sucursales.length}</b></div>
                  <div><span>Clientes</span><b>{m.clientes.length}</b></div>
                  <div><span>Problemas</span><b className={m.problemas ? "has" : undefined}>{m.problemas}</b></div>
                </div>
              </>
            )}
          />
        ) : (
          malls.length ? <EstadoVacio titulo="No hay malls con esos criterios" onLimpiar={limpiar} /> : <EstadoVacio titulo="Aún no hay malls">Crea el primero con «+ Nuevo mall».</EstadoVacio>
        )}
        <Paginacion total={filas.length} pagina={pg.pagina} porPagina={f.por} onPagina={(p) => cambia({ pagina: p }, false)} onPorPagina={(n) => cambia({ por: n })} />
      </section>
      {panel && (
        <PanelMall
          m={panel}
          lista={abierto!.lista}
          onMover={(id) => setAbierto({ id, lista: abierto!.lista })}
          onCerrar={() => {
            setAbierto(null);
            if (location.search.includes("id=")) router.replace("/panel/malls", { scroll: false });
          }}
        />
      )}
    </main>
  );
}

function PanelMall({ m, lista, onMover, onCerrar }: { m: MallAdm; lista: string[]; onMover: (id: string) => void; onCerrar: () => void }) {
  const a = useAdmin();
  const router = useRouter();
  const ir = useIrA();
  const anio = a.datos.hoy.slice(0, 4);
  const i = lista.indexOf(m.id);
  const sucs = m.sucursales.map((id) => a.suc(id)!).filter(Boolean);
  const porCli = m.clientes
    .map((id) => [a.cli(id)!, sucs.filter((s) => s.clienteId === id)] as const)
    .filter(([c]) => c)
    .sort((x, y) => y[1].length - x[1].length || cmp(x[0].nombre, y[0].nombre));
  // Las tiendas con problemas primero.
  const orden = sucs.slice().sort((x, y) => y.problemas.length - x.problemas.length || cmp(a.cli(x.clienteId)?.nombre ?? "", a.cli(y.clienteId)?.nombre ?? ""));
  const conPb = orden.filter((s) => s.problemas.length);
  const mapa = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(`${m.direccion ? m.direccion + ", " : m.nombre + ", "}${m.comuna}, Chile`);
  return (
    <PanelLateral
      abierto
      onCerrar={onCerrar}
      titulo={<>{m.nombre}<PillMall m={m} /></>}
      subtitulo={[m.direccion, [m.comuna, m.region && m.region !== "—" ? m.region : ""].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}
      etiquetaCerrar="Cerrar detalle"
      anterior={{ onClick: () => onMover(lista[i - 1]), deshabilitado: i <= 0, etiqueta: "Mall anterior" }}
      siguiente={{ onClick: () => onMover(lista[i + 1]), deshabilitado: i < 0 || i >= lista.length - 1, etiqueta: "Mall siguiente" }}
      accionesCabecera={<MenuMall m={m} enPanel clase="pc-ib ed-shkb" />}
      pie={
        <>
          <a className="btn-out" href={mapa} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6 }}>Ver en el mapa</a>
          <button type="button" className="btn-out" disabled={!sucs.length} onClick={() => ir(`/panel/visitas?mall=${m.id}`)}>Ver visitas</button>
          <button type="button" className="btn-pri" disabled={!sucs.length} onClick={() => { onCerrar(); router.push(`/panel/sucursales?mall=${m.id}`); }}>Ver sus sucursales</button>
        </>
      }
    >
      <div className="vs-facts">
        <div><span>Sucursales</span><b>{sucs.length}</b></div>
        <div><span>Clientes</span><b>{m.clientes.length}</b></div>
        <div><span>Problemas</span><b style={m.problemas ? { color: "var(--red)" } : undefined}>{m.problemas}</b></div>
        <div><span>Visitas {anio}</span><b>{m.visitasAnio}</b></div>
      </div>
      <section className="vs-sec">
        <h3><i>1</i>Clientes en el mall<em>{m.clientes.length || ""}</em></h3>
        {porCli.length ? (
          porCli.map(([c, ss]) => {
            const mk = [...new Set(ss.map((s) => s.marca))];
            return (
              <button key={c.id} type="button" className="ml-li" onClick={() => { onCerrar(); router.push(`/panel/clientes/${c.id}`); }}>
                <AvatarCliente c={c} />
                <span><b>{c.nombre}</b>{mk.filter(Boolean).length > 0 && (mk.length > 1 || mk[0] !== c.nombre) && <small>{mk.filter(Boolean).join(", ")}</small>}</span>
                <span className="n">{ss.length} {plural(ss.length, "local", "locales")}</span>
              </button>
            );
          })
        ) : (
          <span className="vs-none">Ningún cliente tiene sucursales en este mall.</span>
        )}
      </section>
      {orden.length > 0 && (
        <section className="vs-sec">
          <h3><i>2</i>Sucursales<em>{orden.length}</em></h3>
          {orden.map((s) => {
            const c = a.cli(s.clienteId);
            return (
              <button key={s.id} type="button" className="ml-li" onClick={() => a.verSucursal(s.id, orden.map((x) => x.id))}>
                <AvatarCliente c={c ?? { nombre: s.nombre, logo: null }} />
                <span><b>{c ? c.nombre + ((c.marcas ?? []).length > 1 ? " · " + s.marca : "") : s.nombre}</b><small>{fechaDe(s.ultimaVisita) ? "Última visita " + fechaCorta(s.ultimaVisita) : "Sin visitas"}{s.codigo ? " · " + s.codigo : ""}</small></span>
                {s.problemas.length ? <span className="as-pb">{s.problemas.length}</span> : <PillSucursal s={s} />}
              </button>
            );
          })}
          {conPb.length > 0 && (
            // «Tiendas con problemas» filtrada por este mall (/panel/problemas?mall=).
            <button type="button" className="ad-more" onClick={() => { onCerrar(); ir(`/panel/problemas?mall=${encodeURIComponent(m.id)}`); }}>Ver en «Tiendas con problemas» ({conPb.length})</button>
          )}
        </section>
      )}
      <section className="vs-sec">
        <h3><i>{orden.length ? 3 : 2}</i>Ubicación</h3>
        <dl className="ms-dl">
          <div><dt>Dirección</dt><dd>{m.direccion ?? <span className="ms-dash">Sin dirección registrada</span>}</dd></div>
          <div><dt>Comuna</dt><dd>{m.comuna || "—"}</dd></div>
          <div><dt>Región</dt><dd>{m.region || "—"}</dd></div>
        </dl>
        {(m.alias ?? []).length > 0 && <p className="ml-merge">También aparece escrito como: <b>{m.alias.join(", ")}</b>. Se unió aquí para no duplicar el mall.</p>}
      </section>
    </PanelLateral>
  );
}
