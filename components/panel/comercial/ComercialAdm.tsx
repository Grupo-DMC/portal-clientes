"use client";
import { useEffect, useMemo, useState } from "react";
import { registrarDescarga } from "@/app/actions/notificaciones";
import { anularCotizacion, descartarSolicitud, extenderValidez, reactivarCotizacion, recordarCotizacion } from "@/app/actions/panel/comercial";
import { useAccion } from "@/components/panel/comun";
import { avDia, clp, diasHasta, num } from "@/components/portal/comun";
import { descargarCotizacion, folioCorto, IcCamion, IcDoc, montoTxt, tituloC, totales, unidades } from "@/components/portal/comercial/comun";
import { folioVisible, tieneFolio } from "@/components/portal/datosSeguros";
import { useEntradaUrl } from "@/components/portal/useEntradaUrl";
import { BotonConfirmar } from "@/components/ui/BotonConfirmar";
import { Estado } from "@/components/ui/Campos";
import { useHoy } from "@/components/ui/Fechas";
import { IcDer } from "@/components/ui/Iconos";
import { Kpis, type DefKpi } from "@/components/ui/Kpis";
import { PanelLateral } from "@/components/ui/PanelLateral";
import { useToast } from "@/components/ui/Toast";
import type { CatalogoComercial, Cotizacion, Despacho, Trabajo } from "@/lib/datos/contratos/modulos";
import type { Resultado } from "@/lib/datos/contratos/comun";
import { problemaAbierto } from "@/lib/datos/reglas/comercial";
import { deTexto, dmy } from "@/lib/datos/reglas/fechas";
import { normalizar, plural } from "@/lib/datos/reglas/texto";
import { estadoCot, estadoDesp, type ClienteCom, type Tienda } from "./comun";
import { DetalleCotizacion } from "./DetalleCotizacion";
import { DetalleDespacho } from "./DetalleDespacho";
import { NuevaCotizacion } from "./NuevaCotizacion";

// «Cotizaciones y despachos» de la administración (prototipo: adm-cotizaciones):
// las de todos los clientes, con indicadores, pestañas, filtros (cliente y
// ejecutivo), buscador, detalle con sus acciones y «+ Nueva cotización».

type Tab = "cot" | "desp";
type Abierto = { t: "cot"; id: string; aprobando: boolean } | { t: "desp"; id: string } | { t: "nueva"; solicitud: Cotizacion | null };

const FILTROS: Record<Tab, [string, string][]> = {
  cot: [["", "Todas"], ["sol", "Solicitudes"], ["pend", "Esperan al cliente"], ["aprob", "Aprobadas"], ["cerr", "Rechazadas y vencidas"]],
  desp: [["", "Todos"], ["prep", "Por agendar"], ["prog", "Agendados"], ["ruta", "En camino"], ["prob", "Con problema"], ["entr", "Entregados"]],
};
/** Indicador → pestaña que abre (su clave es también el filtro). */
const TAB_KPI: Record<string, Tab> = { sol: "cot", pend: "cot", prep: "desp", prob: "desp" };

interface Props {
  cotizaciones: Cotizacion[];
  despachos: Despacho[];
  /** Trabajos que nacen de una cotización. */
  trabajos: Trabajo[];
  tiendas: Tienda[];
  clientes: Record<string, ClienteCom>;
  catalogo: CatalogoComercial | null;
  ahora: string;
  /** ?folio= abre una cotización y ?guia= un despacho (campana y «Mis cambios»). */
  abrirInicial?: { folio: string | null; guia: string | null };
}

const SIN_CLIENTE: ClienteCom = { nombre: "Cliente sin dato", razonSocial: "", rut: "", cotizable: false };

export function ComercialAdm({ cotizaciones, despachos, trabajos, tiendas, clientes, catalogo, ahora, abrirInicial }: Props) {
  const hoy = useHoy();
  const toast = useToast();
  const correr = useAccion();
  const cotDe = (folio: string) => (folio ? cotizaciones.find((c) => c.folio === folio) : undefined);
  const abrirUrl = (folio: string | null | undefined, guia: string | null | undefined): Abierto | null =>
    folio && cotDe(folio) ? { t: "cot", id: folio, aprobando: false } : guia && despachos.some((x) => x.id === guia) ? { t: "desp", id: guia } : null;

  const [tab, setTab] = useState<Tab>(() => (abrirInicial?.guia ? "desp" : "cot"));
  const [f, setF] = useState("");
  const [q, setQ] = useState("");
  const [cli, setCli] = useState("");
  const [ej, setEj] = useState("");
  const [ab, setAb] = useState<Abierto | null>(() => abrirUrl(abrirInicial?.folio, abrirInicial?.guia));
  const [ocupado, setOcupado] = useState(false);
  // La campana o «Mis cambios» piden otro detalle estando ya en la ruta.
  useEntradaUrl(["folio", "guia"], ({ folio, guia }) => {
    const a = abrirUrl(folio, guia);
    if (a) {
      setAb(a);
      setTab(a.t === "desp" ? "desp" : "cot");
    }
  });
  useEffect(() => {
    // Quita ?folio= y ?guia= de la URL sin volver a pedir la página.
    const u = new URL(window.location.href);
    if (!u.searchParams.has("folio") && !u.searchParams.has("guia")) return;
    u.searchParams.delete("folio");
    u.searchParams.delete("guia");
    window.history.replaceState(window.history.state, "", u.pathname + u.search);
  });

  const tiendaDe = useMemo(() => new Map(tiendas.map((s) => [s.id, s])), [tiendas]);
  const clienteDe = (id: string) => clientes[id] ?? SIN_CLIENTE;
  const tienda = (id: string | null) => (id ? tiendaDe.get(id)?.nombre ?? "Sucursal sin dato" : "Sin sucursal");
  /** Días hasta el vencimiento, o null si no trae fecha. */
  const vence = (c: Cotizacion) => (c.vence ? diasHasta(deTexto(c.vence), hoy) : null);

  const solicitudes = cotizaciones.filter((c) => c.estado === "sol");
  const pend = cotizaciones.filter((c) => c.estado === "pend");
  const prep = despachos.filter((x) => x.estado === "prep");
  const prob = despachos.filter(problemaAbierto);
  const pronto = pend.filter((c) => (vence(c) ?? 99) <= 3).length;
  const emitidas = cotizaciones.length - solicitudes.length;
  const nClientes = new Set(cotizaciones.map((c) => c.clienteId)).size;
  const enCurso = despachos.filter((x) => x.estado !== "entr").length;
  const lead =
    !cotizaciones.length && !despachos.length
      ? "Aún no hay cotizaciones ni despachos."
      : `${emitidas} ${plural(emitidas, "cotización", "cotizaciones")} de ${nClientes} ${plural(nClientes, "cliente", "clientes")} · ${enCurso} ${plural(enCurso, "despacho", "despachos")} en curso.`;

  const kpis: DefKpi[] = [
    { clave: "sol", etiqueta: "Solicitudes nuevas", color: "#257de0", valor: solicitudes.length, sub: solicitudes.length ? "Responde con una cotización" : "Nada pendiente", aviso: solicitudes.length > 0 },
    { clave: "pend", etiqueta: "Esperan al cliente", color: "var(--amber-bar)", valor: pend.length, sub: `${clp(pend.reduce((s, c) => s + totales(c).total, 0))}${pronto ? ` · ${pronto} ${plural(pronto, "vence", "vencen")} pronto` : ""}` },
    { clave: "prep", etiqueta: "Despachos por agendar", color: "var(--purple)", valor: prep.length, sub: prep.length ? "Aprobadas sin fecha de entrega" : "Todo agendado", aviso: prep.length > 0 },
    { clave: "prob", etiqueta: "Problemas en entregas", color: "var(--red)", valor: prob.length, sub: prob.length ? "Reportados por el cliente" : "Sin reportes", alerta: prob.length > 0 },
  ];

  const nombresCli = [...new Set([...cotizaciones, ...despachos].map((x) => x.clienteId))]
    .map((id) => [id, clienteDe(id).nombre] as const)
    .sort((a, b) => a[1].localeCompare(b[1], "es"));
  const ejecutivos = [...new Set([...(catalogo?.ejecutivos ?? []).map((e) => e.nombre), ...cotizaciones.map((c) => c.ejecutivo.nombre)].filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));

  const busca = (...t: (string | null | undefined)[]) => !q.trim() || normalizar(t.filter(Boolean).join(" ")).includes(normalizar(q.trim()));
  const cambiarTab = (t: Tab) => {
    if (t !== tab) {
      setTab(t);
      setF("");
    }
  };

  const listaCot = () => {
    if (!cotizaciones.length) return (<div className="ms-empty"><b>Aún no hay cotizaciones</b>Cuando un cliente pida una o emitas una con «+ Nueva cotización», aparecerá aquí.</div>);
    const pri = (c: Cotizacion) => (c.estado === "sol" ? 0 : c.estado === "pend" ? 1 : 2);
    const L = cotizaciones
      .filter((c) => (!f || (f === "cerr" ? ["rech", "venc", "anul"].includes(c.estado) : c.estado === f)) && (!cli || c.clienteId === cli) && (!ej || c.ejecutivo.nombre === ej) && busca(c.folio, c.titulo, clienteDe(c.clienteId).nombre, tienda(c.sucursalId)))
      .sort((a, b) => pri(a) - pri(b) || (a.estado === "pend" ? (a.vence ?? "9").localeCompare(b.vence ?? "9") : (b.emitida ?? "").localeCompare(a.emitida ?? "")));
    if (!L.length) return (<div className="ms-empty"><b>No hay cotizaciones con esos filtros</b>Prueba con otro cliente, ejecutivo o búsqueda.</div>);
    return (
      <div className="qd-lst">
        {L.map((c) => {
          const sol = c.estado === "sol";
          const e = estadoCot(c);
          const dv = c.estado === "pend" ? vence(c) : null;
          return (
            <button key={c.folio} type="button" className={"qd-row " + c.estado} onClick={() => setAb({ t: "cot", id: c.folio, aprobando: false })}>
              <span className="qd-ic"><IcDoc /></span>
              <span className="qd-f"><b>{sol ? "Solicitud" : folioCorto(c.folio)}</b><small>{c.emitida ? dmy(deTexto(c.emitida)) : "Sin fecha"}</small></span>
              <span className="qd-t"><b>{tituloC(c)}</b><small><b className="tw-cli">{clienteDe(c.clienteId).nombre}</b> · {tienda(c.sucursalId)}{c.ejecutivo.nombre ? ` · ${c.ejecutivo.nombre}` : ""}</small></span>
              <span className="qd-m">{sol ? "—" : montoTxt(c)}{!sol && c.items.length > 0 && <small>IVA incl.</small>}</span>
              <span className="qd-e">
                <Estado tono={e[0]}>{e[1]}</Estado>
                {sol ? <small className="urg">Responder</small> : dv != null && <small className={dv <= 3 ? "urg" : undefined}>{dv <= 0 ? "Vence hoy" : `Vence en ${dv} ${plural(dv, "día", "días")}`}</small>}
              </span>
              <IcDer />
            </button>
          );
        })}
      </div>
    );
  };

  const listaDesp = () => {
    if (!despachos.length) return (<div className="ms-empty"><b>Aún no hay despachos</b>Aparecen cuando se aprueba una cotización con productos.</div>);
    const ord = (x: Despacho) => (problemaAbierto(x) ? 0 : ({ prep: 1, ruta: 2, prog: 3, entr: 4 })[x.estado] ?? 9);
    const L = despachos
      .filter((x) => (!f || (f === "prob" ? problemaAbierto(x) : x.estado === f)) && (!cli || x.clienteId === cli) && busca(x.id, x.cotizacion, clienteDe(x.clienteId).nombre, tienda(x.sucursalId)))
      .sort((a, b) => ord(a) - ord(b) || (a.estado === "entr" ? (b.fecha ?? "").localeCompare(a.fecha ?? "") : (a.fecha ?? "").localeCompare(b.fecha ?? "")));
    if (!L.length) return (<div className="ms-empty"><b>No hay despachos con esos filtros</b>Prueba con otro cliente o filtro.</div>);
    return (
      <div className="qd-lst">
        {L.map((x) => {
          const p = problemaAbierto(x);
          const e = estadoDesp(x);
          const fecha = x.fecha ? deTexto(x.fecha) : null;
          const nota = x.estado === "entr" ? (p ? "" : x.conforme === null ? "Sin confirmar" : x.conforme ? "Conforme" : "Resuelto") : fecha ? (diasHasta(fecha, hoy) === 0 ? "Hoy" : avDia(fecha, hoy).split(" ").slice(0, 2).join(" ")) : "";
          return (
            <button key={x.id} type="button" className={"qd-row " + (p ? "prob" : x.estado === "prep" ? "pend" : x.estado)} onClick={() => setAb({ t: "desp", id: x.id })}>
              <span className="qd-ic"><IcCamion /></span>
              <span className="qd-f"><b>{folioVisible(x.id)}</b><small>{fecha ? dmy(fecha) : "Sin fecha"}</small></span>
              <span className="qd-t"><b>{cotDe(x.cotizacion)?.titulo || x.cotizacion || "Sin cotización"}</b><small><b className="tw-cli">{clienteDe(x.clienteId).nombre}</b> · {tienda(x.sucursalId)} · {x.transporte || "Transporte por definir"}</small></span>
              <span className="qd-m">{num(unidades(x))}<small>unidades</small></span>
              <span className="qd-e"><Estado tono={e[0]}>{e[1]}</Estado>{nota && <small>{nota}</small>}</span>
              <IcDer />
            </button>
          );
        })}
      </div>
    );
  };

  // ── Detalle ───────────────────────────────────────────────────────────────
  const cerrar = () => setAb(null);
  const cAbierta = ab?.t === "cot" ? cotDe(ab.id) : undefined;
  const dAbierto = ab?.t === "desp" ? despachos.find((x) => x.id === ab.id) : undefined;

  /** Acción de un toque del pie: bloquea los botones mientras responde y avisa si salió bien. */
  const hacer = async <T,>(p: () => Promise<Resultado<T>>, exito: (datos: T) => string, despues?: () => void) => {
    if (ocupado) return;
    setOcupado(true);
    const r = await correr(p());
    setOcupado(false);
    if (!r.ok) return;
    toast(exito(r.datos));
    despues?.();
  };
  const descargar = (c: Cotizacion) => {
    const s = c.sucursalId ? tiendaDe.get(c.sucursalId) : undefined;
    descargarCotizacion(c, clienteDe(c.clienteId), s ? { ...s, region: "", mall: null } : undefined);
    toast("Cotización descargada: ábrela y guárdala en PDF");
    registrarDescarga("cotizacion", tieneFolio(c.folio) ? c.folio : undefined).catch(() => {});
  };
  const botonCerrar = <><span className="sp" /><button type="button" className="btn-out" onClick={cerrar}>Cerrar</button></>;
  const pieCot = (c: Cotizacion, aprobando: boolean) => {
    const cl = clienteDe(c.clienteId).nombre;
    if (c.estado === "sol")
      return (
        <>
          <BotonConfirmar key={c.folio} className="btn-out cu-danger" textoConfirmar="¿Descartar? Toca de nuevo" disabled={ocupado} onConfirmar={() => hacer(() => descartarSolicitud(c.folio), () => "Solicitud descartada.", cerrar)}>Descartar</BotonConfirmar>
          <span className="sp" />
          <button type="button" className="btn-pri" onClick={() => setAb({ t: "nueva", solicitud: c })}>Crear cotización</button>
        </>
      );
    const bajar = <button type="button" className="btn-out" onClick={() => descargar(c)}>Descargar</button>;
    if (c.estado === "pend" && !aprobando)
      return (
        <>
          {bajar}
          <button type="button" className="btn-out" disabled={ocupado} onClick={() => hacer(() => recordarCotizacion(c.folio), () => `Recordatorio enviado a ${cl}`)}>Recordar</button>
          <button type="button" className="btn-out" disabled={ocupado} onClick={() => hacer(() => extenderValidez(c.folio), (d) => `Válida hasta el ${dmy(deTexto(d.vence))}`)}>+15 días</button>
          <BotonConfirmar key={c.folio} className="btn-out cu-danger" textoConfirmar="¿Anular? Toca de nuevo" disabled={ocupado} onConfirmar={() => hacer(() => anularCotizacion(c.folio), () => `${c.folio} anulada`)}>Anular</BotonConfirmar>
          <span className="sp" />
          <button type="button" className="btn-pri" onClick={() => setAb({ t: "cot", id: c.folio, aprobando: true })}>Marcar aprobada</button>
        </>
      );
    if (c.estado === "venc")
      return (
        <>
          {bajar}
          <span className="sp" />
          <button type="button" className="btn-pri" disabled={ocupado} onClick={() => hacer(() => reactivarCotizacion(c.folio), () => `${c.folio} reactivada por 15 días`)}>Reactivar 15 días</button>
        </>
      );
    return <>{bajar}{botonCerrar}</>;
  };

  let panel: { titulo: React.ReactNode; sub: string; cuerpo: React.ReactNode; pie: React.ReactNode } | null = null;
  if (ab?.t === "cot" && cAbierta) {
    const e = estadoCot(cAbierta);
    panel = {
      titulo: (<>{cAbierta.estado === "sol" ? "Solicitud de cotización" : folioVisible(cAbierta.folio)}<Estado tono={e[0]}>{e[1]}</Estado></>),
      sub: `${clienteDe(cAbierta.clienteId).nombre} · ${tienda(cAbierta.sucursalId)} · ${tituloC(cAbierta)}`,
      cuerpo: (
        <DetalleCotizacion
          key={cAbierta.folio}
          c={cAbierta}
          cliente={clienteDe(cAbierta.clienteId)}
          tienda={cAbierta.sucursalId ? tiendaDe.get(cAbierta.sucursalId) : undefined}
          despachos={tieneFolio(cAbierta.folio) ? despachos.filter((x) => x.cotizacion === cAbierta.folio) : []}
          trabajos={tieneFolio(cAbierta.folio) ? trabajos.filter((t) => t.referencia.startsWith(cAbierta.folio) && t.inicio) : []}
          aprobando={ab.aprobando}
          onVolver={() => setAb({ t: "cot", id: cAbierta.folio, aprobando: false })}
          onDesp={(id) => setAb({ t: "desp", id })}
        />
      ),
      pie: pieCot(cAbierta, ab.aprobando),
    };
  } else if (dAbierto) {
    const e = estadoDesp(dAbierto);
    const c = cotDe(dAbierto.cotizacion);
    panel = {
      titulo: (<>Despacho {folioVisible(dAbierto.id)}<Estado tono={e[0]}>{e[1]}</Estado></>),
      sub: `${clienteDe(dAbierto.clienteId).nombre} · ${tienda(dAbierto.sucursalId)} · ${c?.titulo || dAbierto.cotizacion || "Sin cotización"}`,
      cuerpo: (
        <DetalleDespacho
          key={[dAbierto.id, dAbierto.estado, dAbierto.fecha, dAbierto.conforme, dAbierto.problema?.resuelto].join("|")}
          x={dAbierto}
          c={c}
          cliente={clienteDe(dAbierto.clienteId)}
          tienda={dAbierto.sucursalId ? tiendaDe.get(dAbierto.sucursalId) : undefined}
          ahora={ahora}
          onCot={(folio) => setAb({ t: "cot", id: folio, aprobando: false })}
        />
      ),
      pie: botonCerrar,
    };
  }

  const sinDatos = tab === "cot" ? !cotizaciones.length : !despachos.length;
  const placeholder = tab === "cot" ? "Buscar folio, trabajo, cliente o tienda" : "Buscar guía, folio, cliente o tienda";
  const flecha = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>;

  return (
    <main className="pc-main">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">Cotizaciones y despachos</h2>
          <p className="pc-sub ms-lead">{lead}</p>
        </div>
        <button type="button" className="btn-pri ms-btn" onClick={() => setAb({ t: "nueva", solicitud: null })}>+ Nueva cotización</button>
      </div>
      <Kpis
        kpis={kpis}
        activo={f && TAB_KPI[f] === tab ? f : null}
        etiqueta="Resumen comercial"
        clase="qd-kpis"
        onElegir={(k) => {
          // Tocar el indicador activo quita el filtro y deja la pestaña.
          if (!k) return setF("");
          setTab(TAB_KPI[k]);
          setF(k);
        }}
      />
      <section className="card" style={{ marginTop: 16 }}>
        <div className="nt-tabs cu-tabs qd-tabs" role="tablist" aria-label="Cotizaciones o despachos">
          {([["cot", "Cotizaciones", cotizaciones.length, solicitudes.length], ["desp", "Despachos", despachos.length, prep.length + prob.length]] as const).map(([k, l, n, alerta]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => cambiarTab(k)}>
              {l}
              <span>{n}</span>
              {alerta > 0 && <i className="qd-dot" aria-label={`${alerta} por atender`} />}
            </button>
          ))}
        </div>
        <div className="qd-bar">
          <div className="cr-tps" role="group" aria-label="Filtro">
            {FILTROS[tab].map(([k, l]) => (
              <button key={k} type="button" className="cr-tp" aria-pressed={f === k} onClick={() => setF(k)} disabled={sinDatos}>{l}</button>
            ))}
          </div>
          <div className="tw-fil aq-fil">
            <label className="ms-sel">
              <select value={cli} onChange={(e) => setCli(e.target.value)} aria-label="Cliente" className={cli ? "on" : undefined} disabled={!nombresCli.length}>
                <option value="">Todos los clientes</option>
                {nombresCli.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
              </select>
              {flecha}
            </label>
            {tab === "cot" && (
              <label className="ms-sel">
                <select value={ej} onChange={(e) => setEj(e.target.value)} aria-label="Ejecutivo" className={ej ? "on" : undefined} disabled={!ejecutivos.length}>
                  <option value="">Todos los ejecutivos</option>
                  {ejecutivos.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
                {flecha}
              </label>
            )}
            <label className="ms-search">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input type="search" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder} disabled={sinDatos} />
            </label>
          </div>
        </div>
        <div className="qd-body" role="tabpanel">{tab === "cot" ? listaCot() : listaDesp()}</div>
      </section>
      <p className="tp-src">Cotizaciones, solicitudes y despachos de todos los clientes. Lo que envíes o agendes aquí lo ve el cliente en su portal.</p>

      <PanelLateral abierto={!!panel} onCerrar={cerrar} etiquetaCerrar="Cerrar detalle" clase="qd-sheet" titulo={panel?.titulo ?? ""} subtitulo={panel?.sub} pie={panel?.pie}>
        {panel?.cuerpo}
      </PanelLateral>
      {ab?.t === "nueva" && (
        <NuevaCotizacion
          solicitud={ab.solicitud}
          clientes={clientes}
          tiendas={tiendas}
          catalogo={catalogo}
          onCerrar={cerrar}
          onCreada={(folio) => {
            setTab("cot");
            setF("");
            setAb({ t: "cot", id: folio, aprobando: false });
          }}
        />
      )}
    </main>
  );
}
