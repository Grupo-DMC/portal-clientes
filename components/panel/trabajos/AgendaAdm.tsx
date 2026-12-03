"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { registrarDescarga } from "@/app/actions/notificaciones";
import { agendarTrabajo, cancelarTrabajo, marcarConfirmado, reprogramarTrabajo } from "@/app/actions/panel/trabajos";
import { avDia, descargarIcs } from "@/components/portal/comun";
import { durTxt, ESTADO_NEUTRO, horaTxt, minDia, tecnicoDe, tipoDe, TIPOS, tituloDe, valido } from "@/components/portal/trabajos/comun";
import { useEntradaUrl } from "@/components/portal/useEntradaUrl";
import { Segmentado } from "@/components/ui/Barra";
import { BotonConfirmar } from "@/components/ui/BotonConfirmar";
import { Estado } from "@/components/ui/Campos";
import { SelectorFechas, useHoy } from "@/components/ui/Fechas";
import { IcAbajo, IcCheck, IcDer, IcIzq } from "@/components/ui/Iconos";
import { Kpis, type DefKpi } from "@/components/ui/Kpis";
import { PanelLateral } from "@/components/ui/PanelLateral";
import { useToast } from "@/components/ui/Toast";
import type { PersonaDmc } from "@/lib/datos/contratos/comun";
import type { OrigenTrabajo, Trabajo } from "@/lib/datos/contratos/modulos";
import { aFecha, deTexto, DIA_MS, dmy, hhmm, MESES_L } from "@/lib/datos/reglas/fechas";
import { plural } from "@/lib/datos/reglas/texto";
import { cmp, useAccion } from "../comun";
import type { ClienteMini, TiendaMini } from "../tickets/comunAdm";
import { DIAS_AGENDA, DURACIONES, ERR_FECHA, HORAS, POR_ORIGEN, validarTrabajo } from "./reglas";

// Agenda de trabajos de todos los clientes (prototipo: data-view="adm-trabajos",
// renderTW, twOpen y twNuevo): KPIs, filtros por tipo, cliente y técnico,
// calendario o lista, panel para confirmar, reprogramar o cancelar y
// «+ Agendar trabajo». Lo que se agenda aquí lo ve el cliente en su portal.

export interface TicketAgendable {
  id: string;
  clienteId: string;
  sucursalId: string;
  tipo: string;
}

/** ?nuevo=1&cliente=&sucursal=&cot= (desde Cotizaciones): el formulario llega prellenado. */
export interface TrabajoNuevo {
  cliente: string;
  sucursal: string;
  cot: string;
  titulo: string;
  tareas: string;
}

interface Props {
  trabajos: Trabajo[];
  clientes: ClienteMini[];
  tiendas: TiendaMini[];
  tecnicos: PersonaDmc[];
  tickets: TicketAgendable[];
  ahora: string;
  /** ?id=<trabajo> (campana, «Mis cambios», despachos). */
  abrirInicial: string | null;
  nuevoInicial: TrabajoNuevo | null;
}

const EST: Record<string, [string, string]> = { conf: ["ok", "Confirmado"], prop: ["amb", "Fecha propuesta"], repr: ["open", "Pide otra fecha"] };
const est = (e: string) => EST[e] ?? ESTADO_NEUTRO;
const ORIGENES: OrigenTrabajo[] = ["plan", "cot", "tk"];

type K = "" | "sem" | "hoy" | "repr" | "prop";

export function AgendaAdm({ trabajos, clientes, tiendas, tecnicos, tickets, ahora: ahoraTxt, abrirInicial, nuevoInicial }: Props) {
  const hoy = useHoy();
  const toast = useToast();
  const mapaCli = useMemo(() => new Map(clientes.map((c) => [c.id, c])), [clientes]);
  const mapaTienda = useMemo(() => new Map(tiendas.map((s) => [s.id, s])), [tiendas]);
  const nombreCli = (id: string) => mapaCli.get(id)?.nombre ?? "Cliente";
  const nombreTienda = (id: string) => mapaTienda.get(id)?.nombre ?? "Sucursal sin dato";

  const [vista, setVista] = useState<"cal" | "lista">("cal");
  const [tipo, setTipo] = useState("");
  const [k, setK] = useState<K>("");
  const [cli, setCli] = useState("");
  const [tec, setTec] = useState("");
  const inicial = abrirInicial ? trabajos.find((t) => t.id === abrirInicial && valido(t)) : undefined;
  const dia0 = inicial ? deTexto(inicial.inicio.slice(0, 10)) : hoy;
  const [mes, setMes] = useState({ anio: dia0.getFullYear(), mes: dia0.getMonth() });
  const [dia, setDia] = useState<number | null>(+dia0);
  const [abierto, setAbierto] = useState<string | null>(inicial?.id ?? null);
  // n: cada apertura monta un formulario nuevo.
  const [nuevo, setNuevo] = useState<{ inicial: TrabajoNuevo | null; n: number } | null>(nuevoInicial ? { inicial: nuevoInicial, n: 0 } : null);
  const abrirNuevo = (x: TrabajoNuevo | null) => setNuevo((y) => ({ inicial: x, n: (y?.n ?? 0) + 1 }));
  const verDia = (fecha: Date) => {
    setMes({ anio: fecha.getFullYear(), mes: fecha.getMonth() });
    setDia(+new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate()));
  };

  useEntradaUrl(["id", "nuevo"], (v) => {
    const t = v.id ? trabajos.find((y) => y.id === v.id && valido(y)) : undefined;
    if (t) {
      setNuevo(null);
      verDia(deTexto(t.inicio));
      setAbierto(t.id);
    } else if (v.nuevo === "1") {
      setAbierto(null);
      abrirNuevo(nuevoInicial);
    }
  });
  // Los parámetros de entrada se consumen y se quitan de la URL sin volver a pedir la página.
  useEffect(() => {
    const u = new URL(window.location.href);
    const nombres = ["id", "nuevo", "cliente", "sucursal", "cot"];
    if (!nombres.some((n) => u.searchParams.has(n))) return;
    for (const n of nombres) u.searchParams.delete(n);
    window.history.replaceState(window.history.state, "", u.pathname + u.search);
  });

  const ini = (x: Trabajo) => deTexto(x.inicio);
  const todos = trabajos.filter((x) => valido(x) && +ini(x) >= +hoy).sort((a, b) => a.inicio.localeCompare(b.inicio));
  const TWK: { k: Exclude<K, "">; l: string; c: string; f: (x: Trabajo) => boolean; s: (L: Trabajo[]) => string }[] = [
    { k: "sem", l: "Esta semana", c: "var(--purple)", f: (x) => +ini(x) < +hoy + 7 * DIA_MS, s: (L) => { const n = new Set(L.map((x) => x.clienteId)).size; return `${n} ${plural(n, "cliente", "clientes")}`; } },
    { k: "hoy", l: "Hoy", c: "#257de0", f: (x) => aFecha(ini(x)) === aFecha(hoy), s: (L) => { const n = new Set(L.map((x) => x.tecnico.id)).size; return `${n} ${plural(n, "técnico", "técnicos")} en terreno`; } },
    { k: "repr", l: "Piden otra fecha", c: "var(--red)", f: (x) => x.estado === "repr", s: (L) => (L.length ? "Propón una fecha nueva" : "Nada pendiente") },
    { k: "prop", l: "Esperan al cliente", c: "var(--amber-bar)", f: (x) => x.estado === "prop", s: () => "Fecha propuesta sin confirmar" },
  ];
  const kf = TWK.find((x) => x.k === k);
  const filtrados = todos.filter((x) => (!kf || kf.f(x)) && (!tipo || x.origen === tipo) && (!cli || x.clienteId === cli) && (!tec || x.tecnico.id === tec || x.apoyo?.id === tec));
  const kpis: DefKpi[] = TWK.map((x) => {
    const L = todos.filter(x.f);
    return { clave: x.k, etiqueta: x.l, color: x.c, valor: L.length, sub: x.s(L), alerta: x.k === "repr" && L.length > 0 };
  });
  const elegirK = (c: string | null) => {
    const nk = (c ?? "") as K;
    setK(nk);
    if (nk === "hoy") verDia(hoy);
    else if (nk) setVista("lista");
  };
  const nClientes = new Set(todos.map((x) => x.clienteId)).size;
  const lead = todos.length
    ? `${todos.length} ${plural(todos.length, "trabajo agendado", "trabajos agendados")} para ${nClientes} ${plural(nClientes, "cliente", "clientes")} · ${todos.filter((x) => x.origen === "cot").length} por cotización · ${todos.filter((x) => x.origen === "tk").length} por tickets.`
    : "No hay trabajos agendados desde hoy.";
  const clisCon = [...new Set(todos.map((x) => x.clienteId))].map((id) => ({ id, nombre: nombreCli(id) })).sort((a, b) => cmp(a.nombre, b.nombre));

  const exportar = (L: Trabajo[], archivo: string) =>
    descargarIcs(
      L.map((x) => {
        const s = mapaTienda.get(x.sucursalId);
        return { uid: `${x.id}-dmc`, inicio: ini(x), minutos: x.duracion || 60, titulo: `DMC · ${nombreCli(x.clienteId)} · ${tituloDe(x)}`, lugar: s ? `${s.nombre}, ${s.comuna}` : "", descripcion: [tipoDe(x.origen).l, "Técnico: " + tecnicoDe(x), x.referencia].filter(Boolean).join(" · ") };
      }),
      archivo,
      deTexto(ahoraTxt)
    );

  const fila = (x: Trabajo) => {
    const t = tipoDe(x.origen);
    const s = mapaTienda.get(x.sucursalId);
    const e = est(x.estado);
    return (
      <button key={x.id} type="button" className="tp-it" style={{ "--c": t.c } as React.CSSProperties} onClick={() => setAbierto(x.id)}>
        <span className="tp-h">
          <b>{horaTxt(x).split("–")[0]}</b>
          <small>{durTxt(x.duracion)}</small>
        </span>
        <span className="tp-b">
          <b>{tituloDe(x)}</b>
          <small><b className="tw-cli">{nombreCli(x.clienteId)}</b> · {nombreTienda(x.sucursalId)}{s?.comuna ? ` · ${s.comuna}` : ""}</small>
          <span className="tp-m">
            <span className="tp-tag" style={{ "--c": t.c } as React.CSSProperties}>{t.l}</span>
            {x.origen !== "plan" && x.referencia && <span className="tp-ref">{x.referencia.split(" · ")[0]}</span>}
            <span className="tp-tec">{tecnicoDe(x)}{x.apoyo ? " + " + x.apoyo.nombre.split(" ")[0] : ""}</span>
          </span>
        </span>
        {x.estado !== "conf" && <Estado tono={e[0]}>{e[1]}</Estado>}
        <IcDer />
      </button>
    );
  };

  const x = abierto ? trabajos.find((t) => t.id === abierto && valido(t)) ?? null : null;
  const select = (etiqueta: string, valor: string, vacio: string, opciones: [string, string][], onCambio: (v: string) => void) => (
    <label className="ms-sel">
      <select value={valor} onChange={(e) => onCambio(e.target.value)} aria-label={etiqueta} className={valor ? "on" : undefined}>
        <option value="">{vacio}</option>
        {opciones.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <IcAbajo />
    </label>
  );

  return (
    <main className="pc-main">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">Trabajos planificados</h2>
          <p className="pc-sub ms-lead">{lead}</p>
        </div>
        <div className="ed-hb">
          <button
            type="button"
            className="btn-out ms-btn"
            disabled={!filtrados.length}
            title={filtrados.length ? undefined : "No hay trabajos para exportar"}
            onClick={() => {
              exportar(filtrados, "dmc-agenda.ics");
              toast(`${filtrados.length} ${plural(filtrados.length, "trabajo descargado", "trabajos descargados")} para el calendario`);
              registrarDescarga("ics-trabajos", undefined, filtrados.length).catch(() => {});
            }}
          >
            Exportar .ics
          </button>
          <button type="button" className="btn-pri ms-btn" onClick={() => abrirNuevo(null)}>+ Agendar trabajo</button>
        </div>
      </div>

      <Kpis kpis={kpis} activo={k || null} onElegir={elegirK} etiqueta="Resumen de la agenda" clase="tw-kpis" />

      <section className="card" style={{ marginTop: 16 }}>
        <div className="tp-bar">
          <div className="cr-tps tp-tps" role="group" aria-label="Tipo de trabajo">
            {["", ...ORIGENES].map((c) => (
              <button key={c} type="button" className="cr-tp" aria-pressed={tipo === c} onClick={() => setTipo(c)}>
                {c && <i className="tp-dot" style={{ background: TIPOS[c].c }} />}
                {c === "" ? "Todos" : c === "plan" ? "Calibraciones" : c === "cot" ? "Cotizaciones" : "Por ticket"}
                <span>{c ? todos.filter((y) => y.origen === c).length : todos.length}</span>
              </button>
            ))}
          </div>
          <div className="tw-fil">
            {select("Cliente", cli, "Todos los clientes", clisCon.map((c) => [c.id, c.nombre]), setCli)}
            {select("Técnico", tec, "Todos los técnicos", tecnicos.map((t) => [t.id, t.nombre]), setTec)}
            <Segmentado clase="tp-vista" etiqueta="Vista" valor={vista} onCambio={(v) => setVista(v as "cal" | "lista")} opciones={[["cal", "Calendario"], ["lista", "Lista"]]} />
          </div>
        </div>

        {vista === "lista" ? (
          <div className="tp-lista">
            {!filtrados.length ? (
              <div className="ms-empty">
                <b>{todos.length ? "No hay trabajos con esos filtros" : "No hay trabajos agendados"}</b>
                {todos.length ? "Prueba con otro cliente, técnico o tipo." : "Usa «+ Agendar trabajo» para el primero."}
              </div>
            ) : (
              [...new Set(filtrados.map((y) => y.inicio.slice(0, 10)))].map((f) => {
                const L = filtrados.filter((y) => y.inicio.slice(0, 10) === f);
                return (
                  <div key={f} className="tp-day">
                    <p className="tp-dh">{avDia(deTexto(f), hoy)}<span>{L.length} {plural(L.length, "trabajo", "trabajos")}</span></p>
                    {L.map(fila)}
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div className="tp-calw">
            <Calendario
              anio={mes.anio}
              mes={mes.mes}
              trabajos={filtrados}
              seleccionado={dia}
              nombreCli={nombreCli}
              fila={fila}
              onMes={(anio, m) => { setMes({ anio, mes: m }); setDia(null); }}
              onHoy={() => verDia(hoy)}
              onDia={(t) => {
                setDia((d) => (d === t ? null : t));
                setTimeout(() => document.querySelector(".tp-sel")?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 0);
              }}
            />
          </div>
        )}
      </section>
      <p className="tp-src">Se alimenta del sistema de coordinación y de las cotizaciones aprobadas. Lo que agendes aquí lo ve el cliente en su portal.</p>

      {x && !nuevo && (
        <PanelTrabajo
          key={x.id}
          x={x}
          trabajos={trabajos}
          tienda={mapaTienda.get(x.sucursalId)}
          nombreTienda={nombreTienda(x.sucursalId)}
          nombreCli={nombreCli}
          tecnicos={tecnicos}
          onCerrar={() => setAbierto(null)}
          onFecha={verDia}
        />
      )}

      {nuevo && (
        <NuevoTrabajo
          key={nuevo.n}
          inicial={nuevo.inicial}
          clientes={clientes}
          tiendas={tiendas}
          tecnicos={tecnicos}
          tickets={tickets}
          onCerrar={() => setNuevo(null)}
          onCreado={(id, fecha) => {
            setNuevo(null);
            setK("");
            setTipo("");
            setCli("");
            setTec("");
            verDia(fecha);
            setAbierto(id);
          }}
        />
      )}
    </main>
  );
}

// ── Calendario de la agenda (cliente en cada evento y carga de técnicos) ────
function Calendario({ anio: y, mes: m, trabajos, seleccionado, nombreCli, fila, onMes, onHoy, onDia }: { anio: number; mes: number; trabajos: Trabajo[]; seleccionado: number | null; nombreCli: (id: string) => string; fila: (x: Trabajo) => React.ReactNode; onMes: (anio: number, mes: number) => void; onHoy: () => void; onDia: (t: number) => void }) {
  const hoy = useHoy();
  const off = (new Date(y, m, 1).getDay() + 6) % 7;
  const nd = new Date(y, m + 1, 0).getDate();
  const delDia = (f: Date) => {
    const clave = aFecha(f);
    return trabajos.filter((x) => x.inicio.slice(0, 10) === clave);
  };
  const cargaDe = (L: Trabajo[]) => new Set(L.map((x) => x.tecnico.id)).size;
  const mover = (d: number) => {
    const f = new Date(y, m + d, 1);
    onMes(f.getFullYear(), f.getMonth());
  };
  const sel = seleccionado === null ? null : new Date(seleccionado);
  const lista = sel && sel.getMonth() === m && sel.getFullYear() === y ? delDia(sel) : null;
  return (
    <>
      <div className="tp-ch">
        <div className="tp-nav">
          <button type="button" className="pc-ib" aria-label="Mes anterior" onClick={() => mover(-1)}><IcIzq /></button>
          <h3>{MESES_L[m][0].toUpperCase() + MESES_L[m].slice(1)} {y}</h3>
          <button type="button" className="pc-ib" aria-label="Mes siguiente" onClick={() => mover(1)}><IcDer /></button>
          <button type="button" className="btn-out sm" onClick={onHoy}>Hoy</button>
        </div>
        <div className="tp-ley">
          {ORIGENES.map((o) => <span key={o}><i style={{ background: TIPOS[o].c }} />{TIPOS[o].l}</span>)}
          <span><i style={{ background: "var(--red)" }} />Pide otra fecha</span>
        </div>
      </div>
      <div className="tp-grid">
        {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((w) => <span key={w} className="tp-wd">{w}</span>)}
        {Array.from({ length: off }, (_, i) => <span key={"o" + i} className="tp-c out" />)}
        {Array.from({ length: nd }, (_, i) => {
          const f = new Date(y, m, i + 1);
          const t = +f;
          const es = delDia(f);
          const n = cargaDe(es);
          return (
            <button key={t} type="button" className={["tp-c", t === +hoy && "hoy", seleccionado === t && "sel", t < +hoy && "pas"].filter(Boolean).join(" ")} aria-label={`${i + 1} de ${MESES_L[m]}: ${es.length ? `${es.length} ${plural(es.length, "trabajo", "trabajos")}` : "sin trabajos"}`} onClick={() => onDia(t)}>
              <span className="n">{i + 1}</span>
              {es.slice(0, 3).map((x) => (
                <span key={x.id} className={"tp-ev" + (x.estado === "repr" ? " warn" : "")} style={{ "--c": tipoDe(x.origen).c } as React.CSSProperties}>
                  <b>{horaTxt(x).split("–")[0]}</b> {nombreCli(x.clienteId)}
                </span>
              ))}
              {es.length > 3 && <span className="tp-more">+{es.length - 3} más · {n} {plural(n, "técnico", "técnicos")}</span>}
              <span className="tp-dots">{es.slice(0, 4).map((x) => <i key={x.id} style={{ background: x.estado === "repr" ? "var(--red)" : tipoDe(x.origen).c }} />)}</span>
            </button>
          );
        })}
      </div>
      {lista && sel ? (
        <div className="tp-sel">
          <p className="tp-dh">{avDia(sel, hoy)}<span>{lista.length ? `${lista.length} ${plural(lista.length, "trabajo", "trabajos")} · ${cargaDe(lista)} ${plural(cargaDe(lista), "técnico", "técnicos")}` : "Sin trabajos"}</span></p>
          {lista.map(fila)}
          {!lista.length && <p className="vd-none" style={{ padding: "4px 0 8px" }}>No hay nada agendado este día.</p>}
        </div>
      ) : (
        <p className="tp-tip">Toca un día para ver su agenda.</p>
      )}
    </>
  );
}

// ── Campos de cuándo y quién (panel de un trabajo y «+ Agendar trabajo») ────
interface Cuando { fecha: Date | null; hora: string; duracion: number; tecnico: string; apoyo: string }

function CamposCuando({ v, onCambio, err, tecnicos, sinTecnico }: { v: Cuando; onCambio: (x: Partial<Cuando>) => void; err: Record<string, string>; tecnicos: PersonaDmc[]; sinTecnico?: string }) {
  const hoy = useHoy();
  // Un trabajo que viene de otro sistema puede traer hora, duración o técnico fuera de las listas: se conservan.
  const horas = !v.hora || HORAS.includes(v.hora) ? HORAS : [v.hora, ...HORAS];
  const duraciones = DURACIONES.includes(v.duracion) ? DURACIONES : [...DURACIONES, v.duracion].sort((a, b) => a - b);
  const m = (k: string, id: string) => <p className="msg" id={id} role={err[k] ? "alert" : undefined}>{err[k] ?? ""}</p>;
  const cls = (k: string) => "input" + (err[k] ? " err" : "");
  const opciones = tecnicos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>);
  return (
    <div className="tw-form">
      <div className="fr">
        <label id="twFL">Fecha</label>
        <SelectorFechas modo="dia" a={v.fecha} b={null} min={hoy} max={new Date(+hoy + DIAS_AGENDA * DIA_MS)} placeholder="Elegir fecha" etiqueta={v.fecha ? `Fecha: ${dmy(v.fecha)}` : "Elegir fecha"} onAplicar={(a) => onCambio({ fecha: a })} />
        {m("fecha", "twFMsg")}
      </div>
      <div className="fr">
        <label htmlFor="twH">Hora</label>
        <select className={cls("hora")} id="twH" value={v.hora} onChange={(e) => onCambio({ hora: e.target.value })} aria-describedby="twHMsg">
          {horas.map((h) => <option key={h} value={h}>{h === "00:00" ? "Sin hora" : h}</option>)}
        </select>
        {m("hora", "twHMsg")}
      </div>
      <div className="fr">
        <label htmlFor="twD">Duración</label>
        <select className={cls("duracion")} id="twD" value={v.duracion} onChange={(e) => onCambio({ duracion: Number(e.target.value) })} aria-describedby="twDMsg">
          {duraciones.map((d) => <option key={d} value={d}>{durTxt(d)}</option>)}
        </select>
        {m("duracion", "twDMsg")}
      </div>
      <div className="fr">
        <label htmlFor="twT">Técnico</label>
        <select className={cls("tecnico")} id="twT" value={v.tecnico} onChange={(e) => onCambio({ tecnico: e.target.value })} aria-describedby="twTMsg">
          {sinTecnico && <option value="">{sinTecnico}</option>}
          {opciones}
        </select>
        {m("tecnico", "twTMsg")}
      </div>
      <div className="fr">
        <label htmlFor="twA">Apoyo</label>
        <select className={cls("apoyo")} id="twA" value={v.apoyo} onChange={(e) => onCambio({ apoyo: e.target.value })} aria-describedby="twAMsg">
          <option value="">Sin apoyo</option>
          {opciones}
        </select>
        {m("apoyo", "twAMsg")}
      </div>
    </div>
  );
}

// ── Panel de un trabajo (prototipo: twOpen) ─────────────────────────────────
interface PropsTrabajo {
  x: Trabajo;
  trabajos: Trabajo[];
  nombreCli: (id: string) => string;
  tecnicos: PersonaDmc[];
  onCerrar: () => void;
  onFecha: (d: Date) => void;
}

function PanelTrabajo({ tienda, nombreTienda, ...p }: PropsTrabajo & { tienda: TiendaMini | undefined; nombreTienda: string }) {
  const { x, nombreCli, onCerrar } = p;
  const hoy = useHoy();
  const toast = useToast();
  const ini = deTexto(x.inicio);
  const t = tipoDe(x.origen);
  const e = est(x.estado);
  const cliente = nombreCli(x.clienteId);
  return (
    <PanelLateral
      abierto
      onCerrar={onCerrar}
      etiquetaCerrar="Cerrar trabajo"
      titulo={<>{tituloDe(x)}<Estado tono={e[0]}>{e[1]}</Estado></>}
      subtitulo={`${cliente} · ${nombreTienda} · ${avDia(ini, hoy)}`}
      pie={<><span className="sp" /><button type="button" className="btn-out" onClick={onCerrar}>Cerrar</button></>}
    >
      {/* Se vuelve a montar cuando cambian los datos: el formulario parte de lo guardado. */}
      <Reprogramar key={`${x.inicio}|${x.estado}|${x.tecnico.id}|${x.apoyo?.id ?? ""}|${x.duracion}`} {...p} />
      <section className="cu-card">
        <div className="cu-ch"><div><h4>Qué se va a hacer</h4><p><span className="tp-tag" style={{ "--c": t.c } as React.CSSProperties}>{t.l}</span></p></div></div>
        {x.tareas.length ? (
          <ul className="tp-det">{x.tareas.map((d, i) => <li key={i}><IcCheck tam={14} /><span>{d}</span></li>)}</ul>
        ) : (
          <p className="vd-none">Sin detalle de tareas.</p>
        )}
      </section>
      <section className="cu-card">
        <div className="cu-ch">
          <div><h4>Dónde y origen</h4></div>
          <button
            type="button"
            className="btn-out sm"
            onClick={() => {
              descargarIcs([{ uid: `${x.id}-dmc`, inicio: ini, minutos: x.duracion || 60, titulo: `DMC · ${cliente} · ${tituloDe(x)}`, lugar: tienda ? `${tienda.nombre}, ${tienda.comuna}` : "", descripcion: [t.l, "Técnico: " + tecnicoDe(x), x.referencia].filter(Boolean).join(" · ") }], `dmc-trabajo-${x.id}.ics`, ini);
              toast("Evento descargado: ábrelo para agregarlo a tu calendario");
              registrarDescarga("ics-trabajo", x.id).catch(() => {});
            }}
          >
            Exportar .ics
          </button>
        </div>
        <dl className="cu-dl">
          <div><dt>Cliente</dt><dd>{cliente}</dd></div>
          <div><dt>Tienda</dt><dd>{nombreTienda}<small className="tk-dd">{tienda ? [tienda.comuna, tienda.region].filter(Boolean).join(", ") : ""}</small></dd></div>
          <div>
            <dt>Origen</dt>
            <dd>
              {t.o}
              <small className="tk-dd">{x.ticketId ? <Link className="pf-link" href={`/panel/tickets?id=${encodeURIComponent(x.ticketId)}`}>{x.referencia || x.ticketId}</Link> : x.referencia || "—"}</small>
            </dd>
          </div>
        </dl>
      </section>
    </PanelLateral>
  );
}

/** Avisos del trabajo (pide otra fecha, sin confirmar, choque) y «Reprogramar o cambiar técnico». */
function Reprogramar({ x, trabajos, nombreCli, tecnicos, onCerrar, onFecha }: PropsTrabajo) {
  const hoy = useHoy();
  const toast = useToast();
  const correr = useAccion();
  const ini = deTexto(x.inicio);
  const [v, setV] = useState<Cuando>({ fecha: deTexto(x.inicio.slice(0, 10)), hora: hhmm(minDia(ini)), duracion: x.duracion || 60, tecnico: x.tecnico.id, apoyo: x.apoyo?.id ?? "" });
  const [ya, setYa] = useState(x.estado === "conf");
  const [err, setErr] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const cliente = nombreCli(x.clienteId);
  // Un técnico que ya no está activo sigue apareciendo en su trabajo.
  const opciones = [x.tecnico, x.apoyo].reduce<PersonaDmc[]>((L, p) => (p && p.id && !L.some((y) => y.id === p.id) ? [p, ...L] : L), tecnicos);
  const nombreTec = opciones.find((p) => p.id === v.tecnico)?.nombre ?? tecnicoDe(x);

  // Choque: el técnico elegido ya tiene otro trabajo que se cruza con ese horario.
  const desde = v.fecha ? +v.fecha + (Number(v.hora.slice(0, 2)) * 60 + Number(v.hora.slice(3))) * 60e3 : NaN;
  const choque = trabajos.filter((z) => {
    if (z.id === x.id || !valido(z) || !v.tecnico || (z.tecnico.id !== v.tecnico && z.apoyo?.id !== v.tecnico)) return false;
    const a = +deTexto(z.inicio);
    return a < desde + v.duracion * 60e3 && desde < a + (z.duracion || 60) * 60e3;
  });

  const guardar = async () => {
    if (!v.fecha) return setErr({ fecha: ERR_FECHA });
    setOcupado(true);
    setErr({});
    const r = await correr(reprogramarTrabajo(x.id, { fecha: aFecha(v.fecha), hora: v.hora, duracion: v.duracion, tecnico: v.tecnico, apoyo: v.apoyo && v.apoyo !== v.tecnico ? v.apoyo : null, coordinado: ya }));
    setOcupado(false);
    if (!r.ok) return setErr(r.campos ?? {});
    toast(r.datos.aviso);
    onFecha(v.fecha);
  };
  const confirmar = async () => {
    setOcupado(true);
    const r = await correr(marcarConfirmado(x.id));
    setOcupado(false);
    if (r.ok) toast("Marcado como confirmado");
  };
  const cancelar = async () => {
    setOcupado(true);
    const r = await correr(cancelarTrabajo(x.id));
    setOcupado(false);
    if (!r.ok) return;
    toast("Trabajo cancelado. El cliente recibe el aviso.");
    onCerrar();
  };
  const repr = x.estado === "repr";
  const pedido = x.pedido ? [`Motivo: ${x.pedido.motivo || "sin dato"}`, x.pedido.fecha ? `prefieren el ${avDia(deTexto(x.pedido.fecha), hoy).toLowerCase()}` : ""].filter(Boolean).join(" · ") : "Sin motivo anotado.";

  return (
    <>
      {repr && (
        <div className="cu-state pide">
          <i />
          <div><b>{cliente} pidió otra fecha</b><span>{pedido}</span></div>
        </div>
      )}
      {x.estado === "prop" && +ini >= +hoy && (
        <div className="cu-state amb">
          <i />
          <div><b>Esperando que el cliente confirme</b><span>Mientras no confirme, el técnico no viaja.</span></div>
          <button type="button" className="btn-out sm" onClick={confirmar} disabled={ocupado}>Marcar confirmado</button>
        </div>
      )}
      {choque.length > 0 && (
        <div className="cu-state sus" role="status">
          <i />
          <div><b>{nombreTec} tiene otro trabajo a esa hora</b><span>{choque.map((z) => `${horaTxt(z)} · ${nombreCli(z.clienteId)}`).join(" · ")}</span></div>
        </div>
      )}
      <section className="cu-card at-adm">
        <div className="cu-ch">
          <div><h4>{repr ? "Proponer nueva fecha" : "Reprogramar o cambiar técnico"}</h4><p>El cliente ve el cambio en su portal.</p></div>
        </div>
        <CamposCuando v={v} onCambio={(c) => { setV((y) => ({ ...y, ...c })); setErr({}); }} err={err} tecnicos={opciones} />
        <label className="tw-chk">
          <input type="checkbox" checked={ya} onChange={(e) => setYa(e.target.checked)} /> Ya lo coordiné con el cliente (queda confirmado)
        </label>
        <div className="cu-edf">
          <BotonConfirmar className="btn-out sm cu-danger" textoConfirmar="¿Cancelar? Toca de nuevo" onConfirmar={cancelar} disabled={ocupado}>Cancelar trabajo</BotonConfirmar>
          <span className="sp" style={{ flex: 1 }} />
          <button type="button" className="btn-pri sm" onClick={guardar} disabled={ocupado}>{repr ? "Proponer fecha" : "Guardar cambios"}</button>
        </div>
      </section>
    </>
  );
}

// ── Agendar un trabajo nuevo (prototipo: twNuevo y twRef) ───────────────────
function NuevoTrabajo({ inicial, clientes, tiendas, tecnicos, tickets, onCerrar, onCreado }: { inicial: TrabajoNuevo | null; clientes: ClienteMini[]; tiendas: TiendaMini[]; tecnicos: PersonaDmc[]; tickets: TicketAgendable[]; onCerrar: () => void; onCreado: (id: string, fecha: Date) => void }) {
  const hoy = useHoy();
  const toast = useToast();
  const correr = useAccion();
  const elegibles = clientes.filter((c) => c.elegible);
  const cliIni = inicial && elegibles.some((c) => c.id === inicial.cliente) ? inicial.cliente : "";
  const sucIni = inicial && tiendas.some((s) => s.id === inicial.sucursal && s.clienteId === cliIni && s.activa) ? inicial.sucursal : "";
  const origenIni: OrigenTrabajo = inicial?.cot ? "cot" : "plan";
  const base = POR_ORIGEN[origenIni];
  const [cli, setCli] = useState(cliIni);
  const [suc, setSuc] = useState(sucIni);
  const [origen, setOrigen] = useState<OrigenTrabajo>(origenIni);
  const [folio, setFolio] = useState(inicial?.cot ?? "");
  const [ticket, setTicket] = useState("");
  const [titulo, setTitulo] = useState((inicial?.titulo || base.titulo).slice(0, 80));
  const [tareas, setTareas] = useState((inicial?.tareas || base.tareas).slice(0, 600));
  const [v, setV] = useState<Cuando>({ fecha: null, hora: "10:00", duracion: base.duracion, tecnico: "", apoyo: "" });
  const [estado, setEstado] = useState<"prop" | "conf">("prop");
  const [err, setErr] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);
  const cuerpo = useRef<HTMLDivElement>(null);
  const delCliente = tiendas.filter((s) => s.clienteId === cli && s.activa);
  const abiertos = tickets.filter((t) => (!cli || t.clienteId === cli) && (!suc || t.sucursalId === suc));
  const ticketElegido = abiertos.some((t) => t.id === ticket) ? ticket : "";

  useEffect(() => {
    const t = setTimeout(() => document.getElementById(cliIni ? "twNTit" : "twNCli")?.focus(), 30);
    return () => clearTimeout(t);
  }, [cliIni]);

  const limpia = (k: string) => setErr((e) => ({ ...e, [k]: "" }));
  const cambiarOrigen = (o: OrigenTrabajo) => {
    setOrigen(o);
    setTitulo(POR_ORIGEN[o].titulo);
    setTareas(POR_ORIGEN[o].tareas);
    setV((y) => ({ ...y, duracion: POR_ORIGEN[o].duracion }));
    setErr({});
  };
  const crear = async () => {
    const datos = {
      clienteId: cli,
      sucursalId: suc,
      origen,
      ...(origen === "cot" ? { folio: folio.trim().toUpperCase() } : {}),
      ...(origen === "tk" ? { ticketId: ticketElegido } : {}),
      titulo: titulo.trim(),
      tareas: tareas.split("\n").map((z) => z.trim()).filter(Boolean),
      inicio: v.fecha ? `${aFecha(v.fecha)}T${v.hora}:00` : "",
      duracion: v.duracion,
      tecnico: v.tecnico,
      apoyo: v.apoyo && v.apoyo !== v.tecnico ? v.apoyo : null,
      estado,
    };
    const campos = validarTrabajo(datos, aFecha(hoy));
    setErr(campos);
    if (Object.keys(campos).length || !v.fecha) {
      setTimeout(() => cuerpo.current?.querySelector(".msg:not(:empty)")?.closest(".fr")?.scrollIntoView({ block: "center" }), 0);
      return;
    }
    setEnviando(true);
    const r = await correr(agendarTrabajo(datos));
    setEnviando(false);
    if (!r.ok) return setErr(r.campos ?? {});
    toast(`Trabajo agendado para el ${dmy(v.fecha)}${estado === "prop" ? ": esperando que el cliente confirme" : ""}`);
    onCreado(r.datos.id, v.fecha);
  };
  const m = (k: string, id: string) => <p className="msg" id={id} role={err[k] ? "alert" : undefined}>{err[k] ?? ""}</p>;
  const cls = (k: string) => "input" + (err[k] ? " err" : "");

  return (
    <PanelLateral
      abierto
      onCerrar={onCerrar}
      etiquetaCerrar="Cerrar"
      titulo="Agendar trabajo"
      subtitulo="Aparece en el calendario del cliente y en la agenda del técnico."
      pie={
        <>
          <button type="button" className="btn-out" onClick={onCerrar}>Cancelar</button>
          <span className="sp" />
          <button type="button" className="btn-pri" onClick={crear} disabled={enviando}>{enviando ? "Agendando…" : "Agendar"}</button>
        </>
      }
    >
      <div className="tk-form" ref={cuerpo}>
        <section className="tk-sec">
          <h3><i>1</i>Cliente y tienda</h3>
          <div className="g2">
            <div className="fr">
              <label htmlFor="twNCli">Cliente</label>
              <select className={cls("cliente")} id="twNCli" value={cli} aria-describedby="twNCliMsg" onChange={(e) => { setCli(e.target.value); setSuc(""); limpia("cliente"); }}>
                <option value="">Elige el cliente</option>
                {elegibles.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
              {m("cliente", "twNCliMsg")}
            </div>
            <div className="fr">
              <label htmlFor="twNSuc">Tienda</label>
              <select className={cls("sucursal")} id="twNSuc" value={suc} disabled={!cli} aria-describedby="twNSucMsg" onChange={(e) => { setSuc(e.target.value); limpia("sucursal"); }}>
                <option value="">{cli ? `Elige una tienda (${delCliente.length})` : "Elige primero el cliente"}</option>
                {delCliente.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
              </select>
              {m("sucursal", "twNSucMsg")}
            </div>
          </div>
        </section>
        <section className="tk-sec">
          <h3><i>2</i>Qué trabajo</h3>
          <div className="fr">
            <label id="twOrL">Origen</label>
            <div className="pc-seg tk-seg tw-orig" role="group" aria-labelledby="twOrL">
              {ORIGENES.map((o) => (
                <button key={o} type="button" aria-pressed={origen === o} onClick={() => { if (o !== origen) cambiarOrigen(o); }}>
                  <i style={{ background: TIPOS[o].c }} />
                  {o === "plan" ? "Plan" : o === "cot" ? "Cotización" : "Ticket"}
                </button>
              ))}
            </div>
          </div>
          {origen === "plan" && <p className="ed-hint">Plan mensual de {elegibles.find((c) => c.id === cli)?.nombre ?? "el cliente"}.</p>}
          {origen === "cot" && (
            <div className="fr">
              <label htmlFor="twNCot">Folio de la cotización aprobada</label>
              <input className={cls("folio")} id="twNCot" maxLength={20} placeholder="COT-2026-0450" autoComplete="off" value={folio} aria-describedby="twNCotMsg" onChange={(e) => { setFolio(e.target.value); limpia("folio"); }} />
              {m("folio", "twNCotMsg")}
            </div>
          )}
          {origen === "tk" && (
            <div className="fr">
              <label htmlFor="twNTk">Ticket</label>
              <select className={cls("ticket")} id="twNTk" value={ticketElegido} aria-describedby="twNTkMsg" onChange={(e) => { setTicket(e.target.value); limpia("ticket"); }}>
                <option value="">{abiertos.length ? "Elige el ticket" : "No hay tickets abiertos en esta tienda"}</option>
                {abiertos.map((t) => <option key={t.id} value={t.id}>{t.id} · {t.tipo}</option>)}
              </select>
              {m("ticket", "twNTkMsg")}
            </div>
          )}
          <div className="fr">
            <label htmlFor="twNTit">Título</label>
            <input className={cls("titulo")} id="twNTit" maxLength={80} autoComplete="off" value={titulo} aria-describedby="twNTitMsg" onChange={(e) => { setTitulo(e.target.value); limpia("titulo"); }} />
            {m("titulo", "twNTitMsg")}
          </div>
          <div className="fr">
            <label htmlFor="twNDet">Tareas <span className="pf-opt">una por línea</span></label>
            <textarea className="input" id="twNDet" maxLength={600} value={tareas} onChange={(e) => setTareas(e.target.value)} />
          </div>
        </section>
        <section className="tk-sec">
          <h3><i>3</i>Cuándo y quién</h3>
          <CamposCuando v={v} onCambio={(c) => { setV((y) => ({ ...y, ...c })); for (const k of Object.keys(c)) limpia(k); }} err={err} tecnicos={tecnicos} sinTecnico="Elige el técnico" />
          <div className="cu-radio">
            <label>
              <input type="radio" name="twNEst" checked={estado === "prop"} onChange={() => setEstado("prop")} />
              <span><b>Proponer al cliente</b><small>Le llega para confirmar. El técnico no viaja hasta que confirme.</small></span>
            </label>
            <label>
              <input type="radio" name="twNEst" checked={estado === "conf"} onChange={() => setEstado("conf")} />
              <span><b>Ya está coordinado</b><small>Queda confirmado de inmediato.</small></span>
            </label>
          </div>
        </section>
      </div>
    </PanelLateral>
  );
}
