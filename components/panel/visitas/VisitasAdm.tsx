"use client";
import { useSearchParams } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useEntradaUrl } from "@/components/portal/useEntradaUrl";
import { Buscador, EstadoVacio, Pestanas, useMenu } from "@/components/ui/Barra";
import { SelectorFechas, textoRango, type Atajo } from "@/components/ui/Fechas";
import { IcAbajo, IcCalendario, IcDer, IcDescargar, IcFiltros, IcQuitar } from "@/components/ui/Iconos";
import { useMedia } from "@/components/ui/Menus";
import { paginar, Paginacion } from "@/components/ui/Paginacion";
import { Selector, SelectorMultiple } from "@/components/ui/Selector";
import { useToast } from "@/components/ui/Toast";
import type { Visita } from "@/lib/datos/contratos/modulos";
import { aFecha, DIA_MS, deTexto, dmy, hhmm } from "@/lib/datos/reglas/fechas";
import { rutEnmascarado } from "@/lib/datos/reglas/rut";
import { credencialesOcultas, iniciales, normalizar, plural } from "@/lib/datos/reglas/texto";
import { comunasVigentes, enZonas, opcionesComuna, opcionesRegion } from "@/lib/datos/reglas/zonas";
import { cmp, descargarCsv, useAdmin } from "../comun";
import { AV_EST, llegada, Pill, tituloDia } from "./comun";
import { bajarArchivo } from "./descargar";
import { MAX_ACTAS_ZIP } from "./limites";
import { PanelVisita } from "./PanelVisita";

// Visitas de todos los clientes (prototipo: data-view="adm-visitas", renderAV,
// avFiltrosHTML y avCsv). La página entrega todas las visitas; pestañas,
// búsqueda, filtros y paginación se aplican aquí. Entradas por URL: ?folio= (o
// ?id=) abre una visita; ?sucursal= y ?mall= dejan la lista filtrada.

interface Filtros { reg: string[]; com: string[]; mall: string; cli: string; tec: string; desde: string; hasta: string; suc: string }
const F0: Filtros = { reg: [], com: [], mall: "", cli: "", tec: "", desde: "", hasta: "", suc: "" };
interface Estado { tab: string; q: string; f: Filtros; pagina: number; por: number }
const E0: Estado = { tab: "", q: "", f: F0, pagina: 1, por: 50 };
/** Los filtros se conservan al ir y volver, como en el prototipo. */
let memo: Estado = E0;

const PESTANAS: [string, string][] = [["", "Todas"], ["programada", "Programadas"], ["en curso", "En curso"], ["completada", "Completadas"], ["cancelada", "Canceladas"]];
const CSV_CAB = ["Folio", "Fecha", "Llegada", "Salida", "Estado", "Motivo", "Cliente", "Sucursal", "Mall", "Comuna", "Región", "Técnico", "Apoyo", "Problemas", "Firmó", "RUT de quien firma", "Notas"];
const PARAMETROS = ["folio", "id", "sucursal", "mall"];

export function VisitasAdm({ visitas }: { visitas: Visita[] }) {
  const a = useAdmin();
  const toast = useToast();
  const sp = useSearchParams();
  const chico = useMedia("(max-width:820px)");
  const menu = useMenu();
  const { hoy, sucursales, malls } = a.datos;

  const todas = useMemo(() => visitas.slice().sort((x, y) => y.fecha.localeCompare(x.fecha) || y.inicio - x.inicio || y.folio.localeCompare(x.folio)), [visitas]);

  /** Lo que pide la URL: filtros que reemplazan a los guardados, o una visita por abrir. */
  const entrada = (v: Record<string, string | null>, e: Estado) => {
    const folio = (v.folio ?? v.id ?? "").trim().toUpperCase();
    const suc = v.sucursal && sucursales.some((s) => s.id === v.sucursal) ? v.sucursal : "";
    const mall = v.mall && malls.some((m) => m.id === v.mall) ? v.mall : "";
    const existe = !!folio && todas.some((x) => x.folio === folio);
    return {
      estado: suc || mall ? { ...E0, por: e.por, f: { ...F0, suc, mall } } : e,
      folio: existe ? folio : null,
      aviso: folio && !existe ? `No encontramos la visita ${folio}.` : "",
    };
  };
  const [inicial] = useState(() => entrada(Object.fromEntries(PARAMETROS.map((p) => [p, sp.get(p)])), memo));
  const [e, setE] = useState<Estado>(inicial.estado);
  const [abierta, setAbierta] = useState<{ folio: string; lista: string[] } | null>(() => (inicial.folio ? { folio: inicial.folio, lista: todas.map((x) => x.folio) } : null));
  const [aviso, setAviso] = useState(inicial.aviso);
  const [panelF, setPanelF] = useState(false);
  const [borrador, setBorrador] = useState<Filtros>(inicial.estado.f);
  useEffect(() => {
    memo = e;
  }, [e]);
  useEntradaUrl(PARAMETROS, (v) => {
    if (!PARAMETROS.some((p) => v[p])) return;
    const x = entrada(v, e);
    setE(x.estado);
    setBorrador(x.estado.f);
    setAbierta(x.folio ? { folio: x.folio, lista: todas.map((y) => y.folio) } : null);
    setAviso(x.aviso);
  });
  // Leídos los parámetros se quitan de la URL: volver a pedir el mismo cuenta como cambio.
  useEffect(() => {
    if (PARAMETROS.some((p) => sp.has(p))) window.history.replaceState(null, "", window.location.pathname);
  }, [sp]);
  useEffect(() => {
    if (aviso) toast(aviso);
  }, [aviso, toast]);

  const cambia = (x: Partial<Estado>) => setE((y) => ({ ...y, pagina: 1, ...x }));
  const filtrar = (f: Filtros) => {
    setBorrador(f);
    cambia({ f });
  };
  const limpiarTodo = () => {
    setBorrador(F0);
    cambia({ f: F0, q: "", tab: "" });
  };

  // ── Opciones de los filtros ──
  const region = (id: string) => {
    const r = a.suc(id)?.region ?? "";
    return r === "—" ? "" : r;
  };
  const regiones = opcionesRegion(sucursales);
  const mallsF = malls.filter((m) => m.sucursales.length).sort((x, y) => cmp(x.nombre, y.nombre));
  const clientes = [...new Set(todas.map((v) => v.clienteId))].map((id) => ({ id, nombre: a.cli(id)?.nombre ?? "Cliente" })).sort((x, y) => cmp(x.nombre, y.nombre));
  const tecnicos = useMemo(() => {
    const m = new Map<string, string>();
    for (const v of todas) for (const t of [v.tecnico, v.ayudante]) if (t?.id) m.set(t.id, t.nombre);
    return [...m].sort((x, y) => cmp(x[1], y[1]));
  }, [todas]);
  const puntos = useMemo(() => new Set(todas.map((v) => +deTexto(v.fecha))), [todas]);

  // ── Filas ──
  const f = e.f;
  const q = normalizar(e.q.trim());
  const base = todas.filter((v) => {
    const s = a.suc(v.sucursalId);
    return (
      enZonas(s, f.reg, f.com) &&
      (!f.mall || s?.mallId === f.mall) &&
      (!f.cli || v.clienteId === f.cli) &&
      (!f.suc || v.sucursalId === f.suc) &&
      (!f.tec || v.tecnico.id === f.tec || v.ayudante?.id === f.tec) &&
      (!f.desde || v.fecha >= f.desde) &&
      (!f.hasta || v.fecha <= f.hasta) &&
      (!q || normalizar([v.folio, v.motivo, a.cli(v.clienteId)?.nombre, s?.nombre, s?.comuna, v.tecnico.nombre, v.ayudante?.nombre].filter(Boolean).join(" ")).includes(q))
    );
  });
  const filas = e.tab ? base.filter((v) => v.estado === e.tab) : base;
  const pag = paginar(filas, e.pagina, e.por);
  const porDia = new Map<string, number>();
  for (const v of filas) porDia.set(v.fecha, (porDia.get(v.fecha) ?? 0) + 1);

  const h = deTexto(hoy);
  const Y = h.getFullYear();
  const M = h.getMonth();
  const dia = (n: number) => new Date(Y, M, h.getDate() + n);
  const anio = hoy.slice(0, 4);
  const en7 = aFecha(new Date(+h + 7 * DIA_MS));
  const hechas = todas.filter((v) => v.estado === "completada" && v.fecha.startsWith(anio)).length;
  const semana = todas.filter((v) => v.estado === "programada" && v.fecha >= hoy && v.fecha <= en7).length;
  const lead = `${hechas.toLocaleString("es-CL")} ${plural(hechas, "visita realizada", "visitas realizadas")} en ${anio} · ${semana} ${plural(semana, "programada", "programadas")} para los próximos 7 días.`;

  // ── Chips ──
  const rango = (x: Filtros) => (x.desde ? textoRango(deTexto(x.desde), deTexto(x.hasta || x.desde)) : null);
  // Al cambiar las regiones salen las comunas que ya no les pertenecen.
  const conRegiones = (x: Filtros, reg: string[]): Filtros => ({ ...x, reg, com: comunasVigentes(sucursales, reg, x.com) });
  // Un chip por región y comuna; `sin` son los filtros que quedan al quitarlo.
  const chips: { clave: string; texto: string; sin: Filtros }[] = [];
  for (const r of f.reg) chips.push({ clave: "reg:" + r, texto: r, sin: conRegiones(f, f.reg.filter((x) => x !== r)) });
  for (const c of f.com) chips.push({ clave: "com:" + c, texto: c, sin: { ...f, com: f.com.filter((x) => x !== c) } });
  if (f.mall) chips.push({ clave: "mall", texto: "Mall: " + (a.mall(f.mall)?.nombre ?? ""), sin: { ...f, mall: "" } });
  if (f.cli) chips.push({ clave: "cli", texto: a.cli(f.cli)?.nombre ?? "Cliente", sin: { ...f, cli: "" } });
  if (f.suc) chips.push({ clave: "suc", texto: "Sucursal: " + (a.suc(f.suc)?.nombre ?? ""), sin: { ...f, suc: "" } });
  if (f.tec) chips.push({ clave: "tec", texto: tecnicos.find(([id]) => id === f.tec)?.[1] ?? "Técnico", sin: { ...f, tec: "" } });
  if (f.desde) chips.push({ clave: "fecha", texto: rango(f)!, sin: { ...f, desde: "", hasta: "" } });
  const nFiltros = [f.reg.length, f.com.length, f.mall, f.cli, f.suc, f.tec, f.desde].filter(Boolean).length;

  // ── Fechas ──
  const atajos: Atajo[] = [
    { etiqueta: "Hoy", rango: () => [dia(0), dia(0)] },
    { etiqueta: "Próximos 7 días", rango: () => [dia(0), dia(6)] },
    { etiqueta: "Últimos 7 días", rango: () => [dia(-6), dia(0)] },
    { etiqueta: "Últimos 30 días", rango: () => [dia(-29), dia(0)] },
    { etiqueta: "Este mes", rango: () => [new Date(Y, M, 1), new Date(Y, M + 1, 0)] },
    { etiqueta: "Mes anterior", rango: () => [new Date(Y, M - 1, 1), new Date(Y, M, 0)] },
    { etiqueta: "Este año", rango: () => [new Date(Y, 0, 1), new Date(Y, 11, 31)] },
  ];
  // Hasta fin de año, o hasta la última visita agendada si va más allá.
  const finAnio = new Date(Y, 11, 31);
  const ultima = todas[0] ? deTexto(todas[0].fecha) : finAnio;
  const tope = ultima > finAnio ? ultima : finAnio;

  // ── Descargas ──
  const csv = () => {
    menu.setAbierto(false);
    descargarCsv(
      `visitas-${dmy(h).replace(/\//g, "-")}.csv`,
      CSV_CAB,
      filas.map((v) => {
        const s = a.suc(v.sucursalId);
        return [
          v.folio, dmy(deTexto(v.fecha)), v.inicio ? hhmm(v.inicio) : "", v.estado === "completada" && v.termino ? hhmm(v.termino) : "", AV_EST[v.estado][1], v.motivo,
          a.cli(v.clienteId)?.nombre ?? "", s?.nombre ?? "", s ? (s.mall ?? "A la calle") : "", s?.comuna ?? "", region(v.sucursalId),
          v.tecnico.nombre, v.ayudante?.nombre ?? "", v.problemas.map((p) => p.tipo).join(" / "), v.firma?.nombre ?? "",
          // El CSV sale siempre con el RUT enmascarado y sin credenciales.
          v.firma ? rutEnmascarado(v.firma.rut) : "", credencialesOcultas(v.notas),
        ];
      }),
      toast
    );
  };
  const [armando, setArmando] = useState(false);
  const zip = async () => {
    menu.setAbierto(false);
    const folios = filas.filter((v) => v.estado === "completada").map((v) => v.folio);
    if (!folios.length) return toast("No hay visitas completadas en esta lista");
    if (folios.length > MAX_ACTAS_ZIP) return toast(`Esta lista tiene ${folios.length.toLocaleString("es-CL")} actas: fíltrala a ${MAX_ACTAS_ZIP} o menos para el ZIP.`);
    setArmando(true);
    toast(`Preparando ${folios.length} ${plural(folios.length, "acta", "actas")} en un ZIP`);
    await bajarArchivo(`/api/panel/visitas/actas?folios=${folios.map(encodeURIComponent).join(",")}`, "Actas de visitas.zip", toast);
    setArmando(false);
  };

  // ── Panel ──
  const abrir = (folio: string) => setAbierta({ folio, lista: filas.map((v) => v.folio) });
  const ir = useCallback((folio: string) => setAbierta((x) => (x ? { ...x, folio } : x)), []);
  const cerrar = useCallback(() => setAbierta(null), []);
  const vAbierta = abierta ? todas.find((v) => v.folio === abierta.folio) : undefined;
  const alTeclear = (folio: string) => (ev: React.KeyboardEvent) => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      abrir(folio);
    }
  };

  // ── Lista agrupada por día ──
  const cabDia = (fecha: string) => {
    const n = porDia.get(fecha) ?? 0;
    return (
      <>
        {tituloDia(fecha, hoy)}
        <span>{n} {plural(n, "visita", "visitas")}</span>
      </>
    );
  };
  const grupos: [string, Visita[]][] = [];
  for (const v of pag.visibles) {
    const g = grupos[grupos.length - 1];
    if (g && g[0] === v.fecha) g[1].push(v);
    else grupos.push([v.fecha, [v]]);
  }

  let cuerpo: React.ReactNode;
  if (!todas.length) cuerpo = <EstadoVacio titulo="Todavía no hay visitas">Cuando se agende o se cierre una visita, aparecerá aquí.</EstadoVacio>;
  else if (!filas.length)
    cuerpo = (
      <div className="ms-empty">
        <b>No hay visitas con esos criterios</b>
        Prueba con otra búsqueda, otra pestaña o{" "}
        <button type="button" className="ms-clear" style={{ display: "inline", padding: 0 }} onClick={limpiarTodo}>
          limpia los filtros
        </button>
        .
      </div>
    );
  else if (!chico)
    cuerpo = (
      <div className="ms-tw">
        <table className="ms-tbl av-tbl">
          <thead>
            <tr>
              <th>Visita</th><th>Cliente y sucursal</th><th className="c-tec">Técnico</th><th>Llegada</th><th>Estado</th>
              <th><span style={{ position: "absolute", left: -9999 }}>Detalle</span></th>
            </tr>
          </thead>
          <tbody>
          {grupos.map(([fecha, vs]) => (
            <Fragment key={fecha}>
              <tr className="av-gh"><td colSpan={6}>{cabDia(fecha)}</td></tr>
              {vs.map((v) => (
                <tr key={v.folio} className="ms-row" tabIndex={0} aria-label={`Ver visita ${v.folio}`} onClick={() => abrir(v.folio)} onKeyDown={alTeclear(v.folio)}>
                  <td><b className="av-fo">{v.folio}</b><small>{v.motivo}</small></td>
                  <td><b>{a.cli(v.clienteId)?.nombre ?? "—"}</b><small>{a.suc(v.sucursalId)?.nombre ?? "—"}</small></td>
                  <td className="c-tec">
                    <span className="av-tec">
                      <span className="av-ta">{iniciales(v.tecnico.nombre)}</span>
                      <span><b>{v.tecnico.nombre}</b>{v.ayudante && <small>+ {v.ayudante.nombre.split(" ")[0]}</small>}</span>
                    </span>
                  </td>
                  <td>{llegada(v)}</td>
                  <td>
                    <Pill estado={v.estado} />
                    {v.problemas.length > 0 && <span className="av-pbn" title="Problemas registrados">{v.problemas.length}</span>}
                  </td>
                  <td style={{ width: 36 }}><IcDer className="vs-go" /></td>
                </tr>
              ))}
            </Fragment>
          ))}
          </tbody>
        </table>
      </div>
    );
  else
    cuerpo = grupos.map(([fecha, vs]) => (
      <div key={fecha}>
        <div className="av-gh m">{cabDia(fecha)}</div>
        <div className="ms-grid">
          {vs.map((v) => (
            <article key={v.folio} className="ms-cd" role="button" tabIndex={0} aria-label={`Ver visita ${v.folio}`} onClick={() => abrir(v.folio)} onKeyDown={alTeclear(v.folio)}>
              <div className="ms-cd-h">
                <div><b>{v.folio}</b><small>{a.cli(v.clienteId)?.nombre} · {a.suc(v.sucursalId)?.nombre}</small></div>
                <Pill estado={v.estado} />
              </div>
              <div className="ms-cd-m">
                <div><span>Técnico</span><b>{v.tecnico.nombre.split(" ")[0]}{v.ayudante ? " +1" : ""}</b></div>
                <div><span>Llegada</span><b>{llegada(v)}</b></div>
                <div><span>Problemas</span><b className={v.problemas.length ? "has" : undefined}>{v.problemas.length}</b></div>
              </div>
            </article>
          ))}
        </div>
      </div>
    ));

  const selector = (id: string, etiqueta: string, k: "mall" | "cli" | "tec", todos: string, opciones: [string, string][]) => (
    <div className="fr">
      <label htmlFor={id}>{etiqueta}</label>
      <Selector id={id} className={"input" + (borrador[k] ? " on" : "")} valor={borrador[k]} onCambio={(v) => setBorrador({ ...borrador, [k]: v })} opciones={[["", todos], ...opciones].map(([valor, texto]) => ({ valor, texto }))} />
    </div>
  );
  const aplicar = () => filtrar({ ...borrador, suc: f.suc });

  return (
    <main className="pc-main" id="avView">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">Visitas</h2>
          <p className="pc-sub ms-lead">{lead}</p>
        </div>
        <div className="pc-dd ed-hb" ref={menu.caja}>
          <button ref={menu.boton} type="button" className="btn-out ms-btn" aria-haspopup="true" aria-expanded={menu.abierto} disabled={armando} onClick={() => menu.setAbierto(!menu.abierto)}>
            <IcDescargar />
            {armando ? "Armando el ZIP…" : "Descargar"}
            <IcAbajo />
          </button>
          <div className={"pc-menu" + (menu.abierto ? " open" : "")} id="avDl" role="menu">
            <button type="button" role="menuitem" onClick={csv}>
              Lista filtrada en CSV<small className="av-mi">Con RUT enmascarado y sin credenciales</small>
            </button>
            <button type="button" role="menuitem" onClick={zip}>
              Actas de las completadas (ZIP)<small className="av-mi">Un PDF por visita de esta lista, hasta {MAX_ACTAS_ZIP}</small>
            </button>
          </div>
        </div>
      </div>

      <section className="card">
        <div className="av-bar">
          <Pestanas clase="cu-tabs av-tabs" etiqueta="Estado de las visitas" activa={e.tab} onElegir={(tab) => cambia({ tab })} pestanas={PESTANAS.map(([clave, texto]) => ({ clave, texto, cantidad: clave ? base.filter((v) => v.estado === clave).length : base.length }))} />
          <div className="av-tools">
            <Buscador valor={e.q} onCambio={(v) => cambia({ q: v })} placeholder="Buscar folio, cliente, sucursal o técnico" etiqueta="Buscar visita" />
            <button
              type="button"
              className="btn-out ms-btn"
              id="avFBtn"
              aria-expanded={panelF}
              aria-controls="avFP"
              onClick={() => {
                setBorrador(f);
                setPanelF(!panelF);
              }}
            >
              <IcFiltros />
              Filtros
              {nFiltros > 0 && <span className="ms-fn">{nFiltros}</span>}
            </button>
          </div>
        </div>
        {panelF && (
          <div className="av-fp" id="avFP">
            <div className="av-fg">
              <div className="fr">
                <label htmlFor="avFReg">Región</label>
                <SelectorMultiple id="avFReg" className="input" valores={borrador.reg} onCambio={(reg) => setBorrador(conRegiones(borrador, reg))} opciones={regiones} placeholder="Todas las regiones" unidad={["región", "regiones"]} />
              </div>
              <div className="fr">
                <label htmlFor="avFCom">Comuna</label>
                <SelectorMultiple id="avFCom" className="input" valores={borrador.com} onCambio={(com) => setBorrador({ ...borrador, com })} opciones={opcionesComuna(sucursales, borrador.reg)} placeholder="Todas las comunas" unidad={["comuna", "comunas"]} />
              </div>
              {selector("avFMall", "Mall", "mall", "Todos los malls", mallsF.map((m) => [m.id, m.nombre]))}
              {selector("avFCli", "Cliente", "cli", "Todos los clientes", clientes.map((c) => [c.id, c.nombre]))}
              {selector("avFTec", "Técnico", "tec", "Todos los técnicos", tecnicos)}
              <div className="fr av-fdate">
                <label id="avFFechaL">Fecha</label>
                <SelectorFechas
                  modo="rango"
                  a={borrador.desde ? deTexto(borrador.desde) : null}
                  b={borrador.desde ? deTexto(borrador.hasta || borrador.desde) : null}
                  max={tope}
                  puntos={puntos}
                  atajos={atajos}
                  onAplicar={(x, y) => filtrar({ ...borrador, suc: f.suc, desde: x ? aFecha(x) : "", hasta: x ? aFecha(y ?? x) : "" })}
                  disparador={({ abierto, abrir: abrirCal, ref }) => (
                    <button ref={ref} type="button" className="input dp-in" aria-labelledby="avFFechaL" aria-haspopup="dialog" aria-expanded={abierto} onClick={abrirCal}>
                      <span className={borrador.desde ? undefined : "ph"}>{rango(borrador) ?? "Cualquier fecha"}</span>
                      <IcCalendario />
                    </button>
                  )}
                />
              </div>
            </div>
            <div className="av-ff">
              <button type="button" className="btn-out sm" onClick={() => filtrar(F0)}>Limpiar</button>
              <button type="button" className="btn-pri sm" onClick={aplicar}>Ver resultados</button>
            </div>
          </div>
        )}
        {chips.length > 0 && (
          <div className="ms-chips" id="avChips">
            {chips.map((c) => (
              <button key={c.clave} type="button" className="ms-chip" aria-label={`Quitar filtro ${c.texto}`} onClick={() => filtrar(c.sin)}>
                {c.texto}
                <IcQuitar />
              </button>
            ))}
            <button type="button" className="ms-clear" onClick={limpiarTodo}>Limpiar todo</button>
          </div>
        )}
        {cuerpo}
        <Paginacion total={filas.length} pagina={pag.pagina} porPagina={e.por} opciones={[20, 50, 100]} unidad={["visita", "visitas"]} onPagina={(p) => setE((x) => ({ ...x, pagina: p }))} onPorPagina={(por) => setE((x) => ({ ...x, por, pagina: 1 }))} />
      </section>

      {vAbierta && abierta && <PanelVisita v={vAbierta} lista={abierta.lista} onIr={ir} onCerrar={cerrar} />}
    </main>
  );
}
