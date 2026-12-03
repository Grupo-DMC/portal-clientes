"use client";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Buscador, Chips, EstadoVacio, MenuFiltros } from "@/components/ui/Barra";
import { SelectorFechas, textoRango, type Atajo } from "@/components/ui/Fechas";
import { IcAbajo, IcBuscar, IcCalendario, IcDer, IcIr } from "@/components/ui/Iconos";
import { useMedia } from "@/components/ui/Menus";
import { paginar, Paginacion } from "@/components/ui/Paginacion";
import { Selector, SelectorMultiple } from "@/components/ui/Selector";
import type { Sucursal } from "@/lib/datos/contratos/modulos";
import { aFecha, deTexto, dmy, hhmm, MESES_L } from "@/lib/datos/reglas/fechas";
import { claveMall, nombreLocal, normalizar, plural } from "@/lib/datos/reglas/texto";
import { aLista, comunasVigentes, enZonas, opcionesComuna, opcionesRegion } from "@/lib/datos/reglas/zonas";
import { CargandoSeccion } from "../EstadosCarga";
import { DiaChip, estadoVisita } from "./comun";
import { guardarNavVisitas } from "./navegacion";

// Visitas del cliente (prototipo: VS, vsBase, vsRows, vsOptions, renderVS,
// calendario de rango y vsSp*). Las visitas y sucursales llegan ya filtradas
// por cliente y alcance. Los filtros quedan en la sesión del navegador, como el
// estado global del prototipo: al volver desde el detalle se ven igual.

export interface VisitaFila {
  folio: string;
  fecha: string;
  sucursalId: string;
  motivo: string;
  inicio: number;
  termino: number;
  tecnico: { id: string; nombre: string };
  ayudante: { id: string; nombre: string } | null;
  problemas: number;
}

interface Props {
  hoy: string;
  marcasCliente: string[];
  visitas: VisitaFila[];
  sucursales: Sucursal[];
  /** ?sucursal= (desde «Ver sus visitas» de Mis sucursales): limpia los filtros y deja solo esa sucursal. */
  sucursalInicial: string | null;
}

interface Estado {
  prob: boolean;
  q: string;
  suc: string;
  tec: string;
  reg: string[];
  com: string[];
  mall: string;
  desde: string | null;
  hasta: string | null;
  pagina: number;
  porPagina: number;
}
const VS0: Estado = { prob: false, q: "", suc: "", tec: "", reg: [], com: [], mall: "", desde: null, hasta: null, pagina: 1, porPagina: 20 };
const CLAVE = "dmc-portal-visitas";
const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export function Visitas({ hoy: hoyTxt, marcasCliente, visitas, sucursales, sucursalInicial }: Props) {
  const router = useRouter();
  const hoy = useMemo(() => deTexto(hoyTxt), [hoyTxt]);
  const marcas = useMemo(() => [...new Set([...marcasCliente, ...sucursales.map((s) => s.marca)])], [marcasCliente, sucursales]);
  const sucPorId = useMemo(() => new Map(sucursales.map((s) => [s.id, s])), [sucursales]);
  const local = (s: Sucursal | undefined) => (s ? nombreLocal(s.nombre, marcas) : "—");
  const chico = useMedia("(max-width:820px)");

  // ── Estado (persistido en sessionStorage) ──
  const [vs, setVs] = useState<Estado>(VS0);
  const [listo, setListo] = useState(false);
  // Los filtros guardados se leen antes de pintar (useLayoutEffect): al navegar dentro
  // del portal no se ve la lista sin filtrar y luego el salto. En una carga completa,
  // el HTML del servidor muestra el esqueleto hasta leerlos (no conoce la sesión del navegador).
  useLayoutEffect(() => {
    let e: Estado = VS0;
    try {
      const g = JSON.parse(sessionStorage.getItem(CLAVE) || "null");
      if (g && typeof g === "object") e = { ...VS0, ...g, reg: aLista(g.reg), com: aLista(g.com) };
    } catch {}
    if (sucursalInicial) {
      // Prototipo («Ver sus visitas»): Object.assign(VS, VS0, {per, suc}).
      e = { ...VS0, porPagina: e.porPagina, suc: sucPorId.has(sucursalInicial) ? sucursalInicial : "" };
      const u = new URL(window.location.href);
      u.searchParams.delete("sucursal");
      window.history.replaceState(null, "", u.pathname + u.search);
    }
    setVs(e);
    setListo(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al entrar a la vista
  }, []);
  useEffect(() => {
    if (listo) sessionStorage.setItem(CLAVE, JSON.stringify(vs));
  }, [vs, listo]);
  const cambiar = (c: Partial<Estado>) => setVs((x) => ({ ...x, pagina: 1, ...c }));

  // ── Opciones de los filtros (vsOptions): solo sucursales con visitas, en cascada ──
  const conV = useMemo(() => [...new Set(visitas.map((v) => v.sucursalId))].map((id) => sucPorId.get(id)).filter((s): s is Sucursal => !!s), [visitas, sucPorId]);
  const regiones = opcionesRegion(conV);
  const reg = vs.reg.filter((r) => regiones.some((o) => o.valor === r));
  const comunas = opcionesComuna(conV, reg);
  const com = vs.com.filter((c) => comunas.some((o) => o.valor === c));
  const cambiarRegiones = (r: string[]) => cambiar({ reg: r, com: comunasVigentes(conV, r, com) });
  const enZona = conV.filter((s) => enZonas(s, reg, com));
  const malls = [...new Map(enZona.filter((s) => s.mall).map((s) => [claveMall(s.mall!), s.mall!])).entries()].sort((a, b) => a[1].localeCompare(b[1], "es"));
  const mall = vs.mall && malls.some(([k]) => k === vs.mall) ? vs.mall : "";
  const sucs = enZona.filter((s) => !mall || (s.mall && claveMall(s.mall) === mall)).sort((a, b) => local(a).localeCompare(local(b), "es"));
  const suc = vs.suc && sucs.some((s) => s.id === vs.suc) ? vs.suc : "";
  const tecnicos = useMemo(() => {
    const m = new Map<string, string>();
    for (const v of visitas) {
      m.set(v.tecnico.id, v.tecnico.nombre);
      if (v.ayudante) m.set(v.ayudante.id, v.ayudante.nombre);
    }
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], "es"));
  }, [visitas]);
  const tec = vs.tec && tecnicos.some(([id]) => id === vs.tec) ? vs.tec : "";

  // ── Filas (vsBase sin el indicador, luego «Con problemas») ──
  const base = (sinSucursal = false) => {
    const q = normalizar(vs.q.trim());
    return visitas.filter((v) => {
      const s = sucPorId.get(v.sucursalId);
      return (
        (sinSucursal || !suc || v.sucursalId === suc) &&
        (!tec || v.tecnico.id === tec || v.ayudante?.id === tec) &&
        enZonas(s, reg, com) &&
        (!mall || (!!s?.mall && claveMall(s.mall) === mall)) &&
        (!vs.desde || (v.fecha >= vs.desde && v.fecha <= (vs.hasta ?? vs.desde))) &&
        (!q || normalizar([v.folio, s?.nombre, s?.mall, s?.comuna, v.tecnico.nombre, v.ayudante?.nombre, v.motivo].filter(Boolean).join(" ")).includes(q))
      );
    });
  };
  const enBase = base();
  const conProb = enBase.filter((v) => v.problemas).length;
  const filas = (vs.prob ? enBase.filter((v) => v.problemas) : enBase).slice().sort((a, b) => b.fecha.localeCompare(a.fecha) || b.inicio - a.inicio);
  const pag = paginar(filas, vs.pagina, vs.porPagina);

  // ── Encabezado y KPIs ──
  const ultima = visitas.reduce<VisitaFila | null>((u, v) => (!u || v.fecha > u.fecha || (v.fecha === u.fecha && v.inicio > u.inicio) ? v : u), null);
  const nSucTotal = new Set(visitas.map((v) => v.sucursalId)).size;
  // Sin ninguna visita (una tienda nueva): el prototipo siempre tiene visitas y no trae este caso.
  const lead = !visitas.length ? "Todavía no hay visitas realizadas en tus sucursales." : `${visitas.length} ${plural(visitas.length, "visita realizada", "visitas realizadas")} en ${nSucTotal} ${plural(nSucTotal, "sucursal", "sucursales")}${ultima ? ` · la última el ${dmy(deTexto(ultima.fecha))}` : ""}.`;
  const nS = new Set(filas.map((v) => v.sucursalId)).size;
  const prom = filas.length ? Math.round(filas.reduce((a, v) => a + v.termino - v.inicio, 0) / filas.length) : 0;
  const rango = vs.desde ? textoRango(deTexto(vs.desde), deTexto(vs.hasta ?? vs.desde)) : null;

  // ── Chips ──
  const chips: { clave: string; texto: string }[] = [];
  if (vs.prob) chips.push({ clave: "prob", texto: "Con problemas" });
  if (suc) chips.push({ clave: "suc", texto: local(sucPorId.get(suc)) });
  if (tec) chips.push({ clave: "tec", texto: tecnicos.find(([id]) => id === tec)![1] });
  for (const r of reg) chips.push({ clave: "reg:" + r, texto: r });
  for (const c of com) chips.push({ clave: "com:" + c, texto: c });
  if (mall) chips.push({ clave: "mall", texto: malls.find(([k]) => k === mall)?.[1] ?? "Mall" });
  if (rango) chips.push({ clave: "fecha", texto: rango });
  const nFiltros = [reg.length, com.length, mall, suc, tec].filter(Boolean).length;
  const quitar = (c: string) => {
    if (c === "fecha") cambiar({ desde: null, hasta: null });
    else if (c === "prob") cambiar({ prob: false });
    else if (c.startsWith("reg:")) cambiarRegiones(reg.filter((r) => "reg:" + r !== c));
    else if (c.startsWith("com:")) cambiar({ com: com.filter((x) => "com:" + x !== c) });
    else cambiar({ [c]: "" } as Partial<Estado>);
  };
  const limpiarTodo = () => setVs((x) => ({ ...VS0, porPagina: x.porPagina }));

  // ── Calendario de rango (CAL_PRE) ──
  const Y = hoy.getFullYear();
  const M = hoy.getMonth();
  const dia = (y: number, m: number, d: number) => new Date(y, m, d);
  const atajos: Atajo[] = [
    { etiqueta: "Últimos 7 días", rango: () => [dia(Y, M, hoy.getDate() - 6), hoy] },
    { etiqueta: "Últimos 30 días", rango: () => [dia(Y, M, hoy.getDate() - 29), hoy] },
    { etiqueta: "Este mes", rango: () => [dia(Y, M, 1), hoy] },
    { etiqueta: "Mes anterior", rango: () => [dia(Y, M - 1, 1), dia(Y, M, 0)] },
    { etiqueta: "Este año", rango: () => [dia(Y, 0, 1), hoy] },
    { etiqueta: "Año anterior", rango: () => [dia(Y - 1, 0, 1), dia(Y - 1, 11, 31)] },
  ];
  const puntos = useMemo(() => new Set(visitas.map((v) => +deTexto(v.fecha))), [visitas]);

  // ── Abrir una visita: su detalle, con anterior/siguiente sobre la lista visible ──
  const abrir = (folio: string) => {
    guardarNavVisitas(filas.map((v) => v.folio));
    router.push(`/portal/visitas/${encodeURIComponent(folio)}`);
  };

  // ── Selector «Sucursales visitadas» ──
  const [sp, setSp] = useState(false);
  const btnSuc = useRef<HTMLButtonElement>(null);
  const conteo = new Map<string, number>();
  for (const v of base(true)) conteo.set(v.sucursalId, (conteo.get(v.sucursalId) ?? 0) + 1);
  const otrosFiltros = !!(vs.desde || reg.length || com.length || mall || tec);

  // ── Lista agrupada por mes ──
  const porMes = new Map<string, number>();
  for (const v of filas) porMes.set(v.fecha.slice(0, 7), (porMes.get(v.fecha.slice(0, 7)) ?? 0) + 1);
  const grupo = (f: string) => {
    const d = deTexto(f);
    const n = porMes.get(f.slice(0, 7)) ?? 0;
    return (
      <>
        <b>{cap(MESES_L[d.getMonth()] + " " + d.getFullYear())}</b>
        {n} {plural(n, "visita", "visitas")}
      </>
    );
  };

  let cuerpo: React.ReactNode;
  if (!visitas.length) cuerpo = <EstadoVacio titulo="Todavía no hay visitas">Cuando un técnico de DMC cierre el acta de una visita, aparecerá aquí con sus fotos y la firma.</EstadoVacio>;
  else if (!filas.length) cuerpo = <EstadoVacio titulo="No hay visitas con esos criterios" onLimpiar={limpiarTodo} />;
  else if (!chico) {
    const tr: React.ReactNode[] = [];
    let prev = "";
    for (const v of pag.visibles) {
      const k = v.fecha.slice(0, 7);
      if (k !== prev) {
        tr.push(<tr key={"g" + k} className="vs-grp"><td colSpan={5}>{grupo(v.fecha)}</td></tr>);
        prev = k;
      }
      const s = sucPorId.get(v.sucursalId);
      const e = estadoVisita(v.problemas);
      const d = deTexto(v.fecha);
      tr.push(
        <tr
          key={v.folio}
          className={`vs-row st-${e[0]}`}
          tabIndex={0}
          aria-label={`Ver visita ${v.folio}`}
          onClick={() => abrir(v.folio)}
          onKeyDown={(ev) => {
            if (ev.key === "Enter" || ev.key === " ") {
              ev.preventDefault();
              abrir(v.folio);
            }
          }}
        >
          <td style={{ width: 70 }}><DiaChip d={d} /></td>
          <td><b>{local(s)}</b><small>{v.motivo} · {s?.comuna}</small></td>
          <td className="vs-hr"><span>{hhmm(v.inicio)} – {hhmm(v.termino)}</span><small>{DIAS[d.getDay()]} · {v.termino - v.inicio} min</small></td>
          <td><span className={`pb-st ${e[0]}`}>{e[1]}{v.problemas > 1 ? ` · ${v.problemas}` : ""}</span></td>
          <td style={{ width: 36 }}><IcDer className="vs-go" /></td>
        </tr>,
      );
    }
    cuerpo = (
      <div className="ms-tw">
        <table className="ms-tbl vs-tbl">
          <thead>
            <tr>
              <th>Fecha</th><th>Sucursal y motivo</th><th>Horario</th><th>Estado</th>
              <th><span style={{ position: "absolute", left: -9999 }}>Ver visita</span></th>
            </tr>
          </thead>
          <tbody>{tr}</tbody>
        </table>
      </div>
    );
  } else {
    const it: React.ReactNode[] = [];
    let prev = "";
    for (const v of pag.visibles) {
      const k = v.fecha.slice(0, 7);
      if (k !== prev) {
        it.push(<div key={"g" + k} className="vs-gh">{grupo(v.fecha)}</div>);
        prev = k;
      }
      const s = sucPorId.get(v.sucursalId);
      const e = estadoVisita(v.problemas);
      it.push(
        <button key={v.folio} type="button" className={`vs-it st-${e[0]}`} onClick={() => abrir(v.folio)}>
          <DiaChip d={deTexto(v.fecha)} />
          <span>
            <b className="s">{local(s)}</b>
            <small>{v.motivo}</small>
            <small>{hhmm(v.inicio)} – {hhmm(v.termino)}</small>
            <span className={`pb-st ${e[0]}`} style={{ marginTop: 5, width: "max-content" }}>{e[1]}</span>
          </span>
          <IcDer className="vs-go" />
        </button>,
      );
    }
    cuerpo = <div className="vs-list">{it}</div>;
  }

  if (!listo) return <CargandoSeccion titulo="Visitas" kpis={4} />;

  return (
    <main className="pc-main">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">Visitas</h2>
          <p className="pc-sub ms-lead">{lead}</p>
        </div>
      </div>

      <section className="card ms-kpis" aria-label="Resumen de visitas">
        <div className="ms-k vs-ki">
          <div className="ms-kl"><i style={{ background: "var(--purple)" }} />Visitas</div>
          <div className="ms-kn">{filas.length}</div>
          <div className="ms-ks">{rango ?? "Desde la primera visita"}</div>
        </div>
        <button ref={btnSuc} type="button" className="ms-k" aria-haspopup="dialog" aria-expanded={sp} aria-pressed={!!suc} onClick={() => setSp(!sp)}>
          <IcAbajo tam={16} className="pc-go" />
          <div className="ms-kl"><i style={{ background: "var(--lilac)" }} />Sucursales visitadas</div>
          <div className="ms-kn">{nS}</div>
          <div className="ms-ks">{suc ? `${local(sucPorId.get(suc))} · toca para cambiar` : `de ${sucursales.length} ${plural(sucursales.length, "sucursal", "sucursales")} · toca para elegir una`}</div>
        </button>
        <div className="ms-k vs-ki">
          <div className="ms-kl"><i style={{ background: "var(--grey)" }} />Tiempo promedio en sitio</div>
          <div className="ms-kn">{prom}<small style={{ fontSize: 16, fontWeight: 500, marginLeft: 3 }}>min</small></div>
          <div className="ms-ks">Desde la llegada hasta el cierre del acta</div>
        </div>
        <button type="button" className="ms-k" aria-pressed={vs.prob} onClick={() => cambiar({ prob: !vs.prob })}>
          <IcIr />
          <div className="ms-kl"><i style={{ background: "var(--amber-bar)" }} />Con problemas</div>
          <div className="ms-kn">{conProb}</div>
          <div className="ms-ks">{vs.prob ? "Toca de nuevo para ver todas" : "Toca para ver solo estas"}</div>
        </button>
      </section>

      <section className="card">
        <div className="ms-bar vs-bar">
          <Buscador valor={vs.q} onCambio={(q) => cambiar({ q })} placeholder="Buscar folio, sucursal, mall o técnico" />
          <span className="ms-count">{filas.length} {plural(filas.length, "visita", "visitas")}</span>
          <MenuFiltros cantidad={nFiltros} etiqueta="Filtros de visitas" onLimpiar={() => cambiar({ reg: [], com: [], mall: "", suc: "", tec: "" })}>
            <label className="ms-fl" htmlFor="vsReg">Región</label>
            <SelectorMultiple id="vsReg" valores={reg} onCambio={cambiarRegiones} opciones={regiones} placeholder="Todas las regiones" unidad={["región", "regiones"]} />
            <label className="ms-fl" htmlFor="vsCom">Comuna</label>
            <SelectorMultiple id="vsCom" valores={com} onCambio={(v) => cambiar({ com: v })} opciones={comunas} placeholder="Todas las comunas" unidad={["comuna", "comunas"]} />
            <label className="ms-fl" htmlFor="vsMall">Mall</label>
            <Selector id="vsMall" className={mall ? "on" : undefined} valor={mall} onCambio={(v) => cambiar({ mall: v })} opciones={[{ valor: "", texto: "Todos los malls" }, ...malls.map(([k, n]) => ({ valor: k, texto: n }))]} />
            <label className="ms-fl" htmlFor="vsSuc">Sucursal</label>
            <Selector
              id="vsSuc"
              className={suc ? "on" : undefined}
              valor={suc}
              onCambio={(v) => cambiar({ suc: v })}
              opciones={[{ valor: "", texto: "Todas las sucursales" }, ...sucs.map((s) => ({ valor: s.id, texto: local(s) + (s.estado === "inactiva" ? " (inactiva)" : ""), detalle: s.comuna }))]}
            />
            <label className="ms-fl" htmlFor="vsTec">Técnico</label>
            <Selector id="vsTec" className={tec ? "on" : undefined} valor={tec} onCambio={(v) => cambiar({ tec: v })} opciones={[{ valor: "", texto: "Todos los técnicos" }, ...tecnicos.map(([id, n]) => ({ valor: id, texto: n }))]} />
          </MenuFiltros>
          <div className="pc-dd">
            <SelectorFechas
              modo="rango"
              a={vs.desde ? deTexto(vs.desde) : null}
              b={vs.hasta ? deTexto(vs.hasta) : null}
              max={hoy}
              puntos={puntos}
              atajos={atajos}
              onAplicar={(a, b) => cambiar({ desde: a ? aFecha(a) : null, hasta: a ? aFecha(b ?? a) : null })}
              disparador={({ abierto, abrir: abrirCal, ref }) => (
                <button ref={ref} type="button" className={"btn-out ms-btn vs-fbtn" + (rango ? " on" : "")} aria-haspopup="dialog" aria-expanded={abierto} onClick={abrirCal}>
                  <IcCalendario />
                  <span>{rango ?? "Fecha"}</span>
                </button>
              )}
            />
          </div>
        </div>
        <Chips chips={chips} onQuitar={quitar} onLimpiar={limpiarTodo} />
        {cuerpo}
        <Paginacion total={filas.length} pagina={pag.pagina} porPagina={vs.porPagina} unidad={["visita", "visitas"]} onPagina={(p) => setVs((x) => ({ ...x, pagina: p }))} onPorPagina={(n) => setVs((x) => ({ ...x, porPagina: n }))} />
      </section>

      {sp && (
        <SelectorSucursales
          boton={btnSuc}
          sucursales={sucursales}
          conteo={conteo}
          actual={suc}
          otrosFiltros={otrosFiltros}
          local={local}
          onElegir={(id) => {
            cambiar({ suc: id });
            setSp(false);
            btnSuc.current?.focus();
          }}
          onCerrar={(foco) => {
            setSp(false);
            if (foco) btnSuc.current?.focus();
          }}
        />
      )}
    </main>
  );
}

// ── «Elige una sucursal» (prototipo: vsSpRender / vsSpOpen) ─────────────────
interface PropsSelector {
  boton: React.RefObject<HTMLButtonElement | null>;
  sucursales: Sucursal[];
  conteo: Map<string, number>;
  actual: string;
  otrosFiltros: boolean;
  local: (s: Sucursal) => string;
  onElegir: (id: string) => void;
  onCerrar: (foco: boolean) => void;
}

function SelectorSucursales({ boton, sucursales, conteo, actual, otrosFiltros, local, onElegir, onCerrar }: PropsSelector) {
  const caja = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [pos, setPos] = useState<{ left?: number; top?: number } | null>(null);
  const cerrarRef = useRef(onCerrar);
  useEffect(() => {
    cerrarRef.current = onCerrar;
  });

  useEffect(() => {
    const el = caja.current;
    const b = boton.current;
    if (!el || !b) return;
    if (innerWidth > 640) {
      const r = b.getBoundingClientRect();
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      setPos({ left: Math.max(8, Math.min(innerWidth - w - 8, r.left)), top: r.bottom + 6 + h > innerHeight - 8 ? Math.max(8, innerHeight - h - 8) : r.bottom + 6 });
    } else setPos({});
  }, [boton]);
  // El foco va al buscador cuando el selector ya está ubicado y visible.
  const ubicado = pos !== null;
  useEffect(() => {
    if (ubicado) input.current?.focus();
  }, [ubicado]);

  useEffect(() => {
    const clic = (e: MouseEvent) => {
      if (!caja.current?.contains(e.target as Node) && !boton.current?.contains(e.target as Node)) cerrarRef.current(false);
    };
    const cerrar = () => cerrarRef.current(false);
    document.addEventListener("click", clic, true);
    addEventListener("resize", cerrar);
    return () => {
      document.removeEventListener("click", clic, true);
      removeEventListener("resize", cerrar);
    };
  }, [boton]);

  const nq = normalizar(q.trim());
  const ok = (s: Sucursal) => !nq || normalizar([local(s), s.comuna, s.mall ?? ""].join(" ")).includes(nq);
  const con = sucursales.filter((s) => conteo.has(s.id) && ok(s)).sort((a, b) => conteo.get(b.id)! - conteo.get(a.id)! || local(a).localeCompare(local(b), "es"));
  const sin = sucursales.filter((s) => !conteo.has(s.id) && ok(s)).sort((a, b) => local(a).localeCompare(local(b), "es"));
  const mallDistinto = (s: Sucursal) => s.mall && normalizar(s.mall) !== normalizar(local(s));

  const tecla = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onCerrar(true);
      return;
    }
    const botones = [...(caja.current?.querySelectorAll<HTMLButtonElement>("[data-vsspick]") ?? [])];
    if (e.key === "Enter" && e.target === input.current) {
      e.preventDefault();
      botones.find((b) => b.dataset.vsspick)?.click();
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const i = botones.indexOf(document.activeElement as HTMLButtonElement);
      botones[Math.max(0, Math.min(botones.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
    }
  };

  return (
    <div ref={caja} className="vs-sp" role="dialog" aria-label="Elige una sucursal" style={pos ?? { visibility: "hidden" }} onKeyDown={tecla}>
      <div className="vs-sp-h">
        <b>Elige una sucursal</b>
        <span>Ves solo sus visitas. El número es cuántas tiene.</span>
      </div>
      <label className="ms-search">
        <IcBuscar />
        <input ref={input} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar sucursal o comuna" aria-label="Buscar sucursal" autoComplete="off" />
      </label>
      <div className="vs-spl">
        {actual && (
          <button type="button" className="vs-spi all" data-vsspick="" onClick={() => onElegir("")}>
            Ver todas las sucursales
          </button>
        )}
        {!!con.length && (
          <>
            <p className="vs-sph">Con visitas <span>{con.length}</span></p>
            {con.map((s) => (
              <button key={s.id} type="button" className={"vs-spi" + (s.id === actual ? " on" : "")} data-vsspick={s.id} onClick={() => onElegir(s.id)}>
                <span>
                  <b>{local(s)}</b>
                  <small>{s.comuna}{mallDistinto(s) ? " · " + s.mall : ""}</small>
                </span>
                <em>{conteo.get(s.id)}</em>
              </button>
            ))}
          </>
        )}
        {!!sin.length && (
          <>
            <p className="vs-sph">Sin visitas {otrosFiltros ? "con estos filtros" : "todavía"} <span>{sin.length}</span></p>
            {sin.map((s) => (
              <div key={s.id} className="vs-spi off">
                <span>
                  <b>{local(s)}</b>
                  <small>{s.comuna}{s.estado === "inactiva" ? " · inactiva" : ""}</small>
                </span>
                <em>0</em>
              </div>
            ))}
          </>
        )}
        {!con.length && !sin.length && <p className="vs-sph">No hay sucursales con ese nombre</p>}
      </div>
    </div>
  );
}

