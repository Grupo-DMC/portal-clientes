"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { registrarDescarga } from "@/app/actions/notificaciones";
import { aprobarCotizacion, confirmarDespacho, pedirCotizacion, preguntarCotizacion, rechazarCotizacion, reportarProblemaDespacho } from "@/app/actions/portal";
import { Estado } from "@/components/ui/Campos";
import { useHoy } from "@/components/ui/Fechas";
import { IcDer } from "@/components/ui/Iconos";
import { Kpis, type DefKpi } from "@/components/ui/Kpis";
import { PanelLateral } from "@/components/ui/PanelLateral";
import { useToast } from "@/components/ui/Toast";
import type { Cotizacion, Despacho, Trabajo } from "@/lib/datos/contratos/modulos";
import { deTexto, DIA_MS, dmy, hhmm } from "@/lib/datos/reglas/fechas";
import { normalizar, plural } from "@/lib/datos/reglas/texto";
import { avDia, clp, descargarIcs, descargarTexto, diasHasta, num, type SucursalMini } from "../comun";
import { conFecha, folioVisible, tieneFolio } from "../datosSeguros";
import { useEntradaUrl } from "../useEntradaUrl";

// Cotizaciones y despachos (prototipo: data-view="cotizaciones"). El cliente ve
// las cotizaciones que DMC emite para su empresa y las responde (aprobar,
// rechazar, preguntar), pide cotizaciones nuevas y confirma la recepción de los
// despachos que agenda coordinación.

const EMISOR = { n: "Comercializadora DMC SpA", rut: "76.269.438-7", dir: "Madrid 1269, Santiago", tel: "+56 2 2555 5739" };
const EST: Record<string, [string, string]> = { pend: ["amb", "Por responder"], aprob: ["ok", "Aprobada"], rech: ["off", "Rechazada"], venc: ["off", "Vencida"], anul: ["off", "Anulada"], sol: ["cur", "Solicitada"] };
const DEST: Record<string, [string, string]> = { prep: ["cur", "Preparando"], prog: ["cur", "Agendado"], ruta: ["amb", "En camino"], entr: ["ok", "Entregado"] };
/** Estado que la pantalla no conoce: etiqueta neutra, nunca un error. */
const NEUTRO: [string, string] = ["off", "Sin dato"];
const estC = (e: string) => EST[e] ?? NEUTRO;
const estD = (e: string) => DEST[e] ?? NEUTRO;
const PASOS = ["Aprobada", "Preparando", "Agendado", "En camino", "Entregado"];
const paso = (x: Despacho) => ({ prep: 1, prog: 2, ruta: 3, entr: 4 })[x.estado] ?? 0;
const folioCorto = (f: string) => (tieneFolio(f) ? f.slice(4) : "Sin folio");
const tituloC = (c: Cotizacion) => c.titulo || "Sin título";
const ejecutivoDe = (c: Cotizacion) => c.ejecutivo.nombre || "Tu ejecutivo";
const QUE = ["Etiquetas", "Antenas", "Desactivador", "Contador de personas", "Instalación o traslado", "Otro"];
const CUANDO = ["Lo antes posible", "Durante este mes", "El próximo mes", "Solo quiero saber el precio"];
const MOTIVOS = ["Precio", "Ya no lo necesitamos", "Lo vamos a hacer más adelante", "Otro motivo"];
const HORARIOS = ["Cualquier horario de la tienda", "Solo en la mañana (antes de abrir)", "Solo en la tarde"];
const PROBLEMAS = ["Faltan productos", "Llegó algo dañado", "Llegó un producto distinto", "Otro problema"];

const totalLinea = (i: Cotizacion["items"][number]) => Math.round(i.cantidad * i.precio * (1 - i.descuento / 100));
const totales = (c: Cotizacion) => {
  const neto = c.items.reduce((s, i) => s + totalLinea(i), 0);
  const iva = Math.round(neto * 0.19);
  return { neto, iva, total: neto + iva };
};
/** Total con IVA, o «—» si la cotización no trae ítems (sin monto). */
const montoTxt = (c: Cotizacion) => (c.items.length ? clp(totales(c).total) : "—");
const unidades = (x: Despacho) => x.items.reduce((s, i) => s + i.cantidad, 0);
const esc = (s: string) => s.replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[m]!);

const IcDoc = () => (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M8 13h8M8 17h5" /></svg>);
const IcCamion = () => (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h11v10H3zM14 9h4l3 3v4h-7" /><circle cx="7" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></svg>);
const IcCal = () => (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></svg>);

interface Props {
  cotizaciones: Cotizacion[];
  despachos: Despacho[];
  trabajos: Trabajo[];
  sucursales: SucursalMini[];
  cliente: { nombre: string; razonSocial: string; rut: string };
  ejecutivo: { nombre: string; correo: string };
  soloLectura: boolean;
  /** Abre esta cotización al entrar (?folio=, p. ej. desde la campana). */
  abrirInicial?: string | null;
  /** Vista de administración: todos los clientes, solo lectura, filtro por cliente. */
  admin?: boolean;
  /** Admin: datos de cada cliente para el documento de la cotización. */
  clientes?: Record<string, { nombre: string; razonSocial: string; rut: string }>;
}

type Abierto = { t: "cot"; id: string; modo: string | null } | { t: "desp"; id: string; modo: string | null } | { t: "pedir"; base: Cotizacion | null };

export function Comercial({ cotizaciones: todasCot, despachos: todosDesp, trabajos, sucursales, cliente, ejecutivo, soloLectura, abrirInicial = null, admin = false, clientes = {} }: Props) {
  const hoy = useHoy();
  const toast = useToast();
  const base = admin ? "/panel" : "/portal";
  const suc = useMemo(() => new Map(sucursales.map((s) => [s.id, s])), [sucursales]);
  const [tab, setTab] = useState<"cot" | "desp">("cot");
  const [f, setF] = useState("");
  const [q, setQ] = useState("");
  const [cli, setCli] = useState("");
  const [ab, setAb] = useState<Abierto | null>(() => (abrirInicial && todasCot.some((c) => c.folio === abrirInicial) ? { t: "cot", id: abrirInicial, modo: null } : null));
  const tabs = useRef<HTMLDivElement>(null);
  // La campana o «Mis cambios» piden otra cotización (?folio=) estando ya en la ruta.
  useEntradaUrl(["folio"], ({ folio }) => {
    if (folio && todasCot.some((c) => c.folio === folio)) setAb({ t: "cot", id: folio, modo: null });
  });
  useEffect(() => {
    // Quita ?folio= de la URL sin volver a pedir la página (un router.replace remontaría la pantalla y cerraría el detalle).
    const u = new URL(window.location.href);
    if (!u.searchParams.has("folio")) return;
    u.searchParams.delete("folio");
    window.history.replaceState(window.history.state, "", u.pathname + u.search);
  });
  // Admin: filtro por cliente (las listas, los indicadores y los conteos lo respetan).
  const cotizaciones = cli ? todasCot.filter((c) => c.clienteId === cli) : todasCot;
  const despachos = cli ? todosDesp.filter((x) => x.clienteId === cli) : todosDesp;
  const nombresCli = Object.entries(clientes)
    .filter(([id]) => todasCot.some((c) => c.clienteId === id) || todosDesp.some((x) => x.clienteId === id))
    .sort((a, b) => a[1].nombre.localeCompare(b[1].nombre, "es"));
  const clienteDe = (c: { clienteId: string }) => (admin ? clientes[c.clienteId] ?? { nombre: "", razonSocial: "", rut: "" } : cliente);

  const nombre = (id: string | null) => (id ? suc.get(id)?.nombre ?? "Sucursal sin dato" : "Sin sucursal");
  const cotDe = (folio: string) => (folio ? todasCot.find((c) => c.folio === folio) : undefined);
  const despDe = (c: Cotizacion) => (tieneFolio(c.folio) ? todosDesp.filter((x) => x.cotizacion === c.folio) : []);
  const trabDe = (c: Cotizacion) => (tieneFolio(c.folio) ? trabajos.filter((t) => t.referencia.startsWith(c.folio) && conFecha(t.inicio)) : []);
  /** Días hasta el vencimiento, o null si no trae fecha de vencimiento. */
  const vence = (c: Cotizacion) => (c.vence ? diasHasta(deTexto(c.vence), hoy) : null);
  const cuando = (x: Despacho) => {
    if (x.estado === "prep" || !x.fecha) return "Coordinación está agendando la fecha";
    const fch = deTexto(x.fecha);
    if (x.estado === "entr") return `Entregado el ${dmy(fch)}`;
    if (x.transporte === "Con el técnico") return `${avDia(fch, hoy)} · lo lleva el técnico`;
    return `${diasHasta(fch, hoy) === 0 ? "Hoy" : avDia(fch, hoy)} · ${x.franja ? "entre " + x.franja.replace("–", " y ") : "horario por confirmar"}`;
  };

  const pend = cotizaciones.filter((c) => c.estado === "pend");
  const aprAnio = cotizaciones.filter((c) => c.estado === "aprob" && c.aprobacion && deTexto(c.aprobacion.fecha).getFullYear() === hoy.getFullYear());
  const enCamino = despachos.filter((x) => x.estado !== "entr");
  const porConf = despachos.filter((x) => x.estado === "entr" && x.conforme === null);
  const llegaHoy = enCamino.filter((x) => x.fecha && diasHasta(deTexto(x.fecha), hoy) === 0).length;
  const prox = pend.filter((c) => c.vence).sort((a, b) => (a.vence ?? "").localeCompare(b.vence ?? ""))[0];
  const dProx = prox ? vence(prox) : null;
  const urgente = dProx != null && dProx <= 3;
  const lead =
    !todasCot.length && !todosDesp.length
      ? admin
        ? "Aún no hay cotizaciones ni despachos."
        : "Aún no tienes cotizaciones ni despachos."
      : [
          pend.length ? `${pend.length} ${plural(pend.length, "cotización espera", "cotizaciones esperan")} ${admin ? "respuesta del cliente" : "tu respuesta"}` : admin ? "No hay cotizaciones por responder" : "No tienes cotizaciones por responder",
          llegaHoy ? `${llegaHoy} ${plural(llegaHoy, "despacho llega", "despachos llegan")} hoy` : "",
        ]
          .filter(Boolean)
          .join(" · ") + ".";
  const montoAprob = aprAnio.reduce((s, c) => s + totales(c).total, 0);
  const MAPA: Record<string, ["cot" | "desp", string]> = { pend: ["cot", "pend"], aprob: ["cot", "aprob"], cam: ["desp", "act"], conf: ["desp", "conf"] };
  const kpis: DefKpi[] = [
    { clave: "pend", etiqueta: "Por responder", color: "var(--amber-bar)", valor: pend.length, sub: pend.length ? `${clp(pend.reduce((s, c) => s + totales(c).total, 0))} · ${urgente ? "una vence en " + dProx + " días" : "IVA incluido"}` : todasCot.length ? "Todo respondido" : "—", aviso: urgente },
    { clave: "aprob", etiqueta: `Aprobado en ${hoy.getFullYear()}`, color: "var(--green)", valor: <span className="qd-money">{montoAprob ? clp(montoAprob) : "—"}</span>, sub: aprAnio.length ? `${aprAnio.length} ${plural(aprAnio.length, "cotización", "cotizaciones")} · IVA incluido` : "—" },
    { clave: "cam", etiqueta: "En camino", color: "#257de0", valor: enCamino.length, sub: llegaHoy ? `${llegaHoy} llega hoy` : enCamino.length ? "Preparando o agendados" : todosDesp.length ? "Nada en camino" : "—" },
    { clave: "conf", etiqueta: admin ? "Por confirmar recepción" : "Confirma la recepción", color: "var(--purple)", valor: porConf.length, sub: porConf.length ? (admin ? "El cliente aún no confirma" : "¿Llegó todo bien?") : todosDesp.length ? "Todo confirmado" : "—", aviso: porConf.length > 0 },
  ];
  const kpiActivo = Object.entries(MAPA).find(([, [t, fi]]) => t === tab && fi === f)?.[0] ?? null;
  const busca = (...t: (string | null | undefined)[]) => !q.trim() || normalizar(t.filter(Boolean).join(" ")).includes(normalizar(q.trim()));
  const FIL = tab === "cot" ? [["", "Todas"], ["pend", "Por responder"], ["aprob", "Aprobadas"], ["cerr", "Rechazadas y vencidas"]] : [["", "Todos"], ["act", "En curso"], ["conf", "Por confirmar"], ["entr", "Entregados"]];
  const placeholder = tab === "cot" ? (admin ? "Buscar folio, trabajo, cliente o tienda" : "Buscar folio, trabajo o tienda") : "Buscar guía, folio o tienda";
  // Sin datos en la pestaña: filtros y buscador quedan deshabilitados.
  const sinDatosTab = tab === "cot" ? !cotizaciones.length : !despachos.length;

  const pasosLista = (x: Despacho, mini?: boolean) => (
    <ol className={"qd-steps" + (mini ? " mini" : "")} aria-label={`Avance: ${DEST[x.estado] ? PASOS[paso(x)] : "sin dato"}`}>
      {PASOS.map((p, i) => (
        <li key={p} className={i < paso(x) || x.estado === "entr" ? "ok" : i === paso(x) ? "cur" : undefined}><i /><span>{p}</span></li>
      ))}
    </ol>
  );

  const listaCot = () => {
    const orden = (c: Cotizacion) => (c.estado === "sol" ? -2 : c.estado === "pend" ? -1 : 0);
    const L = cotizaciones
      .filter((c) => (!f || (f === "cerr" ? ["rech", "venc", "anul"].includes(c.estado) : c.estado === f)) && busca(c.folio, c.titulo, nombre(c.sucursalId), admin ? clientes[c.clienteId]?.nombre : ""))
      .sort((a, b) => orden(a) - orden(b) || (b.emitida ?? "").localeCompare(a.emitida ?? ""));
    if (!cotizaciones.length)
      return (
        <div className="ms-empty">
          <b>{admin ? "Aún no hay cotizaciones" : "Aún no tienes cotizaciones"}</b>
          {admin ? "Cuando un cliente pida una o DMC emita una, aparecerá aquí." : soloLectura ? "Cuando DMC te envíe una, aparecerá aquí." : "Cuando DMC te envíe una, aparecerá aquí. También puedes pedir una con «Pedir cotización»."}
        </div>
      );
    if (!L.length) return (<div className="ms-empty"><b>No hay cotizaciones con ese filtro</b>Prueba con otro filtro o búsqueda.</div>);
    return (
      <div className="qd-lst">
        {L.map((c) => {
          const e = estC(c.estado);
          const emit = c.emitida ? dmy(deTexto(c.emitida)) : "Sin fecha";
          if (c.estado === "sol")
            return (
              <button key={c.folio} type="button" className="qd-row sol" onClick={() => setAb({ t: "cot", id: c.folio, modo: null })}>
                <span className="qd-ic"><IcDoc /></span>
                <span className="qd-f"><b>Solicitud</b><small>{emit}</small></span>
                <span className="qd-t"><b>{tituloC(c)}</b><small>{nombre(c.sucursalId)} · {admin ? `pedida por ${c.solicitud?.por || "el cliente"}` : `${ejecutivoDe(c)} te enviará la cotización`}</small></span>
                <span className="qd-m">—</span>
                <span className="qd-e"><Estado tono="cur">Solicitada</Estado></span>
                <IcDer />
              </button>
            );
          const dv = c.estado === "pend" ? vence(c) : null;
          return (
            <button key={c.folio} type="button" className={"qd-row " + c.estado} onClick={() => setAb({ t: "cot", id: c.folio, modo: null })}>
              <span className="qd-ic"><IcDoc /></span>
              <span className="qd-f"><b>{folioCorto(c.folio)}</b><small>{emit}</small></span>
              <span className="qd-t"><b>{tituloC(c)}</b><small>{nombre(c.sucursalId)} · {c.items.length ? `${c.items.length} ${plural(c.items.length, "ítem", "ítems")}` : "sin ítems"}</small></span>
              <span className="qd-m">{montoTxt(c)}{c.items.length > 0 && <small>IVA incl.</small>}</span>
              <span className="qd-e">
                <Estado tono={e[0]}>{e[1]}</Estado>
                {dv != null ? (
                  <small className={dv <= 3 ? "urg" : undefined}>{dv === 0 ? "Vence hoy" : `Vence en ${dv} ${plural(dv, "día", "días")}`}</small>
                ) : c.estado === "aprob" ? (
                  <small>{despDe(c).some((x) => x.estado !== "entr") ? "Despacho en curso" : trabDe(c).length ? "Trabajo agendado" : "Completada"}</small>
                ) : null}
              </span>
              <IcDer />
            </button>
          );
        })}
      </div>
    );
  };

  const listaDesp = () => {
    const L = despachos.filter((x) => (!f || (f === "act" ? x.estado !== "entr" : f === "conf" ? x.estado === "entr" && x.conforme === null : x.estado === "entr")) && busca(x.id, x.cotizacion, nombre(x.sucursalId), admin ? clientes[x.clienteId]?.nombre : ""));
    const ord = (x: Despacho) => ({ ruta: 0, prog: 1, prep: 2, entr: 3 })[x.estado] ?? 9;
    // Sin fecha válida, al final.
    const porFecha = (a: Despacho, b: Despacho) => Number(!a.fecha) - Number(!b.fecha) || (a.fecha ?? "").localeCompare(b.fecha ?? "");
    const act = L.filter((x) => x.estado !== "entr").sort((a, b) => ord(a) - ord(b) || porFecha(a, b));
    const his = L.filter((x) => x.estado === "entr").sort((a, b) => Number(b.conforme === null) - Number(a.conforme === null) || Number(!a.fecha) - Number(!b.fecha) || (b.fecha ?? "").localeCompare(a.fecha ?? ""));
    if (!despachos.length)
      return (
        <div className="ms-empty">
          <b>{admin ? "Aún no hay despachos" : "Aún no tienes despachos"}</b>
          {admin ? "Aparecen cuando un cliente aprueba una cotización con productos." : "Los despachos aparecen cuando apruebas una cotización con productos."}
        </div>
      );
    if (!L.length) return (<div className="ms-empty"><b>No hay despachos con ese filtro</b>Prueba con otro filtro o búsqueda.</div>);
    return (
      <>
        {act.length > 0 && (
          <>
            <p className="tp-dh qd-sh">En curso<span>{act.length}</span></p>
            <div className="qd-dcs">
              {act.map((x) => {
                const e = estD(x.estado);
                return (
                  <button key={x.id} type="button" className={"qd-dc " + x.estado} onClick={() => setAb({ t: "desp", id: x.id, modo: null })}>
                    <span className="qd-dh">
                      <span className="qd-ic"><IcCamion /></span>
                      <span><b>{cuando(x)}</b><small>{nombre(x.sucursalId)} · {cotDe(x.cotizacion)?.titulo || x.cotizacion || "Sin cotización"}</small></span>
                      <Estado tono={e[0]}>{e[1]}</Estado>
                    </span>
                    {pasosLista(x, true)}
                    <span className="qd-df">
                      <span>Guía {folioVisible(x.id)}</span>
                      <span>{x.items.length ? `${x.items.length} ${plural(x.items.length, "producto", "productos")} · ${num(unidades(x))} un.` : "Sin productos"}</span>
                      <span>{x.transporte || "Por definir"}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}
        {his.length > 0 && (
          <>
            <p className="tp-dh qd-sh">Entregados<span>{his.length}</span></p>
            <div className="qd-lst">
              {his.map((x) => (
                <button key={x.id} type="button" className={"qd-row d" + (x.conforme === null ? " pend" : "")} onClick={() => setAb({ t: "desp", id: x.id, modo: null })}>
                  <span className="qd-ic"><IcCamion /></span>
                  <span className="qd-f"><b>{folioVisible(x.id)}</b><small>{x.fecha ? dmy(deTexto(x.fecha)) : "Sin fecha"}</small></span>
                  <span className="qd-t"><b>{cotDe(x.cotizacion)?.titulo || x.cotizacion || "Sin cotización"}</b><small>{nombre(x.sucursalId)}{x.recibio ? ` · recibió ${x.recibio.nombre}` : ""}</small></span>
                  <span className="qd-m">{num(unidades(x))}<small>unidades</small></span>
                  <span className="qd-e">{x.conforme === null ? <Estado tono="amb">Confirma la recepción</Estado> : x.conforme ? <Estado tono="ok">Recibido conforme</Estado> : <Estado tono="open">Con problema</Estado>}</span>
                  <IcDer />
                </button>
              ))}
            </div>
          </>
        )}
      </>
    );
  };

  const descargar = (c: Cotizacion) => {
    const cliente = clienteDe(c);
    const t = totales(c);
    const s = c.sucursalId ? suc.get(c.sucursalId) : undefined;
    const emit = c.emitida ? dmy(deTexto(c.emitida)) : "";
    const venc = c.vence ? dmy(deTexto(c.vence)) : "";
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(folioVisible(c.folio))} · ${esc(cliente.nombre)}</title><style>body{font:13px/1.45 system-ui,sans-serif;color:#231a29;max-width:820px;margin:32px auto;padding:0 24px}header{display:flex;gap:14px;align-items:center;border-bottom:2px solid #6b2a8a;padding-bottom:14px}.lg{width:40px;height:40px;border-radius:10px;background:#6b2a8a;color:#fff;display:grid;place-items:center;font-weight:700;font-size:18px}header div{flex:1}header small,.m small{display:block;color:#776b7d}.f{text-align:right}.f b{font-size:22px;color:#6b2a8a}.m{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:18px 0}.m span{font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#776b7d}table{width:100%;border-collapse:collapse}th{font-size:11px;text-transform:uppercase;color:#776b7d;text-align:left;border-bottom:1px solid #ddd;padding:8px}td{padding:8px;border-bottom:1px solid #eee}td.n,th.n{text-align:right}.t{margin:14px 0 0 auto;width:280px}.t div{display:flex;justify-content:space-between;padding:4px 0}.t .g{border-top:2px solid #231a29;font-weight:700;font-size:15px;margin-top:4px;padding-top:8px}.o{margin-top:20px;background:#f6f3f8;border-radius:8px;padding:12px}.e{display:inline-block;margin-left:8px;font-size:11px;padding:2px 8px;border-radius:99px;background:#eee}button{margin-top:24px;padding:10px 16px;border:0;border-radius:8px;background:#6b2a8a;color:#fff;font:inherit;cursor:pointer}@media print{button{display:none}body{margin:0}}</style></head><body>
<header><span class="lg">D</span><div><b>${EMISOR.n}</b><small>RUT ${EMISOR.rut} · ${EMISOR.dir} · ${EMISOR.tel}</small></div><div class="f"><small>Cotización<span class="e">${estC(c.estado)[1]}</span></small><b>${esc(folioVisible(c.folio))}</b></div></header>
<div class="m"><div><span>Cliente</span><br>${esc(cliente.razonSocial || cliente.nombre)}<small>RUT ${esc(cliente.rut || "—")}</small></div><div><span>Tienda</span><br>${esc(s?.nombre ?? "—")}<small>${esc(s?.comuna ?? "")}</small></div><div><span>Ejecutivo</span><br>${esc(c.ejecutivo.nombre || "—")}<small>${esc(c.ejecutivo.correo)}</small></div><div><span>Emitida</span><br>${emit || "—"}<small>Válida hasta ${venc || "—"}</small></div></div>
<table><thead><tr><th>#</th><th>Código</th><th>Descripción</th><th class="n">Cant.</th><th class="n">Precio neto</th><th class="n">Desc.</th><th class="n">Total neto</th></tr></thead><tbody>${c.items.map((i, k) => `<tr><td>${k + 1}</td><td>${esc(i.codigo)}</td><td>${esc(i.descripcion)}</td><td class="n">${num(i.cantidad)}</td><td class="n">${clp(i.precio)}</td><td class="n">${i.descuento ? i.descuento + "%" : "0%"}</td><td class="n">${clp(totalLinea(i))}</td></tr>`).join("")}</tbody></table>
<div class="t"><div><span>Subtotal neto</span><b>${clp(t.neto)}</b></div><div><span>IVA 19%</span><b>${clp(t.iva)}</b></div><div class="g"><span>Total</span><span>${clp(t.total)}</span></div></div>
<div class="o"><b>Observaciones</b><br>${esc(c.observaciones || "—")}</div><button onclick="print()">Imprimir o guardar en PDF</button></body></html>`;
    descargarTexto(html, `${tieneFolio(c.folio) ? c.folio : "cotizacion"}.html`, "text/html;charset=utf-8");
    toast("Cotización descargada: ábrela y guárdala en PDF");
    registrarDescarga("cotizacion", tieneFolio(c.folio) ? c.folio : undefined).catch(() => {});
  };

  const cAbierta = ab?.t === "cot" ? cotDe(ab.id) : undefined;
  const dAbierto = ab?.t === "desp" ? despachos.find((x) => x.id === ab.id) : undefined;
  const cerrar = () => setAb(null);
  const modo = ab && ab.t !== "pedir" ? ab.modo : null;
  const setModo = (m: string | null) => setAb((a) => (a && a.t !== "pedir" ? { ...a, modo: m } : a));

  let panel: { titulo: React.ReactNode; sub: string; cuerpo: React.ReactNode; pie: React.ReactNode } | null = null;
  if (cAbierta) {
    const e = estC(cAbierta.estado);
    const pieNormal = (<><button type="button" className="btn-out" onClick={() => descargar(cAbierta)}>Descargar</button><span className="sp" /><button type="button" className="btn-out" onClick={cerrar}>Cerrar</button></>);
    panel = {
      titulo: (<>{cAbierta.estado === "sol" ? "Solicitud de cotización" : folioVisible(cAbierta.folio)}<Estado tono={e[0]}>{e[1]}</Estado></>),
      sub: `${admin && clientes[cAbierta.clienteId] ? clientes[cAbierta.clienteId].nombre + " · " : ""}${tituloC(cAbierta)} · ${nombre(cAbierta.sucursalId)}`,
      cuerpo: <DetalleCot key={cAbierta.folio + cAbierta.estado + (modo ?? "")} c={cAbierta} modo={modo} setModo={setModo} nombre={nombre} suc={suc} cliente={clienteDe(cAbierta)} admin={admin} despachos={despDe(cAbierta)} trabajos={trabDe(cAbierta)} cuando={cuando} onDesp={(id) => setAb({ t: "desp", id, modo: null })} onPedir={(c) => setAb({ t: "pedir", base: c })} soloLectura={soloLectura} />,
      pie:
        cAbierta.estado === "sol" ? (
          <>{cAbierta.ejecutivo.correo && !admin && <a className="btn-out" href={`mailto:${cAbierta.ejecutivo.correo}?subject=${encodeURIComponent("Solicitud de cotización " + cliente.nombre)}`}>Escribir al ejecutivo</a>}<span className="sp" /><button type="button" className="btn-out" onClick={cerrar}>Cerrar</button></>
        ) : cAbierta.estado === "pend" && !modo && !soloLectura ? (
          <>
            <button type="button" className="btn-out" onClick={() => descargar(cAbierta)}>Descargar</button>
            <button type="button" className="btn-out qd-ask" onClick={() => setModo("preguntar")}>Preguntar</button>
            <span className="sp" />
            <button type="button" className="btn-out" onClick={() => setModo("rechazar")}>Rechazar</button>
            <button type="button" className="btn-pri" onClick={() => setModo("aprobar")}>Aprobar</button>
          </>
        ) : pieNormal,
    };
  } else if (dAbierto) {
    const e = estD(dAbierto.estado);
    const c = cotDe(dAbierto.cotizacion);
    const porConfirmar = dAbierto.estado === "entr" && dAbierto.conforme === null && !modo && !soloLectura;
    const conCal = (dAbierto.estado === "prog" || dAbierto.estado === "ruta") && dAbierto.transporte !== "Con el técnico" && dAbierto.fecha;
    panel = {
      titulo: (<>Despacho {folioVisible(dAbierto.id)}<Estado tono={e[0]}>{e[1]}</Estado></>),
      sub: `${nombre(dAbierto.sucursalId)} · ${c?.titulo || dAbierto.cotizacion || "Sin cotización"}`,
      cuerpo: <DetalleDesp key={dAbierto.id + String(dAbierto.conforme) + (modo ?? "")} x={dAbierto} c={c} base={base} modo={modo} setModo={setModo} s={dAbierto.sucursalId ? suc.get(dAbierto.sucursalId) : undefined} cuando={cuando(dAbierto)} pasos={pasosLista(dAbierto)} onCot={(f) => setAb({ t: "cot", id: f, modo: null })} />,
      pie: porConfirmar ? (
        <>
          <button type="button" className="btn-out" onClick={() => setModo("prob")}>Reportar un problema</button>
          <span className="sp" />
          <button
            type="button"
            className="btn-pri"
            onClick={async () => {
              const r = await confirmarDespacho(dAbierto.id);
              toast(r.ok ? "Gracias. Despacho recibido conforme." : r.error);
            }}
          >
            Sí, llegó completo
          </button>
        </>
      ) : conCal ? (
        <>
          <button
            type="button"
            className="btn-out"
            onClick={() => {
              const s = dAbierto.sucursalId ? suc.get(dAbierto.sucursalId) : undefined;
              descargarIcs([{ uid: dAbierto.id, inicio: deTexto(dAbierto.fecha!), minutos: 180, titulo: `DMC · Despacho ${folioVisible(dAbierto.id)}`, lugar: s ? `${s.nombre}, ${s.comuna}` : "", descripcion: [dAbierto.cotizacion, dAbierto.transporte].filter(Boolean).join(" · ") }], `despacho-${tieneFolio(dAbierto.id) ? dAbierto.id : "dmc"}.ics`, hoy);
              toast(admin ? "Despacho exportado al calendario" : "Despacho agregado a tu calendario");
              registrarDescarga("ics-despacho", tieneFolio(dAbierto.id) ? dAbierto.id : undefined).catch(() => {});
            }}
          >
            Agregar a mi calendario
          </button>
          <span className="sp" />
          <button type="button" className="btn-out" onClick={cerrar}>Cerrar</button>
        </>
      ) : (
        <><span className="sp" /><button type="button" className="btn-out" onClick={cerrar}>Cerrar</button></>
      ),
    };
  }

  return (
    <main className="pc-main">
      <div className="ms-head">
        <div>
          <h2 className="ms-title">Cotizaciones y despachos</h2>
          <p className="pc-sub ms-lead">{lead}</p>
        </div>
        {!soloLectura && !admin && (
          <button type="button" className="btn-pri ms-btn" onClick={() => setAb({ t: "pedir", base: null })}>
            + Pedir cotización
          </button>
        )}
      </div>
      <Kpis
        kpis={kpis}
        activo={kpiActivo}
        etiqueta="Resumen comercial"
        clase="qd-kpis"
        onElegir={(k) => {
          // Tocar de nuevo el indicador activo lo deja activo (prototipo: data-qdk siempre fija pestaña y filtro).
          const m = MAPA[k ?? kpiActivo ?? ""];
          if (m) {
            setTab(m[0]);
            setF(m[1]);
          }
          setTimeout(() => tabs.current?.scrollIntoView({ block: "nearest" }), 0);
        }}
      />
      <section className="card" style={{ marginTop: 16 }}>
        <div className="nt-tabs cu-tabs qd-tabs" role="tablist" aria-label="Cotizaciones o despachos" ref={tabs}>
          {([["cot", "Cotizaciones", cotizaciones.length, pend.length], ["desp", "Despachos", despachos.length, porConf.length]] as const).map(([k, l, n, al]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => { if (tab !== k) { setTab(k); setF(""); } }}>
              {l}
              <span>{n}</span>
              {al > 0 && <i className="qd-dot" aria-label={`${al} por atender`} />}
            </button>
          ))}
        </div>
        <div className="qd-bar">
          <div className="cr-tps" role="group" aria-label="Filtro">
            {FIL.map(([k, l]) => (
              <button key={k} type="button" className="cr-tp" aria-pressed={f === k} onClick={() => setF(k)} disabled={sinDatosTab}>{l}</button>
            ))}
          </div>
          <label className="ms-search">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input type="search" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder} disabled={sinDatosTab} />
          </label>
          {admin && (
            <label className="ms-sel">
              <select value={cli} onChange={(e) => setCli(e.target.value)} aria-label="Cliente" className={cli ? "on" : undefined} disabled={!nombresCli.length}>
                <option value="">Todos los clientes ({nombresCli.length})</option>
                {nombresCli.map(([id, c]) => <option key={id} value={id}>{c.nombre}</option>)}
              </select>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </label>
          )}
        </div>
        <div className="qd-body" role="tabpanel">{tab === "cot" ? listaCot() : listaDesp()}</div>
      </section>
      <p className="tp-src">{admin ? "Cotizaciones, solicitudes y despachos de todos los clientes." : "Aquí ves solo las cotizaciones que DMC emite para tu empresa y los despachos que agenda coordinación."}</p>

      <PanelLateral abierto={!!panel} onCerrar={cerrar} etiquetaCerrar="Cerrar detalle" clase="qd-sheet" titulo={panel?.titulo ?? ""} subtitulo={panel?.sub} pie={panel?.pie}>
        {panel?.cuerpo}
      </PanelLateral>
      {ab?.t === "pedir" && (
        <PedirCotizacion
          base={ab.base}
          sucursales={sucursales}
          ejecutivo={ejecutivo}
          onCerrar={cerrar}
          onEnviada={(folio) => {
            setTab("cot");
            setF("");
            setAb({ t: "cot", id: folio, modo: null });
          }}
        />
      )}
    </main>
  );
}

// ── Detalle de una cotización ───────────────────────────────────────────────
interface PropsCot {
  c: Cotizacion;
  modo: string | null;
  setModo: (m: string | null) => void;
  nombre: (id: string | null) => string;
  suc: Map<string, SucursalMini>;
  cliente: Props["cliente"];
  despachos: Despacho[];
  trabajos: Trabajo[];
  cuando: (x: Despacho) => string;
  onDesp: (id: string) => void;
  onPedir: (c: Cotizacion) => void;
  soloLectura: boolean;
  admin: boolean;
}

function DetalleCot({ c, modo, setModo, nombre, suc, cliente, despachos, trabajos, cuando, onDesp, onPedir, soloLectura, admin }: PropsCot) {
  const hoy = useHoy();
  const toast = useToast();
  const s = c.sucursalId ? suc.get(c.sucursalId) : undefined;
  const emit = c.emitida ? deTexto(c.emitida) : null;
  const t = totales(c);
  const conProductos = c.items.some((i) => !i.servicio);
  const [oc, setOc] = useState("");
  const [horario, setHorario] = useState(HORARIOS[0]);
  const [acepto, setAcepto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [comentario, setComentario] = useState("");
  const [pregunta, setPregunta] = useState("");
  const [err, setErr] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const accion = useRef<HTMLElement>(null);

  if (c.estado === "sol" && c.solicitud) {
    return (
      <>
        <div className="cu-state amb"><i /><div><b>{admin ? "Solicitud del cliente por cotizar" : `${ejecutivoDe(c)} está preparando tu cotización`}</b><span>{admin ? "Se responde desde el sistema de cotizaciones." : "Te llegará aquí y a tu correo. Normalmente en 1 a 2 días hábiles."}</span></div></div>
        <section className="cu-card">
          <div className="cu-ch"><div><h4>Lo que pediste</h4><p>Enviado el {emit ? dmy(emit) : "—"} por {c.solicitud.por || "—"}</p></div></div>
          <dl className="cu-dl">
            <div><dt>Tienda</dt><dd>{s?.nombre ?? "—"}<small className="tk-dd">{s?.comuna}</small></dd></div>
            <div><dt>{admin ? "Qué necesita" : "Qué necesitas"}</dt><dd>{c.solicitud.que.join(", ") || "—"}</dd></div>
            <div><dt>Para cuándo</dt><dd>{c.solicitud.cuando || "—"}</dd></div>
            <div><dt>Detalle</dt><dd>{c.solicitud.detalle || "—"}</dd></div>
          </dl>
        </section>
      </>
    );
  }

  const dv = c.vence ? diasHasta(deTexto(c.vence), hoy) : null;
  const msg = (k: string) => (<p className="msg" id={"qd" + k + "Msg"} role={err[k] ? "alert" : undefined}>{err[k] ?? ""}</p>);
  const resultado = async (r: { ok: boolean; error?: string; campos?: Record<string, string> }, exito: string) => {
    setOcupado(false);
    if (!r.ok) {
      setErr(r.campos ?? {});
      if (!r.campos) toast(r.error ?? "No se pudo guardar.");
      return;
    }
    toast(exito);
    setModo(null);
  };

  // Recorrido: enviada → aprobada → despacho → instalación.
  const P: [string, string, string][] = [["Enviada", emit ? dmy(emit) : "", "ok"]];
  if (c.estado === "rech" && c.rechazo) P.push(["Rechazada", dmy(deTexto(c.rechazo.fecha)), "no"]);
  else if (c.estado === "venc") P.push(["Vencida", c.vence ? dmy(deTexto(c.vence)) : "", "no"]);
  else if (c.estado === "anul" && c.anulacion) P.push(["Anulada", dmy(deTexto(c.anulacion.fecha)), "no"]);
  else {
    P.push(["Aprobada", c.aprobacion ? dmy(deTexto(c.aprobacion.fecha)) : "Esperando tu respuesta", c.aprobacion ? "ok" : "cur"]);
    if (conProductos) {
      const d0 = despachos[0];
      P.push(["Despacho", d0 ? (d0.estado === "entr" && d0.fecha ? dmy(deTexto(d0.fecha)) : estD(d0.estado)[1]) : "Después de aprobar", d0 ? (d0.estado === "entr" ? "ok" : "cur") : ""]);
    }
    if (c.items.some((i) => i.servicio && i.codigo !== "MAT-01")) {
      const t0 = trabajos[0];
      const hecho = (t0 && +deTexto(t0.inicio) < +hoy) || (!t0 && !!c.aprobacion && despachos.every((x) => x.estado === "entr") && diasHasta(deTexto(c.aprobacion.fecha), hoy) < -20);
      P.push(["Instalación", t0 ? dmy(deTexto(t0.inicio)) : hecho ? "Realizada" : c.aprobacion ? "Por agendar" : "Después de aprobar", hecho ? "ok" : t0 ? "cur" : ""]);
    }
  }

  return (
    <>
      <ol className="qd-rec">
        {P.map(([l, sub, k]) => (<li key={l} className={k || undefined}><i /><b>{l}</b><small>{sub}</small></li>))}
      </ol>
      {c.estado === "pend" && !modo && (
        <div className={"cu-state " + (dv != null && dv <= 3 ? "pide" : "amb")}>
          <i />
          <div>
            <b>{dv == null ? "Sin fecha de vencimiento" : dv === 0 ? "Vence hoy" : `Válida hasta el ${c.vence ? dmy(deTexto(c.vence)) : ""} (${dv} ${plural(dv, "día", "días")})`}</b>
            <span>{admin ? "Espera la respuesta del cliente." : `Si la apruebas, coordinación agenda ${conProductos ? "el despacho" : "el trabajo"} y lo verás aquí y en Trabajos planificados.`}</span>
          </div>
        </div>
      )}
      {c.estado === "rech" && c.rechazo && (
        <div className="cu-state sus"><i /><div><b>La rechazaste el {dmy(deTexto(c.rechazo.fecha))} · {c.rechazo.motivo}</b>{c.rechazo.comentario && <span>{c.rechazo.comentario}</span>}</div></div>
      )}
      {c.estado === "anul" && c.anulacion && (
        <div className="cu-state sus"><i /><div><b>DMC anuló esta cotización el {dmy(deTexto(c.anulacion.fecha))}</b><span>Si aún la necesitas, escríbele a {c.ejecutivo.nombre}.</span></div></div>
      )}
      {c.estado === "venc" && (
        <div className="cu-state sus">
          <i />
          <div><b>Venció el {c.vence ? dmy(deTexto(c.vence)) : ""} sin respuesta</b><span>Si aún la necesitas, pide una nueva y tu ejecutivo actualiza los precios.</span></div>
          {!soloLectura && !admin && <button type="button" className="btn-out sm" onClick={() => onPedir(c)}>Pedir de nuevo</button>}
        </div>
      )}

      {modo === "aprobar" && (
        <section className="cu-card qd-act ok" ref={accion}>
          <div className="cu-ch"><div><h4>Aprobar {c.folio}</h4><p>Total {clp(t.total)} IVA incluido. Coordinación agenda {conProductos ? "el despacho" : "el trabajo"} y te avisa la fecha.</p></div></div>
          <div className="g2">
            <div className="fr">
              <label htmlFor="qdOc">N° de orden de compra <span className="pf-opt">opcional</span></label>
              <input className={"input" + (err.oc ? " err" : "")} id="qdOc" maxLength={20} autoComplete="off" placeholder="4500128900" value={oc} onChange={(e) => { setOc(e.target.value); setErr({}); }} aria-describedby="qdocMsg" autoFocus />
              {msg("oc")}
            </div>
            <div className="fr">
              <label htmlFor="qdHor">Horario de recepción <span className="pf-opt">opcional</span></label>
              <select className="input" id="qdHor" value={horario} onChange={(e) => setHorario(e.target.value)}>
                {HORARIOS.map((h) => <option key={h}>{h}</option>)}
              </select>
            </div>
          </div>
          <label className="tw-chk"><input type="checkbox" checked={acepto} onChange={(e) => { setAcepto(e.target.checked); setErr({}); }} aria-describedby="qdaceptoMsg" /> Revisé el detalle y acepto las condiciones de la cotización</label>
          {msg("acepto")}
          <div className="cu-edf">
            <button type="button" className="btn-out sm" onClick={() => setModo(null)}>Volver</button>
            <span className="sp" style={{ flex: 1 }} />
            <button
              type="button"
              className="btn-pri sm"
              disabled={ocupado}
              onClick={async () => {
                if (oc.trim() && !/^[A-Za-z0-9-]{3,20}$/.test(oc.trim())) return setErr({ oc: "Solo letras, números y guion." });
                if (!acepto) return setErr({ acepto: "Marca la casilla para aprobar." });
                setOcupado(true);
                resultado(await aprobarCotizacion(c.folio, { oc, horario, acepto }), `${c.folio} aprobada. Coordinación te avisará la fecha.`);
              }}
            >
              Aprobar cotización
            </button>
          </div>
        </section>
      )}
      {modo === "rechazar" && (
        <section className="cu-card qd-act" ref={accion}>
          <div className="cu-ch"><div><h4>¿Por qué no la apruebas?</h4><p>Le ayuda a tu ejecutivo a ofrecerte algo mejor.</p></div></div>
          <div className="cu-radio" role="radiogroup" aria-label="Motivo">
            {MOTIVOS.map((m, i) => (
              <label key={m}><input type="radio" name="qdMot" value={m} checked={motivo === m} onChange={() => { setMotivo(m); setErr({}); }} autoFocus={i === 0} /><span><b>{m}</b></span></label>
            ))}
          </div>
          {msg("motivo")}
          <div className="fr" style={{ marginTop: 10 }}>
            <label htmlFor="qdCom">Comentario <span className="pf-opt">opcional</span></label>
            <textarea className="input" id="qdCom" maxLength={400} placeholder="Ej.: si bajan a 2 antenas la aprobamos" value={comentario} onChange={(e) => setComentario(e.target.value)} />
          </div>
          <div className="cu-edf">
            <button type="button" className="btn-out sm" onClick={() => setModo(null)}>Volver</button>
            <span className="sp" style={{ flex: 1 }} />
            <button
              type="button"
              className="btn-pri sm qd-rej"
              disabled={ocupado}
              onClick={async () => {
                if (!motivo) return setErr({ motivo: "Elige un motivo." });
                setOcupado(true);
                resultado(await rechazarCotizacion(c.folio, { motivo, comentario }), `${c.folio} rechazada. Le avisamos a ${c.ejecutivo.nombre}.`);
              }}
            >
              Rechazar cotización
            </button>
          </div>
        </section>
      )}
      {modo === "preguntar" && (
        <section className="cu-card qd-act" ref={accion}>
          <div className="cu-ch"><div><h4>Pregunta a {c.ejecutivo.nombre}</h4><p>Te responde en tu correo. La cotización sigue esperando tu respuesta.</p></div></div>
          <div className="fr">
            <label htmlFor="qdPreg">Tu pregunta</label>
            <textarea className={"input" + (err.pregunta ? " err" : "")} id="qdPreg" maxLength={600} placeholder="Ej.: ¿la instalación se puede hacer un domingo?" value={pregunta} onChange={(e) => { setPregunta(e.target.value); setErr({}); }} aria-describedby="qdpreguntaMsg" autoFocus />
            {msg("pregunta")}
          </div>
          <div className="cu-edf">
            <button type="button" className="btn-out sm" onClick={() => setModo(null)}>Volver</button>
            <span className="sp" style={{ flex: 1 }} />
            <button
              type="button"
              className="btn-pri sm"
              disabled={ocupado}
              onClick={async () => {
                if (pregunta.trim().length < 8) return setErr({ pregunta: "Escribe tu pregunta." });
                setOcupado(true);
                resultado(await preguntarCotizacion(c.folio, pregunta), `Pregunta enviada a ${c.ejecutivo.nombre}. Te responde por correo.`);
              }}
            >
              Enviar pregunta
            </button>
          </div>
        </section>
      )}

      {c.estado === "aprob" && c.aprobacion && (despachos.length > 0 || trabajos.length > 0) && (
        <section className="cu-card">
          <div className="cu-ch"><div><h4>Qué pasó después</h4><p>Aprobada el {dmy(deTexto(c.aprobacion.fecha))} por {c.aprobacion.por}{c.aprobacion.oc ? ` · OC ${c.aprobacion.oc}` : ""}</p></div></div>
          {despachos.map((x) => {
            const pc = x.estado === "entr" && x.conforme === null;
            return (
              <button key={x.id} type="button" className="qd-lk" onClick={() => onDesp(x.id)}>
                <IcCamion />
                <span><b>Despacho {folioVisible(x.id)}</b><small>{cuando(x)}</small></span>
                <Estado tono={pc ? "amb" : estD(x.estado)[0]}>{pc ? "Confirma la recepción" : estD(x.estado)[1]}</Estado>
                <IcDer />
              </button>
            );
          })}
          {trabajos.map((tr) => {
            const i = deTexto(tr.inicio);
            const m0 = i.getHours() * 60 + i.getMinutes();
            const est: Record<string, [string, string]> = { conf: ["ok", "Confirmado"], prop: ["amb", "Fecha propuesta"], repr: ["cur", "Pediste otra fecha"] };
            return (
              <Link key={tr.id} className="qd-lk" href={`${admin ? "/panel" : "/portal"}/trabajos-planificados?id=${encodeURIComponent(tr.id)}`}>
                <IcCal />
                <span><b>{tr.titulo || "Trabajo sin título"}</b><small>{avDia(i, hoy)} · {hhmm(m0)}{tr.duracion ? "–" + hhmm(m0 + tr.duracion) : ""} · {tr.tecnico.nombre || "Técnico sin asignar"}</small></span>
                <Estado tono={(est[tr.estado] ?? NEUTRO)[0]}>{(est[tr.estado] ?? NEUTRO)[1]}</Estado>
                <IcDer />
              </Link>
            );
          })}
        </section>
      )}

      <article className="qd-doc">
        <header>
          <span className="qd-logo">D</span>
          <div><b>{EMISOR.n}</b><small>RUT {EMISOR.rut} · {EMISOR.dir} · {EMISOR.tel}</small></div>
          <div className="qd-fol"><small>Folio</small><b>{tieneFolio(c.folio) ? c.folio.slice(-4) : "—"}</b></div>
        </header>
        <dl className="qd-meta">
          <div><dt>Cliente</dt><dd>{cliente.razonSocial || cliente.nombre || "—"}<small>RUT {cliente.rut || "—"}</small></dd></div>
          <div><dt>Tienda</dt><dd>{nombre(c.sucursalId)}<small>{s?.comuna}</small></dd></div>
          <div><dt>Ejecutivo</dt><dd>{c.ejecutivo.nombre || "—"}<small>{c.ejecutivo.correo && <a href={`mailto:${c.ejecutivo.correo}`}>{c.ejecutivo.correo}</a>}</small></dd></div>
          <div><dt>Emitida</dt><dd>{emit ? dmy(emit) : "—"}<small>Válida hasta {c.vence ? dmy(deTexto(c.vence)) : "—"}</small></dd></div>
        </dl>
        <div className="qd-tbl" role="table" aria-label="Detalle de la cotización">
          <div className="qd-tr qd-th" role="row">
            {["Código", "Descripción", "Cant.", "Precio neto", "Desc.", "Total neto"].map((h) => <span key={h} role="columnheader">{h}</span>)}
          </div>
          {!c.items.length && (
            <div className="qd-tr" role="row">
              <span className="qd-ds" role="cell" style={{ gridColumn: "1 / -1", color: "var(--muted)" }}>Sin ítems: el detalle de esta cotización aún no está disponible.</span>
            </div>
          )}
          {c.items.map((i, k) => (
            <div key={k} className="qd-tr" role="row">
              <span className="qd-cod" role="cell">{i.codigo || "—"}</span>
              <span className="qd-ds" role="cell">{i.descripcion || "Sin descripción"}{i.servicio && <em>Servicio</em>}</span>
              <span data-l="Cant." role="cell">{num(i.cantidad)}</span>
              <span data-l="Precio" role="cell">{clp(i.precio)}</span>
              <span data-l="Desc." role="cell">{i.descuento ? i.descuento + "%" : "—"}</span>
              <span className="qd-tn" role="cell">{clp(totalLinea(i))}</span>
            </div>
          ))}
        </div>
        <div className="qd-tot">
          <div><span>Subtotal neto</span><b>{clp(t.neto)}</b></div>
          <div><span>IVA 19%</span><b>{clp(t.iva)}</b></div>
          <div className="g"><span>Total</span><b>{c.items.length ? clp(t.total) : "—"}</b></div>
        </div>
        <div className="qd-obs"><b>Observaciones</b><p>{c.observaciones || "—"}</p></div>
      </article>
    </>
  );
}

// ── Detalle de un despacho ──────────────────────────────────────────────────
function DetalleDesp({ x, c, modo, setModo, s, cuando, pasos, onCot, base }: { x: Despacho; c: Cotizacion | undefined; modo: string | null; setModo: (m: string | null) => void; s: SucursalMini | undefined; cuando: string; pasos: React.ReactNode; onCot: (folio: string) => void; base: string }) {
  const toast = useToast();
  const [tipo, setTipo] = useState("");
  const [detalle, setDetalle] = useState("");
  const [err, setErr] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const u = unidades(x);
  const fh = (d: Date) => `${dmy(d)} · ${hhmm(d.getHours() * 60 + d.getMinutes())}`;
  const ap = c?.aprobacion ? deTexto(c.aprobacion.fecha) : null;
  const fecha = x.fecha ? deTexto(x.fecha) : null;
  const ev: [string, Date, string][] = [];
  if (ap) {
    ev.push(["Cotización aprobada", ap, `${x.cotizacion} · por ${c!.aprobacion!.por}`]);
    if (paso(x) >= 1) ev.push(["Preparando en bodega", new Date(+ap + DIA_MS), "Coordinación arma el pedido"]);
    if (paso(x) >= 2 && fecha) ev.push([x.transporte === "Con el técnico" ? "Va con el técnico" : "Entrega agendada", new Date(+ap + 2 * DIA_MS), x.transporte === "Con el técnico" ? `Lo lleva al trabajo del ${dmy(fecha)}` : `Para el ${dmy(fecha)} entre ${x.franja.replace("–", " y ")}`]);
  }
  if (paso(x) >= 3 && fecha) ev.push(["Salió de bodega", x.estado === "ruta" ? new Date(+fecha - 150 * 60e3) : new Date(+fecha - 3 * 3600e3), `${x.transporte}${x.seguimiento ? " · seguimiento " + x.seguimiento : ""}`]);
  if (x.estado === "entr" && fecha && x.recibio) ev.push(["Entregado", fecha, `Recibió ${x.recibio.nombre} · RUT ${x.recibio.rut}`]);

  return (
    <>
      <div className={"qd-hero " + x.estado}>
        <span className="qd-ic"><IcCamion /></span>
        <div><b>{cuando}</b><small>{s ? `${s.nombre} · ${s.comuna}` : "Sin sucursal"}</small></div>
      </div>
      {pasos}
      {x.estado === "entr" && x.conforme === null && !modo && (
        <div className="cu-state amb"><i /><div><b>¿Llegó todo bien?</b><span>Revisa las cantidades con la guía. Si falta algo o llegó dañado, avísanos aquí mismo.</span></div></div>
      )}
      {x.conforme === false && x.problema &&
        (x.problema.resuelto ? (
          <div className="cu-state ok"><i /><div><b>Problema resuelto · {x.problema.tipo}</b><span>{x.problema.nota}</span></div></div>
        ) : (
          <div className="cu-state pide"><i /><div><b>Reportaste un problema · {x.problema.tipo}</b><span>{x.problema.detalle} · Coordinación te contacta para resolverlo.</span></div></div>
        ))}
      {modo === "prob" && (
        <section className="cu-card qd-act">
          <div className="cu-ch"><div><h4>¿Qué pasó con la entrega?</h4><p>Coordinación lo revisa con la guía {x.id}.</p></div></div>
          <div className="cu-radio" role="radiogroup" aria-label="Qué pasó">
            {PROBLEMAS.map((m, i) => (
              <label key={m}><input type="radio" name="qdPr" value={m} checked={tipo === m} onChange={() => { setTipo(m); setErr({}); }} autoFocus={i === 0} /><span><b>{m}</b></span></label>
            ))}
          </div>
          <p className="msg" role={err.tipo ? "alert" : undefined}>{err.tipo ?? ""}</p>
          <div className="fr" style={{ marginTop: 10 }}>
            <label htmlFor="qdPrD">Cuéntanos el detalle</label>
            <textarea className={"input" + (err.detalle ? " err" : "")} id="qdPrD" maxLength={500} placeholder="Ej.: llegaron 18.000 etiquetas de 20.000" value={detalle} onChange={(e) => { setDetalle(e.target.value); setErr({}); }} aria-describedby="qdPrDMsg" />
            <p className="msg" id="qdPrDMsg" role={err.detalle ? "alert" : undefined}>{err.detalle ?? ""}</p>
          </div>
          <div className="cu-edf">
            <button type="button" className="btn-out sm" onClick={() => setModo(null)}>Volver</button>
            <span className="sp" style={{ flex: 1 }} />
            <button
              type="button"
              className="btn-pri sm"
              disabled={ocupado}
              onClick={async () => {
                if (!tipo) return setErr({ tipo: "Elige qué pasó." });
                if (detalle.trim().length < 8) return setErr({ detalle: "Cuéntanos el detalle." });
                setOcupado(true);
                const r = await reportarProblemaDespacho(x.id, { tipo, detalle });
                setOcupado(false);
                if (!r.ok) return setErr(r.campos ?? { detalle: r.error });
                toast("Reporte enviado. Coordinación te contacta.");
                setModo(null);
              }}
            >
              Enviar reporte
            </button>
          </div>
        </section>
      )}
      <section className="cu-card">
        <div className="cu-ch"><div><h4>Qué viene</h4><p>{x.items.length ? `${x.items.length} ${plural(x.items.length, "producto", "productos")} · ${num(u)} ${plural(u, "unidad", "unidades")}` : "Sin detalle de productos"}</p></div></div>
        {x.items.length > 0 && (
          <ul className="qd-pl">
            {x.items.map((i, k) => (<li key={k}><span className="qd-cod">{i.codigo || "—"}</span><span>{i.descripcion || "Sin descripción"}</span><b>{num(i.cantidad)}</b></li>))}
          </ul>
        )}
      </section>
      {ev.length > 0 && (
        <section className="cu-card">
          <div className="cu-ch"><div><h4>Seguimiento</h4></div></div>
          <ol className="qd-tl">
            {ev.slice().reverse().map(([t, d, sub], i) => (<li key={t} className={i === 0 ? "on" : undefined}><i /><b>{t}</b><small>{fh(d)} · {sub}</small></li>))}
          </ol>
        </section>
      )}
      <section className="cu-card">
        <dl className="cu-dl">
          <div><dt>Guía</dt><dd>{folioVisible(x.id)}</dd></div>
          <div><dt>Transporte</dt><dd>{x.transporte || "Por definir"}{x.seguimiento && <small className="tk-dd">N° de seguimiento {x.seguimiento}</small>}</dd></div>
          <div>
            <dt>Cotización</dt>
            <dd>
              {c ? <button type="button" className="pf-link" onClick={() => onCot(c.folio)}>{folioVisible(c.folio)}</button> : x.cotizacion || "—"}
              {c?.aprobacion?.oc && <small className="tk-dd">OC {c.aprobacion.oc}</small>}
            </dd>
          </div>
          {x.trabajoId && (
            <div><dt>Trabajo</dt><dd><Link className="pf-link" href={`${base}/trabajos-planificados?id=${encodeURIComponent(x.trabajoId)}`}>Ver en Trabajos planificados</Link></dd></div>
          )}
        </dl>
      </section>
    </>
  );
}

// ── Pedir una cotización ────────────────────────────────────────────────────
function PedirCotizacion({ base, sucursales, ejecutivo, onCerrar, onEnviada }: { base: Cotizacion | null; sucursales: SucursalMini[]; ejecutivo: Props["ejecutivo"]; onCerrar: () => void; onEnviada: (folio: string) => void }) {
  const toast = useToast();
  const activas = sucursales.filter((s) => s.activa).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const [sucursal, setSucursal] = useState(base?.sucursalId && activas.some((s) => s.id === base.sucursalId) ? base.sucursalId : "");
  const [que, setQue] = useState<string[]>([]);
  const [detalle, setDetalle] = useState(base ? `Actualizar la cotización ${base.folio}: ${base.titulo.toLowerCase()}` : "");
  const [cuando, setCuando] = useState(CUANDO[0]);
  const [err, setErr] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const cuerpo = useRef<HTMLDivElement>(null);
  const enviar = async () => {
    const e: Record<string, string> = {};
    if (!sucursal) e.sucursal = "Elige la tienda.";
    if (!que.length) e.que = "Marca al menos una opción.";
    if (detalle.trim().length < 8) e.detalle = "Cuéntanos un poco más (cantidades, modelo, dónde).";
    setErr(e);
    if (Object.keys(e).length) {
      setTimeout(() => cuerpo.current?.querySelector(".msg:not(:empty)")?.closest(".tk-sec")?.scrollIntoView({ block: "center" }), 0);
      return;
    }
    setOcupado(true);
    const r = await pedirCotizacion({ sucursal, que, detalle, cuando });
    setOcupado(false);
    if (!r.ok) {
      setErr(r.campos ?? {});
      toast(r.error);
      return;
    }
    toast(`Solicitud enviada a ${ejecutivo.nombre}`);
    onEnviada(r.datos.id);
  };
  const msg = (k: string) => (<p className="msg" id={"qdP" + k + "Msg"} role={err[k] ? "alert" : undefined}>{err[k] ?? ""}</p>);
  return (
    <PanelLateral
      abierto
      onCerrar={onCerrar}
      etiquetaCerrar="Cerrar solicitud"
      clase="qd-sheet"
      titulo="Pedir una cotización"
      subtitulo={`${ejecutivo.nombre}, tu ejecutivo, te la envía a este portal.`}
      pie={(<><button type="button" className="btn-out" onClick={onCerrar}>Cancelar</button><span className="sp" /><button type="button" className="btn-pri" onClick={enviar} disabled={ocupado}>{ocupado ? "Enviando…" : "Enviar solicitud"}</button></>)}
    >
      <div className="tk-form" ref={cuerpo}>
        <section className="tk-sec">
          <h3><i>1</i>Para qué tienda</h3>
          <div className="fr">
            <label htmlFor="qdPSuc">Tienda</label>
            <select className={"input" + (err.sucursal ? " err" : "")} id="qdPSuc" value={sucursal} onChange={(e) => { setSucursal(e.target.value); setErr((x) => ({ ...x, sucursal: "" })); }} aria-describedby="qdPsucursalMsg" autoFocus>
              <option value="">Elige la tienda</option>
              {activas.map((s) => <option key={s.id} value={s.id}>{s.nombre} · {s.comuna}</option>)}
            </select>
            {msg("sucursal")}
          </div>
        </section>
        <section className="tk-sec">
          <h3><i>2</i>Qué necesitas<em>Puedes marcar varias</em></h3>
          <div className="cr-tps qd-que" role="group" aria-label="Qué necesitas">
            {QUE.map((x) => (
              <button key={x} type="button" className="cr-tp" aria-pressed={que.includes(x)} onClick={() => { setQue((l) => (l.includes(x) ? l.filter((y) => y !== x) : [...l, x])); setErr((e) => ({ ...e, que: "" })); }}>
                {x}
              </button>
            ))}
          </div>
          {msg("que")}
          <div className="fr" style={{ marginTop: 12 }}>
            <label htmlFor="qdPDet">Detalle</label>
            <textarea className={"input" + (err.detalle ? " err" : "")} id="qdPDet" maxLength={600} placeholder="Ej.: 20.000 etiquetas adhesivas y 2 despinadores" value={detalle} onChange={(e) => { setDetalle(e.target.value); setErr((x) => ({ ...x, detalle: "" })); }} aria-describedby="qdPdetalleMsg" />
            {msg("detalle")}
          </div>
        </section>
        <section className="tk-sec">
          <h3><i>3</i>Para cuándo</h3>
          <div className="cu-radio" role="radiogroup" aria-label="Para cuándo">
            {CUANDO.map((m) => (<label key={m}><input type="radio" name="qdPCu" value={m} checked={cuando === m} onChange={() => setCuando(m)} /><span><b>{m}</b></span></label>))}
          </div>
        </section>
      </div>
    </PanelLateral>
  );
}
