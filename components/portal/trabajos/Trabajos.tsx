"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { registrarDescarga } from "@/app/actions/notificaciones";
import { confirmarTrabajo, pedirOtraFecha } from "@/app/actions/portal";
import { Estado } from "@/components/ui/Campos";
import { CalendarioMes, SelectorFechas, useHoy, type EventoAgenda } from "@/components/ui/Fechas";
import { IcCheck, IcDer } from "@/components/ui/Iconos";
import { Kpis, type DefKpi } from "@/components/ui/Kpis";
import { Segmentado } from "@/components/ui/Barra";
import { PanelLateral } from "@/components/ui/PanelLateral";
import { useToast } from "@/components/ui/Toast";
import type { Trabajo } from "@/lib/datos/contratos/modulos";
import { aFecha, deTexto, DIA_MS, dmy, hhmm, MESES_L } from "@/lib/datos/reglas/fechas";
import { normalizar, plural } from "@/lib/datos/reglas/texto";
import { avDia, descargarIcs, MES3, slug, type SucursalMini } from "../comun";
import { conFecha } from "../datosSeguros";
import { useEntradaUrl } from "../useEntradaUrl";

// Trabajos planificados (prototipo: data-view="trabajos"): lo que agenda
// coordinación (calibraciones del plan, visitas por ticket) y lo que sale de
// las cotizaciones aprobadas. Calendario (por defecto) o lista, filtros por
// tipo, indicador y tienda, y descarga .ics de todos o de uno.

const TIPOS: Record<string, { l: string; c: string; o: string }> = {
  plan: { l: "Calibración del plan", c: "#6a4ce2", o: "Plan de calibración" },
  cot: { l: "Trabajo cotizado", c: "#f47230", o: "Cotización aprobada" },
  tk: { l: "Visita por ticket", c: "#257de0", o: "Ticket" },
  real: { l: "Visita realizada", c: "#b9b0c2", o: "Acta" },
};
const EST: Record<string, [string, string]> = { conf: ["ok", "Confirmado"], prop: ["amb", "Fecha propuesta"], repr: ["cur", "Pediste otra fecha"] };
const EST_ADM: Record<string, [string, string]> = { ...EST, repr: ["cur", "Pide otra fecha"] };
/** Origen o estado que la pantalla no conoce: etiqueta neutra, nunca un error. */
const TIPO_NEUTRO = { l: "Otro trabajo", c: "#8e8696", o: "Sin dato" };
const tipoDe = (o: string) => TIPOS[o] ?? TIPO_NEUTRO;
const ESTADO_NEUTRO: [string, string] = ["off", "Sin dato"];
const durTxt = (m: number) => (!m ? "Duración sin dato" : m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? " " + (m % 60) + " min" : ""}` : `${m} min`);
const minDia = (d: Date) => d.getHours() * 60 + d.getMinutes();
const valido = (x: Trabajo) => conFecha(x.inicio);
const horaTxt = (x: Trabajo) => {
  if (!valido(x)) return "—";
  const i = deTexto(x.inicio);
  return `${hhmm(minDia(i))}${x.duracion ? "–" + hhmm(minDia(i) + x.duracion) : ""}`;
};
const tituloDe = (x: Trabajo) => x.titulo || "Trabajo sin título";
const tecnicoDe = (x: Trabajo) => x.tecnico.nombre || "Técnico sin asignar";

interface VisitaHecha {
  folio: string;
  fecha: string;
  inicio: number;
  sucursalId: string;
}

interface Props {
  trabajos: Trabajo[];
  visitas: VisitaHecha[];
  sucursales: SucursalMini[];
  ahora: string;
  cliente: string;
  soloLectura: boolean;
  abrirInicial: string | null;
  /** Vista de administración: todos los clientes, solo lectura, filtro por cliente. */
  admin?: boolean;
  clientes?: { id: string; nombre: string }[];
}

type K = "" | "sem" | "mes" | "prop";

export function Trabajos({ trabajos, visitas, sucursales, ahora: ahoraTxt, cliente, soloLectura, abrirInicial, admin = false, clientes = [] }: Props) {
  const est = (e: string) => (admin ? EST_ADM : EST)[e] ?? ESTADO_NEUTRO;
  const hoy = useHoy();
  const toast = useToast();
  const suc = useMemo(() => new Map(sucursales.map((s) => [s.id, s])), [sucursales]);
  const [vista, setVista] = useState<"cal" | "lista">("cal");
  const [tipo, setTipo] = useState("");
  const [k, setK] = useState<K>("");
  const [tienda, setTienda] = useState("");
  const [cli, setCli] = useState("");
  const [anio, setAnio] = useState(hoy.getFullYear());
  const [mes, setMes] = useState(hoy.getMonth());
  const [dia, setDia] = useState<number | null>(+hoy);
  const [abierto, setAbierto] = useState<string | null>(abrirInicial && trabajos.some((t) => t.id === abrirInicial) ? abrirInicial : null);

  // La campana o «Mis cambios» piden otro trabajo (?id=) estando ya en la ruta.
  useEntradaUrl(["id"], ({ id }) => {
    if (id && trabajos.some((t) => t.id === id)) setAbierto(id);
  });
  useEffect(() => {
    // Quita ?id= de la URL sin volver a pedir la página (un router.replace remontaría la pantalla y cerraría el detalle).
    const u = new URL(window.location.href);
    if (!u.searchParams.has("id")) return;
    u.searchParams.delete("id");
    window.history.replaceState(window.history.state, "", u.pathname + u.search);
  });

  const ini = (x: Trabajo) => deTexto(x.inicio);
  const finSemana = +hoy + 7 * DIA_MS;
  const KF: Record<Exclude<K, "">, (x: Trabajo) => boolean> = {
    sem: (x) => +ini(x) >= +hoy && +ini(x) < finSemana,
    mes: (x) => +ini(x) >= +hoy && ini(x).getMonth() === hoy.getMonth() && ini(x).getFullYear() === hoy.getFullYear(),
    prop: (x) => x.estado === "prop",
  };
  const delCliente = (x: Trabajo) => !cli || x.clienteId === cli;
  const calza = (x: Trabajo) => valido(x) && delCliente(x) && (!tipo || x.origen === tipo) && (!k || KF[k](x)) && (!tienda || x.sucursalId === tienda);
  const prox = trabajos.filter((x) => valido(x) && +ini(x) >= +hoy && delCliente(x));
  const filtrados = prox.filter(calza);
  // Sin fecha válida: fuera del calendario y de los indicadores; en la lista, al final (con «Por confirmar» o sin indicador).
  const sinFecha = trabajos.filter((x) => !valido(x) && delCliente(x) && (!tipo || x.origen === tipo) && (!k || (k === "prop" && x.estado === "prop")) && (!tienda || x.sucursalId === tienda));
  const vacio = trabajos.length === 0;
  const nombre = (id: string) => (id ? suc.get(id)?.nombre ?? "Sucursal sin dato" : "Sin sucursal");

  const ahora = deTexto(ahoraTxt);
  const sig = prox.find((x) => +ini(x) >= +ahora) ?? prox[0];
  const porConf = prox.filter((x) => x.estado === "prop").length;
  const lead = vacio
    ? "Aún no hay trabajos planificados."
    : prox.length
      ? `${prox.length} ${plural(prox.length, "trabajo agendado", "trabajos agendados")}${sig ? ` · el próximo: ${avDia(ini(sig), hoy).startsWith("Hoy") ? "hoy" : avDia(ini(sig), hoy).toLowerCase()} a las ${horaTxt(sig).split("–")[0]} en ${nombre(sig.sucursalId)}` : ""}.`
      : "No hay trabajos agendados.";
  const kpis: DefKpi[] = [
    { clave: "sem", etiqueta: "Esta semana", color: "var(--purple)", valor: prox.filter(KF.sem).length, sub: "Próximos 7 días" },
    { clave: "mes", etiqueta: `En ${MESES_L[hoy.getMonth()]}`, color: "#257de0", valor: prox.filter(KF.mes).length, sub: "Lo que queda del mes" },
    { clave: "prop", etiqueta: "Por confirmar", color: "var(--amber-bar)", valor: porConf, sub: porConf ? (admin ? "Esperan la confirmación del cliente" : "DMC propuso una fecha: revísala") : "Todo confirmado", aviso: porConf > 0 },
  ];
  // Sin ningún trabajo, los indicadores quedan en 0 y su detalle en «—».
  if (vacio) for (const x of kpis) x.sub = "—";
  const tiendas = [...new Set(trabajos.filter(delCliente).map((x) => x.sucursalId))].filter((id) => id && suc.has(id)).sort((a, b) => nombre(a).localeCompare(nombre(b), "es"));
  const clientesCon = clientes.filter((c) => trabajos.some((x) => x.clienteId === c.id));
  const nFiltros = [tipo, k, tienda, cli].filter(Boolean).length;

  const elegirK = (c: string | null) => {
    const nk = (c ?? "") as K;
    setK(nk);
    if (nk) {
      setAnio(hoy.getFullYear());
      setMes(hoy.getMonth());
    }
    if (nk === "prop") setVista("lista");
  };
  const icsDe = (L: Trabajo[]) =>
    L.filter(valido).map((x) => {
      const s = suc.get(x.sucursalId);
      return { uid: `${x.id}-${slug(cliente || "dmc")}`, inicio: ini(x), minutos: x.duracion || 60, titulo: "DMC · " + tituloDe(x), lugar: s ? `${s.nombre}, ${s.comuna}` : "", descripcion: [tipoDe(x.origen).l, "Técnico: " + tecnicoDe(x), x.referencia].filter(Boolean).join(" · ") };
    });

  const fila = (x: Trabajo) => {
    const t = tipoDe(x.origen);
    const s = suc.get(x.sucursalId);
    return (
      <button key={x.id} type="button" className="tp-it" style={{ "--c": t.c } as React.CSSProperties} onClick={() => setAbierto(x.id)}>
        <span className="tp-h">
          <b>{horaTxt(x).split("–")[0]}</b>
          <small>{durTxt(x.duracion)}</small>
        </span>
        <span className="tp-b">
          <b>{tituloDe(x)}</b>
          <small>{s ? `${s.nombre} · ${s.comuna}` : nombre(x.sucursalId)}</small>
          <span className="tp-m">
            <span className="tp-tag" style={{ "--c": t.c } as React.CSSProperties}>{t.l}</span>
            {(x.origen === "cot" || x.origen === "tk") && x.referencia && <span className="tp-ref">{x.referencia.split(" · ")[0]}</span>}
            <span className="tp-tec">{tecnicoDe(x)}{x.apoyo ? " + " + x.apoyo.nombre.split(" ")[0] : ""}</span>
          </span>
        </span>
        {x.estado !== "conf" && <Estado tono={est(x.estado)[0]}>{est(x.estado)[1]}</Estado>}
        <IcDer />
      </button>
    );
  };

  // Calendario: los trabajos que calzan y, sin filtro de tipo ni indicador, las visitas ya realizadas del mes.
  const eventos: (EventoAgenda & { trabajo?: Trabajo; folio?: string })[] = [
    ...trabajos.filter(calza).map((x) => ({ id: x.id, inicio: ini(x), color: tipoDe(x.origen).c, hora: horaTxt(x).split("–")[0], texto: nombre(x.sucursalId), trabajo: x })),
    ...(tipo || k
      ? []
      : visitas
          .filter((v) => conFecha(v.fecha) && (!tienda || v.sucursalId === tienda) && deTexto(v.fecha).getFullYear() === anio && deTexto(v.fecha).getMonth() === mes)
          .map((v) => ({ id: "real:" + v.folio, inicio: new Date(+deTexto(v.fecha) + v.inicio * 60e3), color: TIPOS.real.c, texto: nombre(v.sucursalId), folio: v.folio }))),
  ];
  const sel = dia != null ? new Date(dia) : null;
  const delDia = sel && sel.getMonth() === mes && sel.getFullYear() === anio ? eventos.filter((e) => aFecha(e.inicio) === aFecha(sel)).sort((a, b) => +a.inicio - +b.inicio) : null;

  const x = abierto ? trabajos.find((t) => t.id === abierto) ?? null : null;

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
            title={filtrados.length ? undefined : "No hay trabajos con fecha para exportar"}
            onClick={() => {
              descargarIcs(icsDe(filtrados), `dmc-trabajos-${slug(cliente || "dmc")}.ics`, ahora);
              toast(`${filtrados.length} ${plural(filtrados.length, "trabajo descargado", "trabajos descargados")} para ${admin ? "el" : "tu"} calendario`);
              registrarDescarga("ics-trabajos", undefined, filtrados.length).catch(() => {});
            }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18M12 14v4M10 16h4" /></svg>
            {admin ? "Exportar .ics" : "Agregar a mi calendario"}
          </button>
        </div>
      </div>

      <Kpis kpis={kpis} activo={k || null} onElegir={elegirK} etiqueta="Resumen de trabajos" clase="tp-kpis" />

      <section className="card" style={{ marginTop: 16 }}>
        <div className="tp-bar">
          <div className="cr-tps tp-tps" role="group" aria-label="Tipo de trabajo">
            {([["", "Todos"], ["plan", "Calibraciones"], ["cot", "Cotizaciones"], ["tk", "Por ticket"]] as const).map(([c, l]) => (
              <button key={c} type="button" className="cr-tp" aria-pressed={tipo === c} onClick={() => setTipo(c)} disabled={vacio}>
                {c && <i className="tp-dot" style={{ background: TIPOS[c].c }} />}
                {l}
                <span>{c ? prox.filter((y) => y.origen === c).length : prox.length}</span>
              </button>
            ))}
          </div>
          <div className="tw-fil">
            {nFiltros > 0 && (
              <button type="button" className="btn-out sm" onClick={() => { setTipo(""); setK(""); setTienda(""); setCli(""); }}>
                Limpiar filtros
              </button>
            )}
            {admin && (
              <label className="ms-sel">
                <select value={cli} onChange={(e) => { setCli(e.target.value); setTienda(""); }} aria-label="Cliente" className={cli ? "on" : undefined} disabled={!clientesCon.length}>
                  <option value="">Todos los clientes ({clientesCon.length})</option>
                  {clientesCon.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </label>
            )}
            <label className="ms-sel">
              <select value={tienda} onChange={(e) => setTienda(e.target.value)} aria-label="Tienda" className={tienda ? "on" : undefined} disabled={!tiendas.length}>
                <option value="">Todas las tiendas ({tiendas.length})</option>
                {tiendas.map((id) => <option key={id} value={id}>{nombre(id)}</option>)}
              </select>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </label>
            <Segmentado clase="tp-vista" etiqueta="Vista" valor={vista} onCambio={(v) => setVista(v as "cal" | "lista")} opciones={[["cal", "Calendario"], ["lista", "Lista"]]} />
          </div>
        </div>

        {vista === "lista" ? (
          <div className="tp-lista">
            {vacio ? (
              <div className="ms-empty"><b>Aún no hay trabajos planificados</b>{admin ? "Cuando coordinación agende uno, aparecerá aquí." : "Cuando DMC agende uno, aparecerá aquí."}</div>
            ) : !filtrados.length && !sinFecha.length ? (
              <div className="ms-empty"><b>No hay trabajos con esos filtros</b>{nFiltros ? "Prueba con otra tienda o tipo, o limpia los filtros." : "No hay trabajos agendados desde hoy en adelante."}</div>
            ) : (
              <>
                {[...new Set(filtrados.map((y) => aFecha(ini(y))))].map((f) => {
                  const L = filtrados.filter((y) => aFecha(ini(y)) === f);
                  return (
                    <div key={f} className="tp-day">
                      <p className="tp-dh">{avDia(deTexto(f), hoy)}<span>{L.length} {plural(L.length, "trabajo", "trabajos")}</span></p>
                      {L.map(fila)}
                    </div>
                  );
                })}
                {sinFecha.length > 0 && (
                  <div className="tp-day">
                    <p className="tp-dh">Sin fecha<span>{sinFecha.length} {plural(sinFecha.length, "trabajo", "trabajos")}</span></p>
                    {sinFecha.map(fila)}
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="tp-calw">
            <CalendarioMes
              anio={anio}
              mes={mes}
              eventos={eventos}
              seleccionado={dia}
              onMes={(y, m) => { setAnio(y); setMes(m); setDia(null); }}
              onDia={(t) => {
                setDia((d) => (d === t && t !== +hoy ? null : t));
                // En pantallas chicas el detalle del día queda bajo el calendario: se lleva a la vista (prototipo: .tp-sel scrollIntoView).
                setTimeout(() => document.querySelector(".tp-sel")?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 0);
              }}
              leyenda={Object.values(TIPOS).map((t) => ({ color: t.c, texto: t.l }))}
              detalle={
                delDia && sel ? (
                  <div className="tp-sel">
                    <p className="tp-dh">{avDia(sel, hoy)}<span>{delDia.length ? `${delDia.length} ${plural(delDia.length, "evento", "eventos")}` : "Sin trabajos"}</span></p>
                    {delDia.map((e) =>
                      e.trabajo ? (
                        fila(e.trabajo)
                      ) : (
                        <Link key={e.id} className="tp-it" href={`/portal/visitas/${encodeURIComponent(e.folio ?? "")}`} style={{ "--c": TIPOS.real.c } as React.CSSProperties}>
                          <span className="tp-h"><b>{hhmm(minDia(e.inicio))}</b><small>Realizada</small></span>
                          <span className="tp-b"><b>Visita realizada · {e.folio}</b><small>{e.texto}</small></span>
                          <IcDer />
                        </Link>
                      )
                    )}
                    {!delDia.length && <p className="vd-none" style={{ padding: "4px 0 8px" }}>No hay nada agendado este día.</p>}
                  </div>
                ) : (
                  <p className="tp-tip">{vacio ? (admin ? "Aún no hay trabajos planificados. Cuando coordinación agende uno, aparecerá aquí." : "Aún no hay trabajos planificados. Cuando DMC agende uno, aparecerá aquí.") : admin ? "Toca un día para ver sus trabajos." : "Toca un día para ver su detalle. Los días pasados muestran las visitas ya realizadas."}</p>
                )
              }
            />
          </div>
        )}
      </section>
      <p className="tp-src">{admin ? "Trabajos de todos los clientes: los agenda coordinación y salen de las cotizaciones aprobadas." : "Se alimenta del sistema de coordinación de DMC y de las cotizaciones que apruebas."}</p>

      <PanelLateral
        abierto={!!x}
        onCerrar={() => setAbierto(null)}
        etiquetaCerrar="Cerrar trabajo"
        titulo={x ? (<>{tituloDe(x)}<Estado tono={est(x.estado)[0]}>{est(x.estado)[1]}</Estado></>) : ""}
        subtitulo={x ? `${nombre(x.sucursalId)} · ${valido(x) ? avDia(ini(x), hoy) : "Sin fecha"}` : ""}
        pie={(<><span className="sp" /><button type="button" className="btn-out" onClick={() => setAbierto(null)}>Cerrar</button></>)}
      >
        {x && (
          <DetalleTrabajo
            key={x.id + x.estado}
            x={x}
            s={suc.get(x.sucursalId)}
            soloLectura={soloLectura}
            admin={admin}
            nombreSucursal={nombre(x.sucursalId)}
            onIcs={() => {
              descargarIcs(icsDe([x]), `dmc-${slug(tituloDe(x))}.ics`, ahora);
              toast("Evento descargado: ábrelo para agregarlo a tu calendario");
              registrarDescarga("ics-trabajo", x.id).catch(() => {});
            }}
          />
        )}
      </PanelLateral>
    </main>
  );
}

function DetalleTrabajo({ x, s, soloLectura, admin, nombreSucursal, onIcs }: { x: Trabajo; s: SucursalMini | undefined; soloLectura: boolean; admin: boolean; nombreSucursal: string; onIcs: () => void }) {
  const hoy = useHoy();
  const toast = useToast();
  const t = tipoDe(x.origen);
  const conF = valido(x);
  const ini = conF ? deTexto(x.inicio) : new Date(NaN);
  const [pidiendo, setPidiendo] = useState(false);
  const [fecha, setFecha] = useState<Date | null>(null);
  const [motivo, setMotivo] = useState("");
  const [err, setErr] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const pasado = conF && +ini < +hoy;
  // Sin fecha válida no se confirma ni se pide otra (no hay qué confirmar).
  const acciones = !soloLectura && !pasado && conF;

  const confirmar = async () => {
    setOcupado(true);
    const r = await confirmarTrabajo(x.id);
    setOcupado(false);
    toast(r.ok ? "Fecha confirmada. El técnico queda agendado." : r.error);
  };
  const enviar = async () => {
    if (motivo.trim().length < 3) return setErr("Cuéntanos el motivo.");
    setOcupado(true);
    const r = await pedirOtraFecha(x.id, { fecha: fecha ? aFecha(fecha) : "", motivo });
    setOcupado(false);
    if (!r.ok) return setErr(r.campos?.motivo ?? r.error);
    toast("Solicitud enviada a coordinación");
  };
  const pedidoTxt = x.pedido ? `Motivo: ${x.pedido.motivo || "sin dato"}${x.pedido.fecha ? ` · ${admin ? "prefiere" : "prefieres"} el ${avDia(deTexto(x.pedido.fecha), hoy).toLowerCase()}` : ""}` : "";
  const mallDistinto = s?.mall && normalizar(s.mall) !== normalizar(s.nombre);

  return (
    <>
      {x.estado === "prop" && (
        <div className="cu-state amb">
          <i />
          <div><b>{admin ? "Fecha propuesta al cliente" : "DMC propone esta fecha"}</b><span>{admin ? "Espera que el cliente la confirme o pida otra." : "Confírmala o pide otra. Mientras no la confirmes, el técnico no viaja."}</span></div>
          {acciones && <button type="button" className="btn-pri sm" onClick={confirmar} disabled={ocupado}>Confirmar</button>}
        </div>
      )}
      {x.estado === "repr" && (
        <div className="cu-state cur">
          <i />
          <div><b>{admin ? "El cliente pidió otra fecha" : "Pediste otra fecha"}</b><span>{pedidoTxt}.{admin ? "" : " Coordinación te responde por correo."}</span></div>
        </div>
      )}
      <section className="cu-card tp-when" style={{ "--c": t.c } as React.CSSProperties}>
        {conF ? (
          <>
            <div className="tp-big">
              <span className="tp-cal"><small>{MES3[ini.getMonth()]}</small><b>{ini.getDate()}</b></span>
              <div><b>{avDia(ini, hoy)}</b><span>{horaTxt(x)} · {durTxt(x.duracion)}{x.duracion ? " aprox." : ""}</span></div>
            </div>
            <button type="button" className="btn-out sm" onClick={onIcs}>{admin ? "Exportar .ics" : "Agregar a mi calendario"}</button>
          </>
        ) : (
          <div className="tp-big">
            <span className="tp-cal"><small>—</small><b>?</b></span>
            <div><b>Sin fecha</b><span>Coordinación todavía no confirma el día y la hora.</span></div>
          </div>
        )}
      </section>
      <section className="cu-card">
        <div className="cu-ch"><div><h4>Qué se va a hacer</h4><p><span className="tp-tag" style={{ "--c": t.c } as React.CSSProperties}>{t.l}</span></p></div></div>
        {x.tareas.length ? (
          <ul className="tp-det">
            {x.tareas.map((d, i) => (<li key={i}><IcCheck tam={14} /><span>{d}</span></li>))}
          </ul>
        ) : (
          <p className="vd-none">Sin detalle de tareas.</p>
        )}
      </section>
      <section className="cu-card">
        <div className="cu-ch"><div><h4>Dónde y quién</h4></div></div>
        <dl className="cu-dl">
          <div><dt>Tienda</dt><dd>{s?.nombre ?? nombreSucursal}<small className="tk-dd">{mallDistinto ? s!.mall + " · " : ""}{s ? `${s.comuna}, ${s.region}` : ""}</small></dd></div>
          <div><dt>Técnico DMC</dt><dd>{tecnicoDe(x)}{x.apoyo && <small className="tk-dd">Con {x.apoyo.nombre}</small>}</dd></div>
          <div>
            <dt>Origen</dt>
            <dd>
              {t.o}
              <small className="tk-dd">{x.ticketId && !admin ? <Link className="pf-link" href={`/portal/tickets?id=${encodeURIComponent(x.ticketId)}`}>{x.referencia || x.ticketId}</Link> : x.referencia || "—"}</small>
            </dd>
          </div>
        </dl>
      </section>
      {!admin && <section className="cu-card">
        <div className="cu-ch"><div><h4>Para que todo salga bien</h4></div></div>
        <ul className="tp-det prep">
          <li><span>Avisa al personal de la tienda y, si aplica, a la administración del mall.</span></li>
          {x.duracion >= 120 && <li><span>El trabajo toma varias horas: conviene un horario de bajo flujo.</span></li>}
          <li><span>Ten a mano a alguien que firme el acta al terminar.</span></li>
        </ul>
      </section>}
      {x.estado !== "repr" && acciones && (
        <section className="cu-card">
          {!pidiendo ? (
            <div className="cu-ch">
              <div><h4>¿No les sirve la fecha?</h4><p>Pide otra y coordinación te propone una nueva.</p></div>
              <button type="button" className="btn-out sm" onClick={() => { setPidiendo(true); setTimeout(() => document.getElementById("tpMot")?.focus(), 20); }}>Pedir otra fecha</button>
            </div>
          ) : (
            <>
              <div className="cu-ch"><div><h4>Pedir otra fecha</h4><p>Coordinación revisa la agenda de técnicos y te propone una nueva.</p></div></div>
              <div className="cu-form" style={{ marginTop: 10 }}>
                <div className="fr">
                  <label id="tpFechaL">Fecha que prefieres <span className="pf-opt">(opcional)</span></label>
                  <SelectorFechas
                    modo="dia"
                    a={fecha}
                    b={null}
                    min={new Date(+hoy + DIA_MS)}
                    max={new Date(+hoy + 120 * DIA_MS)}
                    placeholder="Cualquier fecha cercana"
                    etiqueta={fecha ? `Fecha que prefieres: ${dmy(fecha)}` : "Fecha que prefieres: cualquier fecha cercana"}
                    onAplicar={(a) => setFecha(a)}
                  />
                </div>
                <div className="fr">
                  <label htmlFor="tpMot">Motivo</label>
                  <input className={"input" + (err ? " err" : "")} id="tpMot" maxLength={200} placeholder="Ej.: inventario ese día" autoComplete="off" value={motivo} onChange={(e) => { setMotivo(e.target.value); setErr(""); }} onKeyDown={(e) => { if (e.key === "Enter") enviar(); }} aria-describedby="tpMotMsg" />
                  <p className="msg" id="tpMotMsg" role={err ? "alert" : undefined}>{err}</p>
                </div>
              </div>
              <div className="cu-edf">
                <button type="button" className="btn-out sm" onClick={() => { setPidiendo(false); setErr(""); }}>Cancelar</button>
                <button type="button" className="btn-pri sm" onClick={enviar} disabled={ocupado}>Enviar</button>
              </div>
            </>
          )}
        </section>
      )}
    </>
  );
}
