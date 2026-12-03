"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { asignarTecnico, cambiarPrioridad, cerrarTicket, contactosDeCliente, crearTicket, enviarMensajeTicket, marcarEnTienda, reabrirTicket, resolverTicket } from "@/app/actions/panel/tickets";
import { folioVisible, tieneFolio } from "@/components/portal/datosSeguros";
import { CamposTiposPrioridad, dur, Ext, minutos, plazo, Pri, Resumen, SelectorPrioridad, SLA, SYS_TICKETS, Tipo, tkEst, tkTipo, vigente } from "@/components/portal/tickets/comun";
import { useEntradaUrl } from "@/components/portal/useEntradaUrl";
import { Buscador } from "@/components/ui/Barra";
import { CampoTelefono, Estado, Fila } from "@/components/ui/Campos";
import { useHoy } from "@/components/ui/Fechas";
import { IcAbajo } from "@/components/ui/Iconos";
import { Kpis, type DefKpi } from "@/components/ui/Kpis";
import { Lista } from "@/components/ui/Lista";
import { Paginacion, paginar } from "@/components/ui/Paginacion";
import { PanelLateral } from "@/components/ui/PanelLateral";
import { useToast } from "@/components/ui/Toast";
import type { PersonaDmc, Resultado } from "@/lib/datos/contratos/comun";
import type { PrioridadTicket, Ticket } from "@/lib/datos/contratos/modulos";
import { deTexto, MESES_L } from "@/lib/datos/reglas/fechas";
import { iniciales, normalizar, plural } from "@/lib/datos/reglas/texto";
import { AvatarCliente, cmp, useAccion } from "../comun";
import type { ClienteMini, TiendaMini } from "./comunAdm";
import { ERR_MENSAJE, ERR_SOLUCION, ERR_TECNICO, MIN_MENSAJE, MIN_SOLUCION, validarTicketAdm } from "./reglas";

// Tickets de todos los clientes (prototipo: data-view="adm-tickets", renderAT):
// KPIs, buscador, filtros por cliente y técnico, tabla o tarjetas, panel con
// las acciones del admin según el estado y «+ Nuevo ticket» a nombre de un
// cliente. La conversación completa y los informes siguen en el sistema de tickets.

type K = "vig" | "sin" | "venc" | "conf" | "todos";

interface Props {
  tickets: Ticket[];
  clientes: ClienteMini[];
  tiendas: TiendaMini[];
  tecnicos: PersonaDmc[];
  /** Corte de los datos: el plazo de 48 h se cuenta hasta aquí. */
  ahora: string;
  /** ?id=<ticket> (campana, «Mis cambios», agenda). */
  abrirInicial: string | null;
  /** ?nuevo=1&cliente=&sucursal= */
  nuevoInicial: { cliente: string; sucursal: string } | null;
}

const KPIS: { k: K; l: string; c: string; f: (t: Ticket, ahora: Date) => boolean }[] = [
  { k: "vig", l: "Vigentes", c: "var(--purple)", f: vigente },
  { k: "sin", l: "Sin técnico", c: "var(--amber-bar)", f: (t) => t.estado === "ingresado" },
  { k: "venc", l: "Fuera de plazo", c: "var(--red)", f: (t, ahora) => vigente(t) && !!t.creado && minutos(deTexto(t.creado), ahora) > SLA },
  { k: "conf", l: "Esperan al cliente", c: "var(--green)", f: (t) => t.estado === "resuelto" },
  { k: "todos", l: "Todos", c: "var(--grey)", f: () => true },
];

/** La tienda tal como la pide el resumen del ticket. */
const resumenTienda = (s: TiendaMini | undefined) => s && { id: s.id, nombre: s.nombre, comuna: s.comuna, region: s.region, mall: null, activa: s.activa };

const F0 = { k: "vig" as K, q: "", cli: "", tec: "", pagina: 1, por: 50 };

export function TicketsAdm({ tickets, clientes, tiendas, tecnicos, ahora: ahoraTxt, abrirInicial, nuevoInicial }: Props) {
  const hoy = useHoy();
  const ahora = useMemo(() => deTexto(ahoraTxt), [ahoraTxt]);
  const mapaCli = useMemo(() => new Map(clientes.map((c) => [c.id, c])), [clientes]);
  const mapaTienda = useMemo(() => new Map(tiendas.map((s) => [s.id, s])), [tiendas]);
  const [f, setF] = useState(F0);
  const cambia = (x: Partial<typeof F0>, pagina = true) => setF((y) => ({ ...y, ...x, ...(pagina ? { pagina: 1 } : {}) }));
  const [abierto, setAbierto] = useState<{ id: string; lista: string[] } | null>(abrirInicial && tickets.some((t) => t.id === abrirInicial) ? { id: abrirInicial, lista: [] } : null);
  // n: cada apertura monta un formulario nuevo.
  const [nuevo, setNuevo] = useState<{ cliente: string; sucursal: string; n: number } | null>(nuevoInicial ? { ...nuevoInicial, n: 0 } : null);
  const abrirNuevo = (cliente: string, sucursal: string) => setNuevo((x) => ({ cliente, sucursal, n: (x?.n ?? 0) + 1 }));

  useEntradaUrl(["id", "nuevo", "cliente", "sucursal"], (v) => {
    if (v.id && tickets.some((t) => t.id === v.id)) {
      setNuevo(null);
      setAbierto({ id: v.id, lista: [] });
    } else if (v.nuevo === "1") {
      setAbierto(null);
      abrirNuevo(v.cliente ?? "", v.sucursal ?? "");
    }
  });
  // Los parámetros de entrada se consumen y se quitan de la URL sin volver a pedir la página.
  useEffect(() => {
    const u = new URL(window.location.href);
    const nombres = ["id", "nuevo", "cliente", "sucursal"];
    if (!nombres.some((n) => u.searchParams.has(n))) return;
    for (const n of nombres) u.searchParams.delete(n);
    window.history.replaceState(window.history.state, "", u.pathname + u.search);
  });

  const nombreCli = (id: string) => mapaCli.get(id)?.nombre ?? "Cliente";
  const nombreTienda = (id: string) => mapaTienda.get(id)?.nombre ?? "Tienda";
  const kf = KPIS.find((x) => x.k === f.k)!;
  const q = normalizar(f.q.trim());
  const filas = tickets
    .filter(
      (t) =>
        kf.f(t, ahora) &&
        (!f.cli || t.clienteId === f.cli) &&
        (!f.tec || (f.tec === "sin" ? !t.tecnico : t.tecnico?.id === f.tec)) &&
        (!q || normalizar([t.id, nombreCli(t.clienteId), nombreTienda(t.sucursalId), t.tecnico?.nombre, t.equipo?.modelo, t.equipo?.serie, ...t.tipos.map((k) => tkTipo(k)[1])].filter(Boolean).join(" ")).includes(q))
    )
    .sort((a, b) => b.creado.localeCompare(a.creado));
  const pg = paginar(filas, f.pagina, f.por);

  const kpis: DefKpi[] = KPIS.map((x) => {
    const L = tickets.filter((t) => x.f(t, ahora));
    const n = new Set(L.map((t) => t.clienteId)).size;
    const sub = x.k === "vig" ? `en ${n} ${plural(n, "cliente", "clientes")}` : x.k === "sin" ? "Asígnales un técnico" : x.k === "venc" ? "Más de 48 h sin resolver" : x.k === "conf" ? "Resueltos sin confirmar" : "Incluye cerrados";
    return { clave: x.k, etiqueta: x.l, color: x.c, valor: L.length.toLocaleString("es-CL"), sub, alerta: x.k === "venc" && L.length > 0 };
  });

  const mes = tickets.filter((t) => t.creado && t.resuelto && deTexto(t.resuelto).getMonth() === hoy.getMonth() && deTexto(t.resuelto).getFullYear() === hoy.getFullYear());
  const aTiempo = mes.filter((t) => minutos(deTexto(t.creado), deTexto(t.resuelto!)) <= SLA).length;
  const prom = mes.length ? mes.reduce((a, t) => a + minutos(deTexto(t.creado), deTexto(t.resuelto!)), 0) / mes.length : 0;
  const nCli = new Set(tickets.map((t) => t.clienteId)).size;
  const lead = tickets.length
    ? `${tickets.length.toLocaleString("es-CL")} ${plural(tickets.length, "ticket", "tickets")} de ${nCli} ${plural(nCli, "cliente", "clientes")} · ${mes.length} ${plural(mes.length, "resuelto", "resueltos")} en ${MESES_L[hoy.getMonth()]}${mes.length ? `, ${Math.round((aTiempo / mes.length) * 100)}% dentro de 48 h y en ${dur(prom)} promedio` : ""}.`
    : "Aún no hay tickets registrados.";

  const clisCon = [...new Set(tickets.map((t) => t.clienteId))].map((id) => ({ id, nombre: nombreCli(id) })).sort((a, b) => cmp(a.nombre, b.nombre));
  /** Última actividad: el movimiento más reciente con fecha o el ingreso. */
  const ultima = (t: Ticket) => {
    const x = [...t.movimientos].reverse().find((m) => m.fecha)?.fecha || t.creado;
    return x ? `Act. hace ${dur(minutos(deTexto(x), ahora))}` : "";
  };

  const x = abierto ? tickets.find((t) => t.id === abierto.id) ?? null : null;
  const nav = abierto ? (abierto.lista.includes(abierto.id) ? abierto.lista : filas.map((t) => t.id)) : [];
  const pos = abierto ? nav.indexOf(abierto.id) : -1;
  const mover = (d: number) => {
    const id = nav[pos + d];
    if (pos >= 0 && id) setAbierto({ id, lista: nav });
  };
  const abrir = (id: string) => setAbierto({ id, lista: filas.map((t) => t.id) });

  // Flechas ← → entre tickets mientras no se escribe en un campo (prototipo: atSheet).
  const teclas = useRef(mover);
  useEffect(() => {
    teclas.current = mover;
  });
  useEffect(() => {
    if (!x) return;
    const fn = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const a = document.activeElement as HTMLElement | null;
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
      teclas.current(e.key === "ArrowLeft" ? -1 : 1);
    };
    document.addEventListener("keydown", fn);
    return () => document.removeEventListener("keydown", fn);
  }, [x]);

  const select = (etiqueta: string, valor: string, todos: string, opciones: [string, string][], onCambio: (v: string) => void) => (
    <label className="ms-sel">
      <select value={valor} onChange={(e) => onCambio(e.target.value)} aria-label={etiqueta} className={valor ? "on" : undefined}>
        <option value="">{todos}</option>
        {opciones.map(([v, l]) => (
          <option key={v} value={v}>{l}</option>
        ))}
      </select>
      <IcAbajo />
    </label>
  );

  return (
    <main className="pc-main">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">Tickets</h2>
          <p className="pc-sub ms-lead">{lead}</p>
        </div>
        <div className="ed-hb">
          <a className="btn-out ms-btn" href={SYS_TICKETS} target="_blank" rel="noopener">
            Abrir sistema de tickets
            <Ext />
          </a>
          <button type="button" className="btn-pri ms-btn" onClick={() => abrirNuevo(f.cli, "")}>
            + Nuevo ticket
          </button>
        </div>
      </div>

      <Kpis kpis={kpis} activo={f.k} onElegir={(k) => cambia({ k: (k as K | null) ?? "vig" })} etiqueta="Resumen de tickets" clase="tk-kpis at-kpis" />

      <section className="card" style={{ marginTop: 16 }}>
        <div className="ms-bar">
          <Buscador valor={f.q} onCambio={(v) => cambia({ q: v })} placeholder="Buscar ticket, cliente, tienda, serie o técnico" etiqueta="Buscar ticket" />
          <span className="ms-count">{filas.length} {plural(filas.length, "ticket", "tickets")}</span>
          {select("Cliente", f.cli, "Todos los clientes", clisCon.map((c) => [c.id, c.nombre]), (v) => cambia({ cli: v }))}
          {select("Técnico", f.tec, "Todos los técnicos", [["sin", "Sin asignar"], ...tecnicos.map((t): [string, string] => [t.id, t.nombre])], (v) => cambia({ tec: v }))}
        </div>
        {!filas.length ? (
          <div className="ms-empty">
            <b>{tickets.length ? "No hay tickets con esos criterios" : "Aún no hay tickets"}</b>
            {tickets.length ? "Prueba con otro indicador, cliente o técnico." : "Cuando un cliente reporte una falla, aparecerá aquí."}
          </div>
        ) : (
          <Lista
            filas={pg.visibles}
            clave={(t) => t.id}
            onAbrir={(t) => abrir(t.id)}
            etiquetaFila={(t) => `Ver resumen de ${folioVisible(t.id)}`}
            claseTabla="tk-tbl"
            encabezadoFlecha="Ver resumen"
            columnas={[
              { encabezado: "Ticket", celda: (t) => (<><b className="tk-id">{folioVisible(t.id)}</b><Tipo t={t} /></>) },
              {
                encabezado: "Cliente y tienda",
                celda: (t) => (
                  <span className="as-cli">
                    <AvatarCliente c={{ nombre: nombreCli(t.clienteId), logo: mapaCli.get(t.clienteId)?.logo ?? null }} />
                    <span><b>{nombreCli(t.clienteId)}</b><small>{nombreTienda(t.sucursalId)}</small></span>
                  </span>
                ),
              },
              {
                encabezado: "Técnico",
                celda: (t) => (t.tecnico ? (<span className="av-tec"><span className="av-ta">{iniciales(t.tecnico.nombre)}</span><span>{t.tecnico.nombre}</span></span>) : <span className="at-sin">Sin asignar</span>),
              },
              { encabezado: "Prioridad", celda: (t) => <Pri k={t.prioridad} /> },
              { encabezado: "Plazo", celda: (t) => { const p = plazo(t, ahora); return <span className={"tk-sla " + p.c}>{p.txt}</span>; } },
              { encabezado: "Estado", celda: (t) => { const e = tkEst(t.estado); return (<><Estado tono={e[0]}>{e[1]}</Estado><small>{ultima(t)}</small></>); } },
            ]}
            tarjeta={(t) => {
              const p = plazo(t, ahora);
              const e = tkEst(t.estado);
              return (
                <>
                  <div className="ms-cd-h">
                    <div>
                      <b>{folioVisible(t.id)}</b>
                      <small>{nombreCli(t.clienteId)} · {nombreTienda(t.sucursalId)}</small>
                    </div>
                    <Estado tono={e[0]}>{e[1]}</Estado>
                  </div>
                  <div className="tk-cdm">
                    <Tipo t={t} />
                    <Pri k={t.prioridad} />
                    <span className={"tk-sla " + p.c}>{p.txt}</span>
                    {!t.tecnico && <span className="at-sin">Sin técnico</span>}
                  </div>
                </>
              );
            }}
          />
        )}
        <Paginacion total={filas.length} pagina={pg.pagina} porPagina={f.por} opciones={[20, 50, 100]} onPagina={(p) => cambia({ pagina: p }, false)} onPorPagina={(n) => cambia({ por: n })} />
      </section>

      <section className="card tk-more">
        <div>
          <b>¿Necesitas más?</b>
          <span>Conversación completa, informes mensuales por cliente, SLA por zona y equipos que vuelven a fallar están en el sistema de tickets.</span>
        </div>
        <a className="btn-out ms-btn" href={SYS_TICKETS + "/reportes"} target="_blank" rel="noopener">
          Ver reportes
          <Ext />
        </a>
      </section>

      <PanelLateral
        abierto={!!x && !nuevo}
        onCerrar={() => setAbierto(null)}
        etiquetaCerrar="Cerrar resumen"
        anterior={{ onClick: () => mover(-1), deshabilitado: pos <= 0, etiqueta: "Ticket anterior" }}
        siguiente={{ onClick: () => mover(1), deshabilitado: pos < 0 || pos >= nav.length - 1, etiqueta: "Ticket siguiente" }}
        titulo={x ? (<>{folioVisible(x.id)}<Estado tono={tkEst(x.estado)[0]}>{tkEst(x.estado)[1]}</Estado></>) : ""}
        subtitulo={x ? `${nombreCli(x.clienteId)} · ${nombreTienda(x.sucursalId)}` : ""}
        pie={x && (
          <>
            <button type="button" className="btn-out" onClick={() => setAbierto(null)}>Cerrar</button>
            <span className="sp" />
            <a className="btn-pri" href={tieneFolio(x.id) ? `${SYS_TICKETS}/tickets/${encodeURIComponent(x.id)}` : SYS_TICKETS} target="_blank" rel="noopener">
              Ver en el sistema de tickets
              <Ext />
            </a>
          </>
        )}
      >
        {x && (
          <>
            <Acciones key={`${x.id}|${x.estado}|${x.tecnico?.id ?? ""}`} t={x} tienda={nombreTienda(x.sucursalId)} tecnicos={tecnicos} />
            <Resumen t={x} s={resumenTienda(mapaTienda.get(x.sucursalId))} ahora={ahora} admin cliente={nombreCli(x.clienteId)} />
          </>
        )}
      </PanelLateral>

      {nuevo && (
        <NuevoTicket
          key={nuevo.n}
          inicial={nuevo}
          clientes={clientes}
          tiendas={tiendas}
          tecnicos={tecnicos}
          onCerrar={() => setNuevo(null)}
          onCreado={(id) => {
            setNuevo(null);
            cambia({ k: "vig", q: "", cli: "", tec: "" });
            setAbierto({ id, lista: [] });
          }}
        />
      )}
    </main>
  );
}

// ── Acciones del admin (prototipo: atAcciones) ──────────────────────────────
function Acciones({ t, tienda, tecnicos }: { t: Ticket; tienda: string; tecnicos: PersonaDmc[] }) {
  const toast = useToast();
  const correr = useAccion();
  const [tec, setTec] = useState(t.tecnico?.id ?? "");
  const [sol, setSol] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const opciones = t.tecnico && !tecnicos.some((x) => x.id === t.tecnico!.id) ? [t.tecnico, ...tecnicos] : tecnicos;
  const nombreTec = (id: string) => opciones.find((x) => x.id === id)?.nombre ?? "";

  const hacer = async <T,>(p: () => Promise<Resultado<T>>, listo: string) => {
    setOcupado(true);
    setErr({});
    const r = await correr(p());
    setOcupado(false);
    if (r.ok) toast(listo);
    else setErr(r.campos ?? {});
    return r.ok;
  };
  const asignar = () => {
    if (!tec) return setErr({ tecnico: ERR_TECNICO });
    if (tec === t.tecnico?.id) return void toast(`Ya está asignado a ${t.tecnico.nombre}`);
    void hacer(() => asignarTecnico(t.id, tec), `${t.id} asignado a ${nombreTec(tec)}`);
  };
  const resolver = () => {
    if (sol.trim().length < MIN_SOLUCION) return setErr({ solucion: ERR_SOLUCION });
    void hacer(() => resolverTicket(t.id, sol), `${t.id} resuelto. El cliente tiene 72 h para confirmarlo.`);
  };
  const enviar = async () => {
    if (ocupado) return;
    if (msg.trim().length < MIN_MENSAJE) return setErr({ mensaje: ERR_MENSAJE });
    if (await hacer(() => enviarMensajeTicket(t.id, msg), "Mensaje enviado al cliente")) setMsg("");
  };
  const reabrir = () => void hacer(() => reabrirTicket(t.id), `${t.id} reabierto`);
  const m = (k: string, id: string) => (
    <p className="msg" id={id} role={err[k] ? "alert" : undefined}>{err[k] ?? ""}</p>
  );
  const selector = (vacio: string | null) => (
    <select className={"input" + (err.tecnico ? " err" : "")} id="atTecSel" aria-label="Técnico" aria-describedby="atTecSelMsg" value={tec} onChange={(e) => { setTec(e.target.value); setErr({}); }}>
      {vacio !== null && <option value="">{vacio}</option>}
      {opciones.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
    </select>
  );

  return (
    <section className="cu-card at-adm">
      <div className="cu-ch">
        <div><h4>Acciones de admin</h4><p>Lo que hagas aquí lo ve el cliente en su portal.</p></div>
      </div>
      <div className="at-acts">
        {t.estado === "ingresado" && (
          <>
            <div className="at-row">
              {selector("Elige un técnico")}
              <button type="button" className="btn-pri sm" onClick={asignar} disabled={ocupado}>Asignar</button>
            </div>
            {m("tecnico", "atTecSelMsg")}
          </>
        )}
        {t.estado === "asignado" && (
          <>
            <div className="at-row">
              {selector(t.tecnico ? null : "Elige un técnico")}
              <button type="button" className="btn-out sm" onClick={asignar} disabled={ocupado}>Reasignar</button>
            </div>
            {m("tecnico", "atTecSelMsg")}
            <button type="button" className="cu-opt" onClick={() => void hacer(() => marcarEnTienda(t.id), "Marcado: técnico en tienda")} disabled={ocupado}>
              <b>Marcar técnico en tienda</b>
              <small>{t.tecnico?.nombre || "El técnico"} llegó a {tienda}.</small>
            </button>
          </>
        )}
        {t.estado === "visita" && (
          <>
            <div className="fr">
              <label htmlFor="atSol">Solución</label>
              <textarea className={"input" + (err.solucion ? " err" : "")} id="atSol" maxLength={400} placeholder="Qué se hizo y cómo quedó el sistema" value={sol} onChange={(e) => { setSol(e.target.value); setErr({}); }} aria-describedby="atSolMsg" />
              {m("solucion", "atSolMsg")}
            </div>
            <div className="at-row end">
              <button type="button" className="btn-pri sm" onClick={resolver} disabled={ocupado}>Marcar como resuelto</button>
            </div>
          </>
        )}
        {t.estado === "resuelto" && (
          <div className="cu-opts">
            <button type="button" className="cu-opt" onClick={() => void hacer(() => cerrarTicket(t.id), `${t.id} cerrado`)} disabled={ocupado}>
              <b>Cerrar ticket</b>
              <small>El cliente confirmó la solución por otro medio.</small>
            </button>
            <button type="button" className="cu-opt" onClick={reabrir} disabled={ocupado}>
              <b>Reabrir</b>
              <small>{t.tecnico ? "Vuelve a «En visita» y deja la solución sin efecto." : "Queda ingresado y deja la solución sin efecto."}</small>
            </button>
          </div>
        )}
        {t.estado === "cerrado" && (
          <button type="button" className="cu-opt" onClick={reabrir} disabled={ocupado}>
            <b>Reabrir ticket</b>
            <small>{t.tecnico ? "Si la falla volvió, vuelve a «En visita» con el mismo técnico." : "Si la falla volvió, queda ingresado para asignarle técnico."}</small>
          </button>
        )}
      </div>
      <div className="fr" style={{ marginTop: 12 }}>
        <label id="atPriL">Prioridad</label>
        <SelectorPrioridad
          valor={t.prioridad}
          etiquetadoPor="atPriL"
          deshabilitado={ocupado}
          onCambio={(k: PrioridadTicket) => { if (k !== t.prioridad) void hacer(() => cambiarPrioridad(t.id, k), "Prioridad actualizada"); }}
        />
      </div>
      <div className="fr" style={{ marginTop: 12 }}>
        <label htmlFor="atMsg">Mensaje al cliente</label>
        {t.estado === "cerrado" ? (
          <p className="ed-hint" id="atMsg">Está cerrado: reábrelo para escribirle al cliente.</p>
        ) : (
          <>
            <div className="at-row">
              <input className={"input" + (err.mensaje ? " err" : "")} id="atMsg" maxLength={300} placeholder="Ej.: El técnico llega mañana a las 10:00" autoComplete="off" value={msg} onChange={(e) => { setMsg(e.target.value); setErr({}); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void enviar(); } }} aria-describedby="atMsgMsg" />
              <button type="button" className="btn-out sm" onClick={() => void enviar()} disabled={ocupado}>Enviar</button>
            </div>
            <p className="ed-hint">No escribas claves ni contraseñas: se ocultan.</p>
            {m("mensaje", "atMsgMsg")}
          </>
        )}
      </div>
    </section>
  );
}

// ── Nuevo ticket a nombre de un cliente (prototipo: atNuevo) ────────────────
function NuevoTicket({ inicial, clientes, tiendas, tecnicos, onCerrar, onCreado }: { inicial: { cliente: string; sucursal: string }; clientes: ClienteMini[]; tiendas: TiendaMini[]; tecnicos: PersonaDmc[]; onCerrar: () => void; onCreado: (id: string) => void }) {
  const toast = useToast();
  const correr = useAccion();
  const elegibles = clientes.filter((c) => c.elegible);
  const cliIni = elegibles.some((c) => c.id === inicial.cliente) ? inicial.cliente : "";
  const sucIni = tiendas.some((s) => s.id === inicial.sucursal && s.clienteId === cliIni && s.activa) ? inicial.sucursal : "";
  const [cli, setCli] = useState(cliIni);
  const [suc, setSuc] = useState(sucIni);
  const [tipos, setTipos] = useState<string[]>([]);
  const [pri, setPri] = useState<PrioridadTicket>("media");
  const [desc, setDesc] = useState("");
  const [cont, setCont] = useState("");
  const [tel, setTel] = useState("");
  const [tec, setTec] = useState("");
  const [contactos, setContactos] = useState<Record<string, { nombre: string; telefono: string }>>({});
  const [err, setErr] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);
  const cuerpo = useRef<HTMLDivElement>(null);
  const sucActual = useRef(sucIni);
  const delCliente = tiendas.filter((s) => s.clienteId === cli && s.activa);

  // El jefe de la tienda se sugiere como contacto cuando todavía no hay uno.
  const sugerir = (c: { nombre: string; telefono: string } | undefined) => {
    if (!c) return;
    setCont((v) => v.trim() || c.nombre);
    setTel((v) => v || c.telefono);
  };
  useEffect(() => {
    if (!cli) return;
    let vigenteAun = true;
    contactosDeCliente(cli).then(
      (r) => {
        if (!vigenteAun) return;
        setContactos(r);
        sugerir(r[sucActual.current]);
      },
      () => {}
    );
    return () => {
      vigenteAun = false;
    };
  }, [cli]);
  useEffect(() => {
    const t = setTimeout(() => document.getElementById(cliIni ? (sucIni ? "atNDesc" : "atNSuc") : "atNCli")?.focus(), 30);
    return () => clearTimeout(t);
  }, [cliIni, sucIni]);

  const limpia = (k: string) => setErr((e) => ({ ...e, [k]: "" }));
  const crear = async () => {
    const datos = { clienteId: cli, sucursal: suc, tipos, prioridad: pri, descripcion: desc, contacto: cont, telefono: tel, adjuntos: 0, tecnico: tec || null };
    const campos = validarTicketAdm(datos);
    setErr(campos);
    if (Object.keys(campos).length) {
      setTimeout(() => cuerpo.current?.querySelector(".msg:not(:empty)")?.closest(".fr")?.scrollIntoView({ block: "center" }), 0);
      return;
    }
    setEnviando(true);
    const r = await correr(crearTicket(datos));
    setEnviando(false);
    if (!r.ok) return setErr(r.campos ?? {});
    toast(`Ticket ${r.datos.id} creado para ${elegibles.find((c) => c.id === cli)?.nombre ?? "el cliente"}`);
    onCreado(r.datos.id);
  };
  const m = (k: string, id: string) => (
    <p className="msg" id={id} role={err[k] ? "alert" : undefined}>{err[k] ?? ""}</p>
  );
  const cls = (k: string) => "input" + (err[k] ? " err" : "");

  return (
    <PanelLateral
      abierto
      onCerrar={onCerrar}
      etiquetaCerrar="Cerrar"
      titulo="Nuevo ticket"
      subtitulo="A nombre de un cliente: por ejemplo, si llamó por teléfono."
      pie={
        <>
          <button type="button" className="btn-out" onClick={onCerrar}>Cancelar</button>
          <span className="sp" />
          <button type="button" className="btn-pri" onClick={crear} disabled={enviando}>{enviando ? "Creando…" : "Crear ticket"}</button>
        </>
      }
    >
      <div className="tk-form" ref={cuerpo}>
        <section className="tk-sec">
          <h3><i>1</i>Cliente y tienda</h3>
          <div className="fr">
            <label htmlFor="atNCli">Cliente</label>
            <select className={cls("cliente")} id="atNCli" value={cli} aria-describedby="atNCliMsg" onChange={(e) => { setCli(e.target.value); setSuc(""); sucActual.current = ""; setContactos({}); limpia("cliente"); }}>
              <option value="">Elige el cliente</option>
              {elegibles.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
            {m("cliente", "atNCliMsg")}
          </div>
          <div className="fr">
            <label htmlFor="atNSuc">Tienda</label>
            <select className={cls("sucursal")} id="atNSuc" value={suc} disabled={!cli} aria-describedby="atNSucMsg" onChange={(e) => { setSuc(e.target.value); sucActual.current = e.target.value; limpia("sucursal"); sugerir(contactos[e.target.value]); }}>
              <option value="">{cli ? `Elige una tienda (${delCliente.length})` : "Elige primero el cliente"}</option>
              {delCliente.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
            </select>
            {m("sucursal", "atNSucMsg")}
          </div>
        </section>
        <section className="tk-sec">
          <h3><i>2</i>Qué pasa</h3>
          <CamposTiposPrioridad tipos={tipos} onTipos={(x) => { setTipos(x); limpia("tipos"); }} errorTipos={err.tipos} prioridad={pri} onPrioridad={setPri} />
          <div className="fr">
            <label htmlFor="atNDesc">Descripción</label>
            <textarea className={cls("descripcion")} id="atNDesc" maxLength={600} placeholder="Qué reporta el cliente, desde cuándo y en qué acceso" value={desc} aria-describedby="atNDescMsg" onChange={(e) => { setDesc(e.target.value); limpia("descripcion"); }} />
            <p className="ed-hint">No escribas claves ni contraseñas: se ocultan.</p>
            {m("descripcion", "atNDescMsg")}
          </div>
        </section>
        <section className="tk-sec">
          <h3><i>3</i>Contacto y técnico</h3>
          <div className="g2">
            <div className="fr">
              <label htmlFor="atNCont">Contacto en tienda</label>
              <input className={cls("contacto")} id="atNCont" maxLength={80} autoComplete="off" value={cont} aria-describedby="atNContMsg" onChange={(e) => { setCont(e.target.value); limpia("contacto"); }} />
              {m("contacto", "atNContMsg")}
            </div>
            <Fila etiqueta="Teléfono" htmlFor="atNTel" error={err.telefono}>
              <CampoTelefono id="atNTel" valor={tel} onCambio={(v) => { setTel(v); limpia("telefono"); }} error={err.telefono} />
            </Fila>
          </div>
          <div className="fr">
            <label htmlFor="atNTec">Asignar ahora a <span className="pf-opt">(opcional)</span></label>
            <select className={cls("tecnico")} id="atNTec" value={tec} aria-describedby="atNTecMsg" onChange={(e) => { setTec(e.target.value); limpia("tecnico"); }}>
              <option value="">Dejar sin asignar</option>
              {tecnicos.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </select>
            {m("tecnico", "atNTecMsg")}
          </div>
        </section>
      </div>
    </PanelLateral>
  );
}
